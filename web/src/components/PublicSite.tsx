import type { ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { SUPPORT_EMAIL } from "../lib/support";

export default function PublicSite() {
  const { pathname } = useLocation();
  switch (pathname) {
    case "/privacy":
      return <PrivacyPolicyPage />;
    case "/terms":
      return <TermsOfServicePage />;
    default:
      return <MarketingHomePage />;
  }
}

const LEGAL_LAST_UPDATED = "December 28, 2026";
const GITHUB_REPOSITORY_URL = "https://github.com/notpranavshinde/emberlist";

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
                Tasks synchronized across your devices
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
      eyebrow="Cloud-synced task management"
      title="A fast task app that speaks in natural language and stays in sync."
      description="Capture work the way you think: dates, projects, priorities, repeats, reminders, and subtasks in one quick line. Sign in with Google and Emberlist keeps one hosted workspace synchronized across Android and the web."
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
          <PublicSection title="Built for real task maintenance">
            <p>
              Emberlist handles recurring work, overdue cleanup, subtasks,
              projects, sections, reminders, deadlines, bulk actions, and
              keyboard-first workflows without making capture feel heavy.
            </p>
          </PublicSection>

          <PublicSection title="Private by default">
            <p>
              This is a personal deployment: only its owner&apos;s Google account
              can open the workspace. Sign-in asks for your name and email
              address, not access to your files.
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

          <PublicSection title="Hosted sync">
            <p>
              Your workspace is stored in Emberlist&apos;s PostgreSQL database
              so every signed-in device sees the same tasks. Task data is not
              sold.
            </p>
          </PublicSection>

          <PublicSection title="Open source">
            <p>
              Emberlist is open source, so you can inspect how local storage,
              recurrence, and cloud sync work before trusting it with your task
              system.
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

function PrivacyPolicyPage() {
  return (
    <PublicSiteLayout
      eyebrow="Privacy policy"
      title="How Emberlist stores and uses your data."
      description={`Last updated ${LEGAL_LAST_UPDATED}. This page explains the hosted workspace, device caches, Google sign-in, and analytics.`}
    >
      <div className="grid gap-5">
        <PublicSection title="What Emberlist collects">
          <p>
            Emberlist stores the task data you create in the app, including
            tasks, projects, sections, reminders, locations, recurrence
            settings, and related task metadata.
          </p>
          <p>
            When you sign in with Google, Emberlist receives your Google
            account identifier, email address, and basic profile name. It uses
            them to confirm that you own the workspace and to show which account
            is connected. It does not request access to Google Drive, Gmail, or
            your other Google data.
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
            Your workspace is hosted in a PostgreSQL database operated for
            Emberlist and linked to your Google account identifier. It is sent
            between your devices and the service over HTTPS. Hosting and
            database providers process it to run the service.
          </p>
          <p>
            Each signed-in browser and device also keeps a local copy so the app
            stays responsive and works through connection interruptions. Changes
            made offline are uploaded when the connection returns.
          </p>
          <p>
            Deleting an item marks it as deleted so the change can reach your
            other devices, and that marked record can remain in the hosted
            workspace.
          </p>
          <p>
            If a browser holds data that differs from the hosted workspace when
            it first connects, Emberlist keeps a private backup in that browser.
            You can download or delete it in Settings.
          </p>
          <p>
            Earlier versions of Emberlist kept a sync file in your Google Drive
            app data. Emberlist no longer reads or changes it. You can remove it
            from Google Drive under Settings, Manage apps.
          </p>
        </PublicSection>

        <PublicSection title="How Emberlist uses your data">
          <ul className="list-disc space-y-2 pl-5">
            <li>to show your tasks and projects inside the app</li>
            <li>to keep an account-bound device cache responsive</li>
            <li>to synchronize your workspace between your signed-in devices</li>
            <li>to confirm that only the workspace owner can open it</li>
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
            Emberlist does not sell your personal data. The hosted workspace is
            kept until it is deleted.
          </p>
          <p>
            Signing out ends the browser session and clears its workspace cache.
            The hosted workspace and any private backups in that browser are
            preserved. To ask for your hosted workspace to be deleted, contact
            support.
          </p>
        </PublicSection>

        <PublicSection title="Contact">
          <p>Questions about privacy or sync can be sent to {SUPPORT_EMAIL}.</p>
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
            A Google sign-in is required to use a hosted Emberlist workspace,
            and this deployment serves only its owner&apos;s account. You are
            responsible for the Google account you sign in with.
          </p>
          <p>
            Sync uploads your changes to the hosted workspace. Signing out
            sends pending changes first and then clears the browser cache while
            preserving the hosted workspace.
          </p>
        </PublicSection>

        <PublicSection title="Availability and backups">
          <p>
            Emberlist is provided on an as-is and as-available basis. Features
            may change, and sync or storage failures can happen.
          </p>
          <p>
            You are responsible for keeping backups of data you consider
            important. The Android app keeps local backups on your device.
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
