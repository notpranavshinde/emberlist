import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { SUPPORT_EMAIL } from "../lib/support";

export default function PublicSite() {
  const { pathname } = useLocation();
  switch (pathname) {
    case "/plugin":
      return <CodexPluginPage />;
    case "/privacy":
      return <PrivacyPolicyPage />;
    case "/terms":
      return <TermsOfServicePage />;
    default:
      return <MarketingHomePage />;
  }
}

const LEGAL_LAST_UPDATED = "September 2, 2026";
const GITHUB_REPOSITORY_URL = "https://github.com/notpranavshinde/emberlist";
const PLUGIN_MARKETPLACE_COMMAND =
  "codex plugin marketplace add notpranavshinde/emberlist --ref main";
const PLUGIN_INSTALL_COMMAND = "codex plugin add emberlist@emberlist";

function PublicSiteLayout({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[var(--app-shell-bg)] text-[#221E1C]">
      <header className="border-b border-[var(--app-shell-border)] bg-[color-mix(in_srgb,var(--app-shell-bg)_86%,white)]">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-4 px-5 py-4 md:px-8">
          <NavLink to="/" className="flex items-center gap-3">
            <img
              src="/logo.svg"
              alt=""
              className="h-11 w-11 rounded-2xl shadow-sm"
              aria-hidden="true"
            />
            <div>
              <p className="text-base font-semibold text-[#221E1C]">
                Emberlist
              </p>
              <p className="text-xs text-[#7a746d]">
                Tasks synchronized through Google Drive
              </p>
            </div>
          </NavLink>
          <div className="flex items-center gap-2">
            <a
              href={GITHUB_REPOSITORY_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden rounded-full px-4 py-2 text-sm font-semibold text-[#6d5c50] transition hover:bg-[var(--app-surface-soft)] md:inline-flex"
            >
              GitHub
            </a>
            <NavLink
              to="/plugin"
              className="hidden rounded-full px-4 py-2 text-sm font-semibold text-[#6d5c50] transition hover:bg-[var(--app-surface-soft)] sm:inline-flex"
            >
              Codex plugin
            </NavLink>
            <NavLink
              to="/privacy"
              className="hidden rounded-full px-4 py-2 text-sm font-semibold text-[#6d5c50] transition hover:bg-[var(--app-surface-soft)] lg:inline-flex"
            >
              Privacy
            </NavLink>
            <NavLink
              to="/terms"
              className="hidden rounded-full px-4 py-2 text-sm font-semibold text-[#6d5c50] transition hover:bg-[var(--app-surface-soft)] lg:inline-flex"
            >
              Terms
            </NavLink>
            <NavLink
              to="/today"
              className="rounded-full bg-[#dc4c3e] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#c84335]"
            >
              Open app
            </NavLink>
          </div>
        </div>
      </header>

      <main className="px-5 py-10 md:px-8 md:py-14">
        <div className="mx-auto w-full max-w-[1240px]">
          <div className="max-w-[820px]">
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-[#b1775c]">
              {eyebrow}
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-[#221E1C] md:text-5xl">
              {title}
            </h1>
            <p className="mt-4 text-lg leading-8 text-[#6d5c50]">
              {description}
            </p>
          </div>
          <div className="mt-10">{children}</div>
        </div>
      </main>
    </div>
  );
}

function PublicSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-[28px] border border-[var(--app-shell-border)] bg-[var(--app-surface)] p-6 shadow-sm">
      <h2 className="text-xl font-semibold text-[#221E1C]">{title}</h2>
      <div className="mt-4 space-y-4 text-sm leading-7 text-[#4d4a45]">
        {children}
      </div>
    </section>
  );
}

function MarketingHomePage() {
  return (
    <PublicSiteLayout
      eyebrow="Google Drive task management"
      title="A fast task app that speaks in natural language and syncs through your own Google Drive."
      description="Capture work the way you think: dates, projects, priorities, repeats, reminders, and subtasks in one quick line. Sign in with Google once and Emberlist keeps the workspace synchronized across Android and the web."
    >
      <div className="grid gap-6 lg:grid-cols-[1.12fr_0.88fr]">
        <section className="rounded-[32px] border border-[var(--app-shell-border)] bg-[var(--app-surface)] p-6 shadow-sm md:p-8">
          <div className="flex flex-wrap gap-3">
            <NavLink
              to="/today"
              className="rounded-full bg-[#dc4c3e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c84335]"
            >
              Open Emberlist
            </NavLink>
            <NavLink
              to="/privacy"
              className="rounded-full border border-[var(--app-shell-border)] bg-[var(--app-surface-soft)] px-5 py-2.5 text-sm font-semibold text-[#221E1C] transition hover:bg-[var(--app-surface)]"
            >
              How sync works
            </NavLink>
            <NavLink
              to="/plugin"
              className="rounded-full border border-[var(--app-shell-border)] bg-[var(--app-surface-soft)] px-5 py-2.5 text-sm font-semibold text-[#221E1C] transition hover:bg-[var(--app-surface)]"
            >
              Use with Codex
            </NavLink>
            <a
              href={GITHUB_REPOSITORY_URL}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-[var(--app-shell-border)] bg-[var(--app-surface-soft)] px-5 py-2.5 text-sm font-semibold text-[#221E1C] transition hover:bg-[var(--app-surface)]"
            >
              View source
            </a>
          </div>

          <div className="mt-8 rounded-[26px] border border-[var(--app-shell-border)] bg-[var(--app-surface-muted)] p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#b1775c]">
              Quick add
            </p>
            <p className="mt-3 rounded-2xl border border-[var(--app-shell-border)] bg-[var(--app-surface)] px-4 py-3 text-lg font-semibold text-[#221E1C]">
              pay rent every month on the 1st at 9am p1 #bills
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold text-[#6d5c50]">
              <span className="rounded-full bg-[var(--app-surface)] px-3 py-1">
                Monthly repeat
              </span>
              <span className="rounded-full bg-[var(--app-surface)] px-3 py-1">
                Priority 1
              </span>
              <span className="rounded-full bg-[var(--app-surface)] px-3 py-1">
                Bills project
              </span>
              <span className="rounded-full bg-[var(--app-surface)] px-3 py-1">
                9 AM reminder
              </span>
            </div>
          </div>
        </section>

        <div className="grid gap-5">
          <PublicSection title="Manage it from Codex">
            <p>
              Install the Emberlist plugin from this GitHub repository, connect
              your account, and manage tasks, projects, reminders, and recurring
              work from a Codex task.
            </p>
            <p>
              <NavLink
                to="/plugin"
                className="font-semibold text-[#dc4c3e] transition hover:text-[#c84335]"
              >
                Install the Codex plugin
              </NavLink>
            </p>
          </PublicSection>

          <PublicSection title="Built for real task maintenance">
            <p>
              Emberlist handles recurring work, overdue cleanup, subtasks,
              projects, sections, reminders, deadlines, bulk actions, and
              keyboard-first workflows without making capture feel heavy.
            </p>
          </PublicSection>

          <PublicSection title="Private by default">
            <p>
              Emberlist synchronizes only its own app-specific file in your
              Google Drive appData folder and never browses your regular Drive
              documents.
            </p>
          </PublicSection>
        </div>

        <div className="grid gap-5 lg:col-span-2 lg:grid-cols-4">
          <PublicSection title="Natural language capture">
            <p>
              Type tasks with dates, repeats, reminders, projects, priorities,
              and subtasks in the same place you edit them.
            </p>
          </PublicSection>

          <PublicSection title="Reliable workspace cache">
            <p>
              An account-bound device cache keeps the interface responsive and
              queues temporary connection interruptions for automatic sync.
            </p>
          </PublicSection>

          <PublicSection title="Private sync">
            <p>
              Emberlist does not sell task data or store your workspace on a
              proprietary server. Sync stays in storage you control.
            </p>
          </PublicSection>

          <PublicSection title="Open source">
            <p>
              Emberlist is open source, so you can inspect how local storage,
              recurrence, and Google Drive sync work before trusting it with
              your task system.
            </p>
            <p>
              <a
                href={GITHUB_REPOSITORY_URL}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[#dc4c3e] transition hover:text-[#c84335]"
              >
                View the repository
              </a>
            </p>
          </PublicSection>
        </div>
      </div>
    </PublicSiteLayout>
  );
}

function CodexPluginPage() {
  return (
    <PublicSiteLayout
      eyebrow="Codex plugin"
      title="Manage Emberlist from Codex."
      description="Install the plugin directly from the Emberlist GitHub repository, authorize your account, and use structured tools for tasks, projects, reminders, locations, and recurring work."
    >
      <div className="grid gap-5 lg:grid-cols-2">
        <PublicSection title="Install on this machine">
          <p>
            The plugin is distributed through Emberlist&apos;s repository
            marketplace for personal installation. It is not listed in the
            public OpenAI plugin directory.
          </p>
          <ol className="list-decimal space-y-4 pl-5">
            <li>
              Add the Emberlist GitHub repository as a Codex marketplace.
              <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#221E1C] p-4 text-xs leading-6 text-[#fff8ef]">
                <code>{PLUGIN_MARKETPLACE_COMMAND}</code>
              </pre>
            </li>
            <li>
              Install the plugin.
              <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#221E1C] p-4 text-xs leading-6 text-[#fff8ef]">
                <code>{PLUGIN_INSTALL_COMMAND}</code>
              </pre>
            </li>
            <li>
              Start a new Codex task, choose Emberlist, and complete the Google
              authorization screen when prompted.
            </li>
          </ol>
          <p>
            The repository contains no account secrets. OAuth credentials stay
            with the Emberlist service and your local Codex installation.
          </p>
        </PublicSection>

        <div className="grid gap-5">
          <PublicSection title="What it can do">
            <ul className="list-disc space-y-2 pl-5">
              <li>review and search tasks, projects, reminders, and locations</li>
              <li>create, edit, move, complete, reopen, and delete workspace items</li>
              <li>preserve recurrence, reminders, subtasks, and sync conflict rules</li>
              <li>guide focused Android and web development in this repository</li>
            </ul>
          </PublicSection>

          <PublicSection title="Access and control">
            <p>
              The plugin requests one broad workspace permission,
              <span className="font-mono"> emberlist.workspace</span>. You can
              review its connected client, time zone, and expiry—or disconnect
              it immediately—from Emberlist Settings.
            </p>
            <p>
              Read the{" "}
              <NavLink className="font-semibold text-[#dc4c3e]" to="/privacy">
                privacy policy
              </NavLink>{" "}
              and{" "}
              <NavLink className="font-semibold text-[#dc4c3e]" to="/terms">
                terms
              </NavLink>{" "}
              before connecting.
            </p>
          </PublicSection>
        </div>

        <PublicSection title="Update or remove">
          <p>Refresh the Git marketplace, then reinstall the plugin:</p>
          <pre className="overflow-x-auto rounded-2xl bg-[#221E1C] p-4 text-xs leading-6 text-[#fff8ef]">
            <code>
              {"codex plugin marketplace upgrade emberlist\n"}
              {PLUGIN_INSTALL_COMMAND}
            </code>
          </pre>
          <p>
            Remove it with
            <span className="font-mono"> codex plugin remove emberlist@emberlist</span>.
            Disconnecting the Codex grant is a separate action in Emberlist
            Settings.
          </p>
        </PublicSection>

        <PublicSection title="Source and support">
          <p>
            The plugin bundle and its marketplace manifest are versioned with
            the Emberlist source code. Review them before installation or open
            an issue if something is unclear.
          </p>
          <p>
            <a
              href={`${GITHUB_REPOSITORY_URL}/tree/main/plugins/emberlist`}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#dc4c3e] transition hover:text-[#c84335]"
            >
              Review the plugin source
            </a>
            {" · "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-semibold text-[#dc4c3e] transition hover:text-[#c84335]"
            >
              Contact support
            </a>
          </p>
        </PublicSection>
      </div>
    </PublicSiteLayout>
  );
}

function PrivacyPolicyPage() {
  return (
    <PublicSiteLayout
      eyebrow="Privacy policy"
      title="How Emberlist stores and uses your data."
      description={`Last updated ${LEGAL_LAST_UPDATED}. This page explains Google Drive workspace storage, connected Codex clients, and the security metadata Emberlist retains.`}
    >
      <div className="grid gap-5">
        <PublicSection title="What Emberlist collects">
          <p>
            Emberlist stores the task data you create in the app, including
            tasks, projects, sections, reminders, recurrence settings, and
            related task metadata.
          </p>
          <p>
            Emberlist also reads your Google
            account email address and basic profile name so the app can show
            which Google account is currently connected.
          </p>
          <p>
            If you connect a Codex client, Emberlist records the client name,
            authorization dates, selected time zone, and security metadata
            needed to operate and protect that connection. Workspace content
            is processed only while fulfilling an authorized request and is
            not stored in Emberlist's application database or logs.
          </p>
          <p>
            When anonymous usage analytics are enabled, Emberlist records web
            page views and allowlisted product events covering onboarding,
            navigation, task actions, feature use, sync, reminders, backups,
            and normalized errors. It never sends task content, task dates,
            project names, locations, Google identity, or raw error messages.
          </p>
        </PublicSection>

        <PublicSection title="How data is stored">
          <p>
            On the web, Emberlist stores workspace data locally in your browser.
            On supported clients, it may also store workspace data locally on
            your device.
          </p>
          <p>
            Emberlist stores its sync file in
            your Google Drive appData folder. That folder is reserved for
            app-specific data and is not used to access your ordinary Drive
            files.
          </p>
          <p>
            Codex connection records are stored in a managed Postgres database.
            Access and refresh tokens are stored only as hashes, the Google
            credential needed for the connection is encrypted, and mutation
            replay records contain request hashes and result identifiers rather
            than task content.
          </p>
        </PublicSection>

        <PublicSection title="Connected Codex clients">
          <p>
            Emberlist&apos;s Codex plugin is distributed from the public Emberlist
            GitHub repository for personal installation. It is not listed in
            OpenAI&apos;s public plugin directory.
          </p>
          <p>
            A connected Codex client receives the single
            <span className="font-mono"> emberlist.workspace</span> permission.
            It can read and change the workspace on your behalf, including
            deleting items or replacing a workspace when you explicitly ask it
            to do so. You can review and immediately disconnect clients in
            Settings.
          </p>
          <p>
            Emberlist sends only the data required to answer the authorized
            tool request to that client. Its handling of the response is also
            governed by the terms and privacy policy of the client provider.
          </p>
        </PublicSection>

        <PublicSection title="How Google Drive access is used">
          <p>Emberlist uses Google Drive access only to:</p>
          <ul className="list-disc space-y-2 pl-5">
            <li>create the Emberlist sync file in your appData folder</li>
            <li>read the current sync file</li>
            <li>
              update the Emberlist sync file as your workspace changes
            </li>
          </ul>
          <p>
            Emberlist does not use Google Drive access to browse, read, or
            modify your general Drive documents.
          </p>
        </PublicSection>

        <PublicSection title="How Emberlist uses your data">
          <ul className="list-disc space-y-2 pl-5">
            <li>to show your tasks and projects inside the app</li>
            <li>to keep an account-bound device cache responsive</li>
            <li>
              to synchronize your workspace between authorized devices
            </li>
            <li>to show which account is connected for sync</li>
            <li>to carry out requests from Codex clients you authorize</li>
            <li>to understand onboarding, feature adoption, and reliability</li>
          </ul>
        </PublicSection>

        <PublicSection title="Anonymous analytics">
          <p>
            Web page-view analytics are processed by Vercel. First-party events
            from web and Android are processed by Emberlist and stored as daily
            counters, anonymous active-install sets, cohorts, feature-use sets,
            and version breakdowns in Upstash Redis. Random per-event IDs are
            retained for 30 days for retry deduplication; aggregate data is
            retained for up to 400 days.
          </p>
          <p>
            Each event includes an event name, platform, app version, timestamp,
            a random event ID, a resettable anonymous installation ID, and only
            event-specific enums, booleans, or broad buckets. Emberlist hashes
            the installation ID with HMAC-SHA256 before storage and never stores
            its raw value. Raw IP addresses and user agents are not stored; a
            short-lived hashed IP is used only for abuse prevention.
          </p>
          <p>
            Analytics are enabled by default and can be disabled at any time
            in Settings. Disabling analytics immediately stops new events and
            clears queued events and the local anonymous ID. Enabling it later
            creates a new ID. You can also reset the ID independently in
            Settings. Aggregate reports are available only through the private,
            allowlisted Emberlist admin dashboard.
          </p>
        </PublicSection>

        <PublicSection title="Sharing and retention">
          <p>
            Emberlist does not sell your personal data. Your data is stored
            in your own Google Drive appData storage and in account-bound
            device caches.
          </p>
          <p>
            You can sign out, clear account-bound browser data, or export your
            workspace. Signing out preserves the sync file in your Google Drive.
          </p>
          <p>
            Codex access tokens expire after one hour. Rotating refresh tokens
            expire after 90 days, grants expire after one year, mutation replay
            records expire after 24 hours, and security audit records are kept
            for 30 days. Disconnecting a client deletes its encrypted grant and
            invalidates its Emberlist tokens without revoking the shared Google
            authorization used by normal web sync.
          </p>
        </PublicSection>

        <PublicSection title="Contact">
          <p>
            Questions about privacy or Google Drive sync can be sent to{" "}
            {SUPPORT_EMAIL}.
          </p>
        </PublicSection>
      </div>
    </PublicSiteLayout>
  );
}

function TermsOfServicePage() {
  return (
    <PublicSiteLayout
      eyebrow="Terms of service"
      title="Terms for using Emberlist."
      description={`Last updated ${LEGAL_LAST_UPDATED}. These terms are intentionally short and written to match the current state of the app.`}
    >
      <div className="grid gap-5">
        <PublicSection title="Use of the service">
          <p>
            Emberlist is a task-management application. You may use it to
            create, edit, organize, and sync personal or work task data.
          </p>
          <p>
            You agree not to use Emberlist in a way that breaks the service,
            interferes with other users, or violates applicable law.
          </p>
        </PublicSection>

        <PublicSection title="Accounts and sync">
          <p>
            Google Drive access is required to use an Emberlist workspace. You
            are responsible for the Google account you authorize and the data
            stored there.
          </p>
          <p>
            You can sign out at any time while connected. Emberlist synchronizes
            pending changes, revokes access, and clears its account-bound device
            cache while preserving the Drive workspace.
          </p>
        </PublicSection>

        <PublicSection title="Connected tools">
          <p>
            You may install Emberlist&apos;s Codex plugin from its GitHub repository
            and authorize Codex clients to manage your Emberlist workspace.
            The connection includes broad workspace access, including semantic
            changes, deletions, raw export and, only when explicitly requested,
            exact workspace replacement. Review requested actions carefully and
            disconnect clients you no longer trust from Settings.
          </p>
        </PublicSection>

        <PublicSection title="Availability and backups">
          <p>
            Emberlist is provided on an as-is and as-available basis. Features
            may change, and sync or storage failures can happen.
          </p>
          <p>
            You are responsible for keeping backups of data you consider
            important. Emberlist includes local export and backup controls for
            that reason.
          </p>
        </PublicSection>

        <PublicSection title="Liability">
          <p>
            To the maximum extent allowed by law, Emberlist is not liable for
            indirect, incidental, special, or consequential damages, including
            loss of data, interruption of work, or other business or personal
            losses resulting from use of the app.
          </p>
        </PublicSection>

        <PublicSection title="Changes and contact">
          <p>
            These terms may be updated as Emberlist changes. The page date will
            be updated when that happens.
          </p>
          <p>Questions about these terms can be sent to {SUPPORT_EMAIL}.</p>
        </PublicSection>
      </div>
    </PublicSiteLayout>
  );
}
