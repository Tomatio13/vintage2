import type { MonitorAgent } from "../../shared/monitor.js";
import {
  Bot,
  Folder,
  FolderOpen,
  MoreHorizontal,
  Home,
  Plus,
  RefreshCw,
  Settings,
  SquareTerminal,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import type {
  DesktopUpdateStatus,
  TerminalAttentionReason,
  TerminalAttentionState,
  TerminalAttentionStatus,
} from "../../shared/desktop.js";
import { AgentBadge } from "./AgentBadge.js";
import { AgentStatusIcon } from "./AgentStatusIcon.js";
import { strongestAgentStatus, type AgentNavigationState } from "../lib/agentStatus.js";
import { Button } from "./Button.js";
import { SidebarGary } from "./SidebarGary.js";
import { useUiStore } from "../store/uiStore.js";

export interface SidebarWorkspace {
  id: string;
  name: string;
  kind?: "home" | "project";
  available?: boolean;
  tabs: Array<{ id: string; title: string; panes: Array<{ kind?: string }> }>;
  activeTabId: string;
}

export interface SidebarAttentionItem {
  paneId: string;
  rexRunId?: string;
  sessionId: string;
  paneTitle: string;
  tabId: string;
  tabTitle: string;
  workspaceId: string;
  workspaceName: string;
  status: TerminalAttentionStatus;
  source: TerminalAttentionState["source"] | "rex";
  attentionLevel: 1 | 2 | 3 | 4;
  reason?: TerminalAttentionReason;
  durationMs?: number;
  judgmentConfidence?: number;
  judgmentModel?: string;
  lastActivityAt: number;
}

export function Sidebar({
  workspaces,
  attentionItems,
  agentStatusByTabId,
  agentsByTabId,
  agentStatesByTabId,
  activeWorkspaceId,
  onOpenWorkspace,
  onNewSpace,
  onNewRex,
  onNewAcp = () => {},
  canCreateSpace = true,
  canCreateRex = false,
  canCreateAcp = canCreateSpace,
  onLocateWorkspace = () => {},
  onRemoveWorkspace = () => {},
  onSelectWorkspace,
  onSelectTab,
  onOpenSettings,
}: {
  workspaces: SidebarWorkspace[];
  attentionItems: SidebarAttentionItem[];
  agentStatusByTabId?: Record<string, AgentNavigationState>;
  agentsByTabId?: Record<string, MonitorAgent[]>;
  agentStatesByTabId?: Record<string, Partial<Record<MonitorAgent, AgentNavigationState>>>;
  activeWorkspaceId: string | null;
  onOpenWorkspace(): void;
  onNewSpace(): void;
  onNewRex?(): void;
  onNewAcp?(): void;
  canCreateSpace?: boolean;
  canCreateRex?: boolean;
  canCreateAcp?: boolean;
  onLocateWorkspace?(workspaceId: string): void;
  onRemoveWorkspace?(workspaceId: string): void;
  onSelectWorkspace(workspaceId: string): void;
  onSelectTab(workspaceId: string, tabId: string): void;
  onOpenSettings(): void;
}) {
  const showGary = useUiStore((state) => state.sidebarGaryEnabled !== false);
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus | null>(null);
  const [updateCheckBusy, setUpdateCheckBusy] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [collapsedWorkspaceIds, setCollapsedWorkspaceIds] = useState<Set<string>>(new Set());
  const [menuWorkspaceId, setMenuWorkspaceId] = useState<string | null>(null);
  const desktop = window.desktop;

  useEffect(() => {
    const bridge = window.desktop;
    if (!bridge) return;
    let cancelled = false;
    const unsubscribe = bridge.onUpdateStatusChanged(setUpdateStatus);
    void bridge
      .getUpdateStatus()
      .then((status) => {
        if (!cancelled) setUpdateStatus(status);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let message: string | null = null;
    if (updateStatus?.status === "up-to-date") {
      message = `VINTAGE ${updateStatus.currentVersion} is up to date.`;
    } else if (updateStatus?.status === "available") {
      message = `Version ${updateStatus.availableVersion} is available. Open Settings > Updates.`;
    } else if (updateStatus?.status === "downloaded") {
      message =
        updateStatus.installMethod === "installed"
          ? `Version ${updateStatus.availableVersion} was installed. Restart VINTAGE to apply it.`
          : updateStatus.installMethod === "system-installer"
            ? `Version ${updateStatus.availableVersion} is ready. Open Settings > Updates to install it.`
            : `Version ${updateStatus.availableVersion} is ready. Open Settings > Updates to restart.`;
    } else if (updateStatus?.status === "error") {
      message = `Update failed: ${updateStatus.message}`;
    }

    setUpdateNotice(message);
    if (!message) return;
    const timer = setTimeout(() => setUpdateNotice(null), 6_000);
    return () => clearTimeout(timer);
  }, [updateStatus]);

  const checkForUpdates = async () => {
    if (!desktop || updateCheckBusy || updateStatus?.status === "unsupported") return;
    setUpdateCheckBusy(true);
    try {
      setUpdateStatus(await desktop.checkForUpdates());
    } catch (error) {
      setUpdateStatus({
        status: "error",
        currentVersion: updateStatus?.currentVersion ?? "unknown",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setUpdateCheckBusy(false);
    }
  };

  const updateButtonTitle = (() => {
    if (!desktop) return "Update checks are available in the Electron edition.";
    if (updateCheckBusy || updateStatus?.status === "checking") return "Checking for updates…";
    if (!updateStatus) return "Check for updates";
    switch (updateStatus.status) {
      case "idle":
        return "Check for updates";
      case "unsupported":
        return updateStatus.message;
      case "up-to-date":
        return "VINTAGE is up to date.";
      case "available":
        return `Version ${updateStatus.availableVersion} is available. Open Settings > Updates to install.`;
      case "downloading":
        return `Downloading version ${updateStatus.availableVersion}… ${updateStatus.percent.toFixed(0)}%.`;
      case "downloaded":
        if (updateStatus.installMethod === "installed") {
          return `Version ${updateStatus.availableVersion} was installed. Open Settings > Updates to restart.`;
        }
        return updateStatus.installMethod === "system-installer"
          ? `Version ${updateStatus.availableVersion} is ready. Open Settings > Updates to install it.`
          : `Version ${updateStatus.availableVersion} is ready. Open Settings > Updates to restart.`;
      case "error":
        return `Update failed: ${updateStatus.message}`;
    }
  })();

  const attentionCountByWorkspace = new Map<string, number>();
  for (const item of attentionItems) {
    attentionCountByWorkspace.set(
      item.workspaceId,
      (attentionCountByWorkspace.get(item.workspaceId) ?? 0) + 1,
    );
  }

  const renderWorkspace = (workspace: SidebarWorkspace) => {
    const active = workspace.id === activeWorkspaceId;
    const expanded = !collapsedWorkspaceIds.has(workspace.id);
    const attentionCount = attentionCountByWorkspace.get(workspace.id) ?? 0;
    const workspaceAgentStatus = strongestAgentStatus(
      workspace.tabs.map((tab) => agentStatusByTabId?.[tab.id]),
    );
    return (
      <section className="mb-2" key={workspace.id}>
        <div
          className="group/workspace relative flex items-center gap-1"
          onMouseLeave={() => setMenuWorkspaceId(null)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMenuWorkspaceId(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setMenuWorkspaceId(null);
              event.currentTarget.querySelector<HTMLButtonElement>("[aria-haspopup]")?.focus();
            }
          }}
        >
          <button
            aria-pressed={active}
            aria-expanded={expanded}
            className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left text-ui-sm ${active ? "bg-selected text-foreground" : "text-foreground-subtle hover:bg-hover"}`}
            onClick={() => {
              setMenuWorkspaceId(null);
              setCollapsedWorkspaceIds((previous) => {
                const next = new Set(previous);
                if (next.has(workspace.id)) next.delete(workspace.id);
                else next.add(workspace.id);
                return next;
              });
              onSelectWorkspace(workspace.id);
            }}
          >
            {workspace.kind === "home" ? (
              <Home className="size-4 shrink-0 text-foreground" />
            ) : !expanded ? (
              <Folder className="size-4 shrink-0 text-foreground" />
            ) : (
              <FolderOpen className="size-4 shrink-0 text-foreground" />
            )}
            <AgentStatusIcon state={workspaceAgentStatus} />
            <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
            {workspace.available === false && (
              <span className="shrink-0 text-ui-xs text-warning">Missing</span>
            )}
            {attentionCount > 0 && (
              <span
                aria-label={`${attentionCount} items need attention`}
                className="rounded-full bg-destructive/15 px-1.5 font-mono text-ui-xs text-destructive"
              >
                {attentionCount}
              </span>
            )}
          </button>
          {workspace.kind === "project" && (
            <div className="flex shrink-0 items-center">
              {workspace.available === false && (
                <button
                  aria-label={`Locate ${workspace.name}`}
                  className="grid size-7 place-items-center rounded-md text-foreground-subtle hover:bg-hover hover:text-foreground"
                  title={`Locate ${workspace.name}`}
                  onClick={() => onLocateWorkspace(workspace.id)}
                >
                  <FolderOpen aria-hidden="true" className="size-3.5" />
                </button>
              )}
              <button
                aria-label={`Actions for ${workspace.name}`}
                aria-haspopup="menu"
                aria-expanded={menuWorkspaceId === workspace.id}
                className="invisible grid size-7 place-items-center rounded-md text-foreground-subtle hover:bg-hover hover:text-foreground group-hover/workspace:visible group-focus-within/workspace:visible"
                title={`Actions for ${workspace.name}`}
                onClick={() =>
                  setMenuWorkspaceId((current) => (current === workspace.id ? null : workspace.id))
                }
              >
                <MoreHorizontal aria-hidden="true" className="size-3.5" />
              </button>
              {menuWorkspaceId === workspace.id && (
                <div
                  role="menu"
                  aria-label={`Actions for ${workspace.name}`}
                  className="absolute right-0 top-full z-30 rounded-lg border border-border bg-panel p-1 shadow-lg"
                >
                  <button
                    role="menuitem"
                    className="flex items-center gap-2 rounded-md px-3 py-1.5 text-ui-sm text-foreground hover:bg-hover"
                    onClick={() => {
                      setMenuWorkspaceId(null);
                      onRemoveWorkspace(workspace.id);
                    }}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                    Remove
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <div hidden={!expanded} className="ml-3 mt-1 border-l border-border pl-2">
          {workspace.tabs.map((tab) => {
            const selected = active && tab.id === workspace.activeTabId;
            const tabAgentStatus = agentStatusByTabId?.[tab.id] ?? null;
            const label =
              tab.panes.length === 1 && tab.panes[0]?.kind === "rex" ? "Rex" : tab.title;
            return (
              <button
                aria-label={label}
                aria-describedby={`space-status-${tab.id}`}
                aria-pressed={selected}
                className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-ui-sm ${selected ? "bg-hover text-foreground" : "text-foreground-subtle hover:bg-hover"}`}
                key={tab.id}
                onClick={() => onSelectTab(workspace.id, tab.id)}
              >
                <AgentStatusIcon
                  id={`space-status-${tab.id}`}
                  state={tabAgentStatus}
                  showTerminal
                />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {(agentsByTabId?.[tab.id]?.length ?? 0) > 0 && (
                  <span className="flex shrink-0 items-center gap-1">
                    {agentsByTabId![tab.id]!.map((agent) => (
                      <AgentBadge
                        key={agent}
                        agent={agent}
                        state={agentStatesByTabId?.[tab.id]?.[agent]}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  };
  const localWorkspaces = workspaces.filter((workspace) => workspace.kind === "home");
  const projectWorkspaces = workspaces.filter((workspace) => workspace.kind !== "home");

  return (
    <aside className="icon-motion-surface relative flex h-full min-w-0 flex-col bg-sidebar">
      <header className="window-drag flex h-12 shrink-0 items-center justify-between px-3">
        <span className="text-ui-sm font-semibold text-foreground-subtle">Workspace</span>
        <Button
          aria-label="Open workspace"
          className="size-7 rounded-lg px-0"
          size="icon"
          variant="ghost"
          onClick={onOpenWorkspace}
        >
          <Plus aria-hidden="true" className="size-4 text-foreground" />
        </Button>
      </header>
      <div className="space-y-1 px-2 py-3">
        <Button
          className="w-full justify-start"
          variant="ghost"
          disabled={!canCreateSpace}
          onClick={onNewSpace}
        >
          <Plus aria-hidden="true" className="size-4 text-foreground" />
          New space
        </Button>
        {onNewRex && (
          <Button
            className="w-full justify-start"
            variant="ghost"
            disabled={!canCreateRex}
            onClick={onNewRex}
          >
            <SquareTerminal aria-hidden="true" className="size-4 text-foreground" />
            New Rex
          </Button>
        )}
        <Button
          className="w-full justify-start"
          variant="ghost"
          disabled={!canCreateAcp}
          onClick={onNewAcp}
        >
          <Bot aria-hidden="true" className="size-4 text-foreground" />
          New ACP
        </Button>
        <Button className="w-full justify-start" variant="ghost" onClick={onOpenWorkspace}>
          <FolderOpen aria-hidden="true" className="size-4 text-foreground" />
          Open folder
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {localWorkspaces.length > 0 && (
          <>
            <div className="px-1 pb-1 pt-4 text-ui-base font-semibold text-foreground">Local</div>
            {localWorkspaces.map(renderWorkspace)}
          </>
        )}
        <div className="px-1 pb-1 pt-4 text-ui-base font-semibold text-foreground">Projects</div>
        {projectWorkspaces.length === 0 ? (
          <p className="px-1 py-2 text-ui-base text-foreground-subtle">No open projects.</p>
        ) : (
          projectWorkspaces.map(renderWorkspace)
        )}
      </div>
      {updateNotice && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute bottom-[4.5rem] left-2 right-2 z-20 rounded-lg border border-border bg-panel px-3 py-2 text-ui-sm text-foreground shadow-lg"
          role="status"
        >
          {updateNotice}
        </div>
      )}
      {showGary && <SidebarGary />}
      <footer className="flex h-16 shrink-0 items-center justify-between border-t border-border px-3 text-ui-sm text-foreground-subtle">
        <span className="flex items-center gap-2">
          <img alt="" aria-hidden="true" className="size-[18px]" src="./favicon.svg" />
          VINTAGE
        </span>
        <div className="flex items-center gap-1">
          <Button
            aria-label="Check for updates"
            className="relative size-7 rounded-lg px-0"
            disabled={
              !desktop ||
              updateCheckBusy ||
              updateStatus?.status === "unsupported" ||
              updateStatus?.status === "checking"
            }
            size="icon"
            title={updateButtonTitle}
            variant="ghost"
            onClick={() => void checkForUpdates()}
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-4 text-foreground ${updateCheckBusy || updateStatus?.status === "checking" ? "animate-spin" : ""}`}
            />
            {(updateStatus?.status === "available" || updateStatus?.status === "downloaded") && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 size-1.5 rounded-full bg-brand"
              />
            )}
          </Button>
          <Button
            aria-label="Open settings"
            className="size-7 rounded-lg px-0"
            size="icon"
            variant="ghost"
            onClick={onOpenSettings}
          >
            <Settings aria-hidden="true" className="size-4 text-foreground" />
          </Button>
        </div>
      </footer>
    </aside>
  );
}
