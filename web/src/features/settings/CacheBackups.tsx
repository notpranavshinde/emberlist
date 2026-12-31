import { useEffect, useRef, useState } from "react";
import { db, type WorkspaceBackup } from "../../lib/db";
import { seedFromBackup } from "../../lib/syncService";

async function readBackups() {
  const { metadata } = await db.readSnapshot();
  return metadata.binding ? db.listBackups(metadata.binding.accountId) : [];
}

/** Lists the private copies kept when a browser cache differed from the hosted workspace. */
export function CacheBackups({ onImported }: { onImported: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [backups, setBackups] = useState<WorkspaceBackup[]>([]);

  useEffect(() => {
    let active = true;
    // A failed read only hides this optional list; sync reports database errors.
    void readBackups()
      .then((found) => {
        if (active) setBackups(found);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function download(backup: Pick<WorkspaceBackup, "payload" | "createdAt">) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(backup.payload, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `emberlist-backup-${new Date(backup.createdAt).toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function remove(backup: WorkspaceBackup) {
    if (!window.confirm("Permanently delete this backup from this browser?")) return;
    await db.deleteBackup(backup.key);
    setBackups(await readBackups());
  }

  async function transfer(file?: File) {
    setBusy(true);
    setMessage("");
    try {
      const { payload, metadata } = await db.readSnapshot();
      if (!file) {
        download({ payload, createdAt: Date.now() });
        return;
      }
      if (!metadata.binding) throw new Error("Sign in before importing.");
      if (file.size > 16 * 1024 * 1024) throw new Error("Choose a JSON backup under 16 MiB.");
      const source = JSON.parse(await file.text());
      if (!window.confirm("Import this backup into your new hosted workspace?")) return;
      await seedFromBackup(source, metadata.binding.accountId);
      setMessage("Backup imported.");
      onImported();
    } catch (error) {
      setMessage(error instanceof SyntaxError ? "Choose a valid JSON backup." :
        error instanceof Error ? error.message : "Unable to transfer the backup.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-[18px] border border-[#E7DDD4] bg-[var(--app-surface-soft)] px-4 py-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void transfer()}
          className="min-h-11 rounded-full border border-[#E1D5CA] px-4 text-sm font-semibold">
          Export JSON
        </button>
        <button type="button" disabled={busy} onClick={() => input.current?.click()}
          className="min-h-11 rounded-full border border-[#E1D5CA] px-4 text-sm font-semibold">
          Import JSON
        </button>
        <input ref={input} hidden type="file" accept="application/json,.json" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void transfer(file);
        }} />
      </div>
      <p className="text-sm text-[#6D5C50]">Export this browser?s tasks and locations. Import is available only for a new, empty workspace.</p>
      {message && <p role="status" className="text-sm">{message}</p>}
      {backups.length > 0 && <p className="text-sm font-semibold text-[#1E2D2F]">Private backups in this browser</p>}
      {backups.map((backup) => (
        <div key={backup.key} className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#6D5C50]">
          <span>{new Date(backup.createdAt).toLocaleString()}</span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => download(backup)}
              className="min-h-11 rounded-full border border-[#E1D5CA] bg-[var(--app-surface)] px-4 py-2 font-semibold text-[#1E2D2F]"
            >
              Download
            </button>
            <button
              type="button"
              onClick={() => void remove(backup)}
              className="min-h-11 rounded-full border border-[#F3B7A4] px-4 py-2 font-semibold text-[#A24628]"
            >
              Delete
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
