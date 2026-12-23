import { useEffect, useState } from "react";
import { adminApi, canManage, SignedOut } from "./api";
import { AccountSection, SignOutSection } from "./account";
import { CodingAgentsSection } from "./coding-agents";
import { RemoteAgentsSection } from "./remote-agents";
import { DesktopDownloads } from "./downloads";
import { DelegationSection } from "./delegation";
import { DesktopSection } from "./desktop";
import { EnvironmentSection } from "./environment";
import { MembersSection } from "./members";
import { OrganizationSection, WorkspaceSection } from "./organization";
import { PoliciesSection, WorkspaceLeadersSection } from "./policies";
import { TokensSection } from "./tokens";
import { UsageRefused, UsageSection, type UsageRange } from "./usage";
import { UsagePersonPage } from "./usage-people";
import { useLoad } from "./use-load";
import "./admin.css";
import { loginHref } from "../app-path";
import {
  AppWindow,
  BarChart3,
  Building2,
  CircleUserRound,
  KeyRound,
  LockKeyhole,
  Plug,
  Search,
  ShieldCheck,
  SunMoon,
  Users2,
} from "lucide-react";
import { ThemeSelector } from "../shell/theme-selector";
import { Button, Skeleton } from "../shell/ui";
import s from "./settings.module.css";
import { useProductCapabilities } from "../features/product-capabilities";

/** Hosted settings-layout.tsx sections, minus billing/development. */
export const SETTINGS_SECTIONS = [
  {
    id: "appearance",
    label: "Appearance",
    group: "Preferences",
    adminOnly: false,
    icon: SunMoon,
  },
  {
    id: "account",
    label: "Account",
    group: "Preferences",
    adminOnly: false,
    icon: CircleUserRound,
  },
  {
    id: "workspace",
    label: "Workspace",
    group: "Workspace",
    adminOnly: false,
    icon: Building2,
  },
  {
    id: "connections",
    label: "Connections",
    group: "Workspace",
    adminOnly: false,
    icon: Plug,
  },
  {
    id: "tokens",
    label: "API tokens",
    group: "Workspace",
    adminOnly: true,
    icon: KeyRound,
  },
  {
    id: "environment",
    label: "Environment",
    group: "Workspace",
    adminOnly: false,
    icon: LockKeyhole,
  },
  {
    id: "organization",
    label: "Organization",
    group: "Organization",
    adminOnly: false,
    icon: Building2,
  },
  {
    id: "members",
    label: "Members",
    group: "Organization",
    adminOnly: false,
    icon: Users2,
  },
  {
    // Owner-only, and only while the install reports the usage capability.
    id: "usage",
    label: "Usage",
    group: "Organization",
    adminOnly: true,
    icon: BarChart3,
  },
  {
    id: "policies",
    label: "Policies",
    group: "Organization",
    adminOnly: true,
    icon: ShieldCheck,
  },
] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

const DESCRIPTIONS: Record<SettingsSectionId, string> = {
  appearance: "Make Relay feel right for you.",
  account: "How you sign in.",
  workspace: "Your workspace and the agents connected to it.",
  connections: "Coding agents and model accounts available to your workspace.",
  tokens: "Keys that give your tools access to this workspace.",
  environment: "Encrypted variables and API keys available to your workspace.",
  organization: "Your organization’s identity and shared settings.",
  members: "The people who share this workspace.",
  usage: "How your organization uses Relay. Counts only.",
  policies:
    "What Agent Relay Desktop uploads for everyone in your organization, and which agents lead your workspace.",
};

/** Hosted: a workspace still named "Default" is shown by its organization's name. */
function workspaceDisplayName(workspaceName: string, organizationName: string) {
  return /^default(?: workspace)?$/i.test(workspaceName.trim())
    ? organizationName
    : workspaceName;
}

export function settingsHash(section: SettingsSectionId) {
  return `#/settings/${section}`;
}

export function Settings(props: {
  section: string;
  /** Usage drill-down: `#/settings/usage/people/<userId>`. */
  person?: string;
  days?: UsageRange;
}) {
  const {
    capabilities,
    status: capabilityStatus,
    reload: reloadCapabilities,
  } = useProductCapabilities();
  const {
    data: context,
    error,
    reload,
  } = useLoad((signal) => adminApi.context(signal));
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (error instanceof SignedOut) window.location.replace(loginHref());
  }, [error]);

  const manage = context ? canManage(context.currentOrganization.role) : false;
  const owner = context?.currentOrganization.role === "owner";
  // relaycontrol refuses a guest every workspace and organization read.
  const guest = context?.currentOrganization.role === "guest";
  // The counts (`usage`) and the per-person view (`usage_people`) are gated
  // independently; either one opens the owner-only Usage page.
  const peopleAllowed = capabilities.usage_people && owner;
  const usageAllowed = (capabilities.usage || capabilities.usage_people) && owner;
  const visible = SETTINGS_SECTIONS.filter(
    (item) =>
      (manage || !item.adminOnly) &&
      (item.id !== "usage" || usageAllowed) &&
      (!guest || item.group === "Preferences"),
  );
  // A direct #/settings/usage link stays on Usage so a refusal is explicit.
  const active: SettingsSectionId =
    props.section === "usage" && !guest
      ? "usage"
      : (visible.find((item) => item.id === props.section)?.id ?? (guest ? "account" : "workspace"));
  const shown = visible.filter((item) =>
    item.label.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  // Control's own page for owners and admins, so a link and not a section.
  const assistantApps = manage && capabilities.assistants
    && "assistant applications".includes(filter.trim().toLowerCase());
  const groups = ["Preferences", "Workspace", "Organization"];
  // While the context loads, head the page with the requested section.
  const requested = SETTINGS_SECTIONS.find((item) => item.id === props.section);
  const heading = context ? active : (requested?.id ?? active);
  const activeLabel = SETTINGS_SECTIONS.find(
    (item) => item.id === heading,
  )?.label;

  return (
    <div className={`${s.page} settings`}>
      <div className={s.workspace}>
        <aside className={s.sidebar} aria-label="Settings navigation">
          <label className={s.search} data-slot="input-group">
            <Search size={15} aria-hidden="true" />
            <input
              data-slot="input-group-control"
              type="search"
              placeholder="Search settings…"
              aria-label="Search settings"
              className="bg-transparent outline-none placeholder:text-muted-foreground"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          <nav className={s.tabs} aria-label="Settings">
            {groups.map((group) => {
              const items = shown.filter((item) => item.group === group);
              const apps = group === "Workspace" && assistantApps;
              if (!items.length && !apps) return null;
              return (
                <div key={group} role="group" aria-label={`${group} settings`}>
                  <p className={s.groupLabel}>{group}</p>
                  {items.map(({ id, label, icon: Icon }) => (
                    <a
                      key={id}
                      href={settingsHash(id)}
                      className={s.tab}
                      data-state={id === active ? "active" : "inactive"}
                      aria-current={id === active ? "page" : undefined}
                    >
                      <Icon size={16} aria-hidden="true" />
                      {label}
                    </a>
                  ))}
                  {apps && (
                    <a href="/cloud/assistants/apps" className={s.tab} data-state="inactive">
                      <AppWindow size={16} aria-hidden="true" />
                      Assistant applications
                    </a>
                  )}
                </div>
              );
            })}
          </nav>
          {shown.length === 0 && !assistantApps && (
            <p className={s.noResults} role="status">
              No settings found.
            </p>
          )}
        </aside>
        <div className={s.detail}>
          <header className={s.heading}>
            <h1>{activeLabel ?? "Settings"}</h1>
            <p>
              {heading === "usage" && peopleAllowed
                ? "How your organization and its members use Relay."
                : DESCRIPTIONS[heading]}
            </p>
          </header>
          {error && !(error instanceof SignedOut) && (
            <p role="alert">
              {error.message}{" "}
              <Button variant="outline" size="sm" onClick={reload}>
                Try again
              </Button>
            </p>
          )}
          {error instanceof SignedOut && (
            <p role="alert">Taking you to sign in…</p>
          )}
          {active === "appearance" && <ThemeSelector />}
          {active !== "appearance" && !context && !error && (
            <div
              role="status"
              aria-label="Loading settings…"
              className="flex flex-col gap-4"
            >
              <span className="sr-only">Loading settings…</span>
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          )}
          {context && active !== "appearance" && (
            <div className={s.content} data-section={active}>
              {active === "workspace" && (
                <>
                  <WorkspaceSection context={context} />
                  <DesktopSection context={context} />
                  <DesktopDownloads />
                </>
              )}
              {active === "account" && (
                <>
                  <AccountSection email={context.user.email} />
                  <SignOutSection />
                </>
              )}
              {active === "connections" && (
                // Hosted SettingsPageView connections slot: one padded column.
                // Hosted's "Free runs with Agent Relay tokens" card (Agent
                // Relay-paid) is omitted on self-host. Hosted's body text is
                // 16px/24px, which this section inherits there.
                <div className="flex flex-col gap-6 p-6 text-base">
                  <CodingAgentsSection
                    key={context.currentWorkspace.id}
                    workspaceId={context.currentWorkspace.id}
                    workspaceName={workspaceDisplayName(
                      context.currentWorkspace.name,
                      context.currentOrganization.name,
                    )}
                  />
                  <RemoteAgentsSection key={`remote-${context.currentWorkspace.id}`}
                    workspaceId={context.currentWorkspace.id}
                    organizationId={context.currentOrganization.id} canManage={manage} />
                </div>
              )}
              {active === "tokens" && manage && (
                <TokensSection
                  workspaceId={context.currentWorkspace.id}
                  flowsEnabled={capabilities.flows}
                />
              )}
              {active === "environment" && (
                <EnvironmentSection
                  workspaceId={context.currentWorkspace.id}
                  canManage={manage}
                />
              )}
              {active === "organization" && (
                <OrganizationSection
                  context={context}
                  canManage={manage}
                  onRenamed={reload}
                />
              )}
              {active === "usage" &&
                (props.person !== undefined && peopleAllowed ? (
                  <UsagePersonPage
                    key={`${context.currentOrganization.id}:${props.person}`}
                    organizationId={context.currentOrganization.id}
                    userId={props.person}
                    workspaceId={context.currentWorkspace.id}
                    initialDays={props.days}
                  />
                ) : props.person === undefined && usageAllowed ? (
                  <UsageSection
                    key={context.currentOrganization.id}
                    organizationId={context.currentOrganization.id}
                    counts={capabilities.usage}
                    people={peopleAllowed}
                    initialDays={props.days}
                  />
                ) : context.currentOrganization.role !== "owner" ? (
                  <UsageRefused reason="owner" />
                ) : capabilityStatus === "loading" ? (
                  <div role="status" aria-label="Checking availability…">
                    <Skeleton className="m-6 h-24" />
                  </div>
                ) : capabilityStatus === "unavailable" ? (
                  <UsageRefused
                    reason="unchecked"
                    onRetry={reloadCapabilities}
                  />
                ) : (
                  <UsageRefused
                    reason={props.person !== undefined ? "people-disabled" : "disabled"}
                  />
                ))}
              {active === "policies" && manage && (
                <>
                  <PoliciesSection
                    key={context.currentOrganization.id}
                    organizationId={context.currentOrganization.id}
                  />
                  <WorkspaceLeadersSection
                    key={`leaders-${context.currentWorkspace.id}`}
                    workspaceId={context.currentWorkspace.id}
                  />
                </>
              )}
              {active === "members" && (
                // Hosted's members tab: the Trusted delegates card, then the roster.
                <div className="flex flex-col gap-6">
                  <DelegationSection
                    key={`delegation-${context.currentWorkspace.id}`}
                    workspaceId={context.currentWorkspace.id}
                    canManage={manage}
                  />
                  <MembersSection
                    key={context.currentWorkspace.id}
                    workspaceId={context.currentWorkspace.id}
                    organizationId={context.currentOrganization.id}
                    organizationName={context.currentOrganization.name}
                    viewerRole={context.currentOrganization.role}
                    currentUserId={context.user.id}
                    canManage={manage}
                    onChanged={reload}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
