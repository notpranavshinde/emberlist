import type { CloudSession } from "../../lib/syncService";

export function CloudAccountGate({
  isOnline,
  isWorking,
  error,
  accessDenied,
  mismatch,
  cachedEmail,
  onConnect,
  onDiscardAndSwitch,
}: {
  isOnline: boolean;
  isWorking: boolean;
  error: string | null;
  accessDenied: boolean;
  mismatch: CloudSession | null;
  cachedEmail: string | null;
  onConnect: () => void;
  onDiscardAndSwitch: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FAF6F2] px-5 py-10">
      <section className="w-full max-w-lg rounded-[30px] border border-[#E7D4C6] bg-white p-7 shadow-[0_24px_70px_rgba(84,55,39,0.16)] sm:p-9">
        <p className="text-xs font-semibold uppercase tracking-[0.28em] text-[#B75B38]">
          Hosted workspace
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#1E2D2F]">
          {mismatch ? "Choose the correct Google account" : "Connect to continue"}
        </h1>
        <p className="mt-4 text-sm leading-6 text-[#6D5C50]">
          {mismatch
            ? `This browser cache belongs to ${cachedEmail ?? "another Google account"}, but Google returned ${mismatch.email ?? "a different account"}. Emberlist will never merge their workspaces.`
            : "Sign in with the Google account that owns this workspace. Your tasks are stored in Emberlist's hosted database and cached in this browser."}
        </p>
        {!isOnline ? (
          <p className="mt-4 rounded-[18px] bg-[#FFF1EB] px-4 py-3 text-sm text-[#A24628]">
            Connect to the internet to sign in.
          </p>
        ) : null}
        {error ? (
          <p className="mt-4 rounded-[18px] bg-[#FFF1EB] px-4 py-3 text-sm text-[#A24628]">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={onConnect}
            disabled={!isOnline || isWorking}
            className="min-h-11 rounded-full bg-[#dc4c3e] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-55"
          >
            {isWorking ? "Connecting..." : mismatch ? "Use cached account" : accessDenied ? "Use another account" : "Continue with Google"}
          </button>
          {mismatch ? (
            <button
              type="button"
              onClick={onDiscardAndSwitch}
              disabled={!isOnline || isWorking}
              className="min-h-11 rounded-full border border-[#F3B7A4] px-5 py-2.5 text-sm font-semibold text-[#A24628] disabled:opacity-55"
            >
              Discard cache and switch
            </button>
          ) : null}
        </div>
        <p className="mt-5 text-xs leading-5 text-[#7A675B]">
          <a className="underline" href="/#/privacy">Privacy</a>
          {" · "}
          <a className="underline" href="/#/terms">Terms</a>
        </p>
      </section>
    </main>
  );
}
