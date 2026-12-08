import type { AcpForkSource } from "../shared/acp.js";
import { rexLaunchLabels, type RexLaunchKind } from "../shared/rex.js";
import type { MonitorAgent } from "../shared/monitor.js";
import { agentStatesForPanes, agentsForPanes, monitorAgentsByPane } from "./lib/agentIdentity.js";
import { sessionPathsEqual } from "../shared/sessionHistory.js";
import { acpForkRequests, sessionLaunch } from "./lib/sessionLaunch.js";
import { useWorkspaceWallpaper } from "./lib/workspaceWallpaper.js";
import { applyTheme, wallpaperDefaults } from "./lib/themes.js";
import { browserShortcut } from "../shared/browserShortcuts.js";
import { Check, CircleAlert, FolderOpen, OctagonAlert, Plus, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { WORKSPACE_LIMITS } from "../shared/desktop.js";

import type {
  AttentionNotificationTarget,
  RegisteredWorkspace,
  RestoredWorkspaceState,
  TerminalAttentionState,
  WorkspacePaneLayoutSnapshot,
  WorkspacePaneSnapshot,
  WorkspaceSpaceSnapshot,
} from "../shared/desktop.js";
import { Button } from "./components/Button.js";
import { AcpPanel } from "./components/AcpPanel.js";
import { AgentStatusIcon } from "./components/AgentStatusIcon.js";
import { AttentionToast } from "./components/AttentionToast.js";
import { CommandPalette, type CommandPaletteItem } from "./components/CommandPalette.js";
import { FileViewer } from "./components/FileViewer.js";
import { RexTerminalPanel } from "./components/RexTerminalPanel.js";
import { RexCloseDialog } from "./components/RexCloseDialog.js";
import { RexDialog } from "./components/RexDialog.js";
import { useRexAttention } from "./hooks/useRexAttention.js";
import { ResizeHandle } from "./components/ResizeHandle.js";
import { CharacterRipple } from "./components/CharacterRipple.js";
import { SettingsDialog } from "./components/SettingsDialog.js";
import { SidePane } from "./components/SidePane.js";
import { SpaceTabStrip } from "./components/SpaceTabStrip.js";
import { useMonitorSessionNotifications } from "./hooks/useMonitorSessionNotifications.js";
import { claimWaitToast, monitorWaitSummary } from "./lib/monitorSessionAttention.js";
import { useMonitorSnapshot } from "./hooks/useMonitorSnapshot.js";
import {
  monitorStatusByPane,
  rexAgentStatus,
  strongestAgentStatus,
  type AgentNavigationState,
} from "./lib/agentStatus.js";
import { eventKey, findInTerminalEvent, shortcutBinding, shortcutLabel } from "./lib/shortcuts.js";
import {
  Sidebar,
  type SidebarAttentionHistoryItem,
  type SidebarAttentionItem,
} from "./components/Sidebar.js";
import { TerminalPanel } from "./components/TerminalPanel.js";
import { WindowFrame } from "./components/WindowFrame.js";
import { type ShortcutAction, type ShortcutBinding, useUiStore } from "./store/uiStore.js";

type TerminalPane = Extract<WorkspacePaneSnapshot, { kind: "terminal" }>;
type FilePane = Extract<WorkspacePaneSnapshot, { kind: "file" }>;
type RexPane = Extract<WorkspacePaneSnapshot, { kind: "rex" }>;
type AcpPane = Extract<WorkspacePaneSnapshot, { kind: "acp" }>;
type Pane = WorkspacePaneSnapshot;
type PaneLayout = WorkspacePaneLayoutSnapshot;
type Tab = WorkspaceSpaceSnapshot;
type VintageWorkspace = RegisteredWorkspace & {
  tabs: Tab[];
  activeTabId: string;
  available: boolean;
};
type RexCloseRequest = {
  workspaceId: string;
  runIds: string[];
  closeView(): void;
};
type ToastAttentionItem = { id: string; item: SidebarAttentionItem };

const MAX_PANES = WORKSPACE_LIMITS.panesPerSpace;
const MAX_WEBGL_PANES = 8;
const MAX_LAYOUT_DEPTH = WORKSPACE_LIMITS.layoutDepth;
const id = () => crypto.randomUUID();

function updateFilePaneTargetLine(pane: FilePane, targetLine: number | undefined): FilePane {
  if (targetLine !== undefined) return { ...pane, targetLine };
  const { targetLine: previousLine, ...filePane } = pane;
  void previousLine;
  return filePane;
}

function nextNumberedTitle(prefix: string, titles: string[]): string {
  const pattern = new RegExp(`^${prefix} (\\d+)$`);
  const highestNumber = titles.reduce((highest, title) => {
    const match = pattern.exec(title);
    return Math.max(highest, match ? Number(match[1]) : 0);
  }, 0);
  return `${prefix} ${highestNumber + 1}`;
}

function createSpace(title: string): Tab {
  const pane: TerminalPane = { id: id(), title: "Terminal 1", kind: "terminal" };
  return {
    id: id(),
    title,
    panes: [pane],
    layout: { type: "pane", paneId: pane.id },
    activePaneId: pane.id,
  };
}

function strongestAttention(
  tab: Tab,
  states: Record<string, TerminalAttentionState>,
): TerminalAttentionState | null {
  return (
    tab.panes
      .map((pane) => states[pane.id])
      .filter((state): state is TerminalAttentionState => Boolean(state))
      .sort((left, right) => right.attentionLevel - left.attentionLevel)[0] ?? null
  );
}

function collectAttentionItems(
  workspaces: VintageWorkspace[],
  states: Record<string, TerminalAttentionState>,
): SidebarAttentionItem[] {
  const items: SidebarAttentionItem[] = [];
  for (const workspace of workspaces) {
    for (const tab of workspace.tabs) {
      for (const pane of tab.panes) {
        const state = states[pane.id];
        if (!state || state.attentionLevel === 0) continue;
        items.push({
          paneId: pane.id,
          paneTitle: pane.title,
          tabId: tab.id,
          tabTitle: tab.title,
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          status: state.status,
          ...(state.reason === undefined ? {} : { reason: state.reason }),
          ...(state.durationMs === undefined ? {} : { durationMs: state.durationMs }),
          ...(state.judgmentConfidence === undefined
            ? {}
            : { judgmentConfidence: state.judgmentConfidence }),
          ...(state.judgmentModel === undefined ? {} : { judgmentModel: state.judgmentModel }),
          attentionLevel: state.attentionLevel,
          source: state.source,
          sessionId: state.sessionId,
          lastActivityAt: state.lastActivityAt,
        });
      }
    }
  }
  return items.sort(
    (left, right) =>
      right.attentionLevel - left.attentionLevel ||
      right.lastActivityAt - left.lastActivityAt ||
      left.paneTitle.localeCompare(right.paneTitle),
  );
}

function sidebarItemForState(
  workspaces: VintageWorkspace[],
  paneId: string,
  state: TerminalAttentionState,
): SidebarAttentionItem | null {
  if (state.attentionLevel === 0) return null;
  for (const workspace of workspaces) {
    for (const tab of workspace.tabs) {
      const pane = tab.panes.find((item) => item.id === paneId);
      if (!pane) continue;
      return {
        paneId,
        sessionId: state.sessionId,
        paneTitle: pane.title,
        tabId: tab.id,
        tabTitle: tab.title,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        status: state.status,
        source: state.source,
        attentionLevel: state.attentionLevel,
        ...(state.reason === undefined ? {} : { reason: state.reason }),
        ...(state.durationMs === undefined ? {} : { durationMs: state.durationMs }),
        ...(state.judgmentConfidence === undefined
          ? {}
          : { judgmentConfidence: state.judgmentConfidence }),
        ...(state.judgmentModel === undefined ? {} : { judgmentModel: state.judgmentModel }),
        lastActivityAt: state.lastActivityAt,
      };
    }
  }
  return null;
}

function attentionEventId(state: TerminalAttentionState): string {
  return JSON.stringify([
    state.sessionId,
    state.status,
    state.reason ?? null,
    state.semanticHash ?? null,
    state.lastExitCode ?? null,
    state.lastActivityAt,
  ]);
}

function TabAttentionBadge({ state }: { state: TerminalAttentionState | null }) {
  if (!state || state.attentionLevel === 0) return null;
  const label = ["", "LOW", "MEDIUM", "HIGH", "CRITICAL"][state.attentionLevel]!;
  const Icon =
    state.attentionLevel === 1
      ? Check
      : state.attentionLevel === 2
        ? TriangleAlert
        : state.attentionLevel === 3
          ? CircleAlert
          : OctagonAlert;
  const color =
    state.attentionLevel === 1
      ? "text-brand"
      : state.attentionLevel === 2
        ? "text-warning"
        : "text-destructive";
  return (
    <span
      aria-label={`${label} attention: ${state.status}`}
      className={`${color} ${state.attentionLevel === 4 ? "rounded-full bg-destructive/15 p-0.5" : ""}`}
      data-attention-level={state.attentionLevel}
      title={state.status.replace("_", " ")}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </span>
  );
}

function paneIds(layout: PaneLayout): string[] {
  if (layout.type === "pane") return [layout.paneId];
  return [...paneIds(layout.first), ...paneIds(layout.second)];
}

function layoutDepth(layout: PaneLayout): number {
  return layout.type === "pane"
    ? 0
    : 1 + Math.max(layoutDepth(layout.first), layoutDepth(layout.second));
}

function splitPaneLayout(
  layout: PaneLayout,
  targetPaneId: string,
  newPaneId: string,
  axis: "horizontal" | "vertical",
  depth = 0,
): PaneLayout | null {
  if (layout.type === "pane") {
    if (layout.paneId !== targetPaneId || depth >= MAX_LAYOUT_DEPTH) return null;
    return {
      type: "split",
      splitId: id(),
      axis,
      ratio: 0.5,
      first: layout,
      second: { type: "pane", paneId: newPaneId },
    };
  }
  const first = splitPaneLayout(layout.first, targetPaneId, newPaneId, axis, depth + 1);
  if (first) return { ...layout, first };
  const second = splitPaneLayout(layout.second, targetPaneId, newPaneId, axis, depth + 1);
  return second ? { ...layout, second } : null;
}

function removePaneFromLayout(layout: PaneLayout, paneId: string): PaneLayout | null {
  if (layout.type === "pane") return layout.paneId === paneId ? null : layout;
  const first = removePaneFromLayout(layout.first, paneId);
  const second = removePaneFromLayout(layout.second, paneId);
  if (!first) return second;
  if (!second) return first;
  return { ...layout, first, second };
}

function resizePaneLayout(layout: PaneLayout, splitId: string, ratio: number): PaneLayout {
  if (layout.type === "pane") return layout;
  return {
    ...layout,
    ...(layout.splitId === splitId ? { ratio } : {}),
    first: resizePaneLayout(layout.first, splitId, ratio),
    second: resizePaneLayout(layout.second, splitId, ratio),
  };
}

const PANE_RESIZE_HANDLE_SIZE = 10;

function shortcutText(shortcuts: ShortcutBinding[], action: ShortcutAction): string | undefined {
  const binding = shortcutBinding(shortcuts, action);
  return binding ? shortcutLabel(binding) : undefined;
}

type PaneBounds = {
  leftPercent: number;
  leftPixels: number;
  topPercent: number;
  topPixels: number;
  widthPercent: number;
  widthPixels: number;
  heightPercent: number;
  heightPixels: number;
};

type PositionedPane = { paneId: string; bounds: PaneBounds };
type PositionedSplitHandle = {
  splitId: string;
  axis: "horizontal" | "vertical";
  ratio: number;
  bounds: PaneBounds;
};

const ROOT_PANE_BOUNDS: PaneBounds = {
  leftPercent: 0,
  leftPixels: 0,
  topPercent: 0,
  topPixels: 0,
  widthPercent: 100,
  widthPixels: 0,
  heightPercent: 100,
  heightPixels: 0,
};

function cssLength(percent: number, pixels: number): string {
  if (pixels === 0) return `${percent}%`;
  const operator = pixels < 0 ? "-" : "+";
  return `calc(${percent}% ${operator} ${Math.abs(pixels)}px)`;
}

function positionedLayout(
  layout: PaneLayout,
  bounds = ROOT_PANE_BOUNDS,
): { panes: PositionedPane[]; handles: PositionedSplitHandle[] } {
  if (layout.type === "pane") return { panes: [{ paneId: layout.paneId, bounds }], handles: [] };

  const ratio = layout.ratio;
  const remainingRatio = 1 - ratio;
  let firstBounds: PaneBounds;
  let secondBounds: PaneBounds;

  if (layout.axis === "horizontal") {
    firstBounds = {
      ...bounds,
      widthPercent: bounds.widthPercent * ratio,
      widthPixels: bounds.widthPixels * ratio - PANE_RESIZE_HANDLE_SIZE * ratio,
    };
    secondBounds = {
      ...bounds,
      leftPercent: bounds.leftPercent + bounds.widthPercent * ratio,
      leftPixels:
        bounds.leftPixels + bounds.widthPixels * ratio + PANE_RESIZE_HANDLE_SIZE * remainingRatio,
      widthPercent: bounds.widthPercent * remainingRatio,
      widthPixels: bounds.widthPixels * remainingRatio - PANE_RESIZE_HANDLE_SIZE * remainingRatio,
    };
  } else {
    firstBounds = {
      ...bounds,
      heightPercent: bounds.heightPercent * ratio,
      heightPixels: bounds.heightPixels * ratio - PANE_RESIZE_HANDLE_SIZE * ratio,
    };
    secondBounds = {
      ...bounds,
      topPercent: bounds.topPercent + bounds.heightPercent * ratio,
      topPixels:
        bounds.topPixels + bounds.heightPixels * ratio + PANE_RESIZE_HANDLE_SIZE * remainingRatio,
      heightPercent: bounds.heightPercent * remainingRatio,
      heightPixels: bounds.heightPixels * remainingRatio - PANE_RESIZE_HANDLE_SIZE * remainingRatio,
    };
  }

  const first = positionedLayout(layout.first, firstBounds);
  const second = positionedLayout(layout.second, secondBounds);
  return {
    panes: [...first.panes, ...second.panes],
    handles: [
      { splitId: layout.splitId, axis: layout.axis, ratio, bounds },
      ...first.handles,
      ...second.handles,
    ],
  };
}

function PaneView({
  workspaceId,
  tab,
  pane,
  visible,
  webglEnabled,
  style,
  onClosePane,
  onActivatePane,
  onRenamePane,
  onAttentionChange,
  onOpenFile,
  onForkAcp,
}: {
  workspaceId: string;
  tab: Tab;
  pane: Pane;
  visible: boolean;
  webglEnabled: boolean;
  style?: CSSProperties;
  onClosePane(paneId: string): void;
  onActivatePane(paneId: string): void;
  onRenamePane(paneId: string, title: string): void;
  onAttentionChange(paneId: string, state: TerminalAttentionState | null): void;
  onForkAcp(source: AcpForkSource): void;
  onOpenFile(path: string, line?: number): void;
}) {
  const active = pane.id === tab.activePaneId;
  return (
    <div
      data-pane-id={pane.id}
      data-pane-kind={pane.kind}
      className={`relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-background ${active ? "border-pane-active-border" : "border-border"}`}
      onMouseDown={() => onActivatePane(pane.id)}
      style={style}
    >
      {pane.kind === "terminal" ? (
        <TerminalPanel
          active={visible && active}
          webglEnabled={webglEnabled}
          paneId={pane.id}
          tabTitle={tab.title}
          workspaceId={workspaceId}
          title={pane.title}
          onAttentionChange={onAttentionChange}
          onRename={(title) => onRenamePane(pane.id, title)}
        />
      ) : pane.kind === "rex" ? (
        <RexTerminalPanel
          workspaceId={workspaceId}
          runId={pane.runId}
          title={pane.title}
          visible={visible}
          active={visible && active}
        />
      ) : pane.kind === "acp" ? (
        <AcpPanel
          active={visible && active}
          paneId={pane.id}
          tabTitle={tab.title}
          workspaceId={workspaceId}
          title={pane.title}
          profileId={pane.profileId}
          resumeSessionId={pane.resumeSessionId}
          resumeSessionKey={pane.resumeSessionKey}
          onFork={onForkAcp}
          onAttentionChange={onAttentionChange}
          onRename={(title) => onRenamePane(pane.id, title)}
          onOpenFile={onOpenFile}
        />
      ) : (
        <FileViewer
          active={active}
          visible={visible}
          workspaceId={workspaceId}
          path={pane.path}
          targetLine={pane.targetLine}
          onOpenFile={onOpenFile}
        />
      )}
      <button
        aria-label={`Close ${pane.title}`}
        className={`absolute right-2 z-20 grid size-7 place-items-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${
          pane.kind === "terminal" || pane.kind === "acp" || pane.kind === "rex"
            ? "top-0.5"
            : "top-2.5"
        }`}
        title={`Close ${pane.title}`}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onClosePane(pane.id);
        }}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

function TabSurface({
  workspaceId,
  tab,
  visible,
  onClosePane,
  onActivatePane,
  onRenamePane,
  onAttentionChange,
  onResizeSplit,
  onOpenFile,
  onForkAcp,
}: {
  workspaceId: string;
  tab: Tab;
  visible: boolean;
  onClosePane(paneId: string): void;
  onActivatePane(paneId: string): void;
  onRenamePane(paneId: string, title: string): void;
  onAttentionChange(paneId: string, state: TerminalAttentionState | null): void;
  onResizeSplit(tabId: string, splitId: string, ratio: number): void;
  onForkAcp(source: AcpForkSource): void;
  onOpenFile(path: string, line?: number): void;
}) {
  const positions = positionedLayout(tab.layout);
  const boundsByPane = new Map(positions.panes.map(({ paneId, bounds }) => [paneId, bounds]));
  return (
    <section
      aria-hidden={!visible}
      className={`absolute inset-0 p-1 ${visible ? "" : "invisible pointer-events-none"}`}
    >
      <div
        data-wallpaper-layout
        className="relative h-full min-h-0 min-w-0 overflow-hidden rounded-xl bg-panel-divider"
      >
        {tab.panes.map((pane, paneIndex) => {
          const bounds = boundsByPane.get(pane.id);
          if (!bounds) return null;
          return (
            <PaneView
              key={pane.id}
              workspaceId={workspaceId}
              tab={tab}
              pane={pane}
              visible={visible}
              webglEnabled={visible && paneIndex < MAX_WEBGL_PANES}
              style={{
                position: "absolute",
                left: cssLength(bounds.leftPercent, bounds.leftPixels),
                top: cssLength(bounds.topPercent, bounds.topPixels),
                width: cssLength(bounds.widthPercent, bounds.widthPixels),
                height: cssLength(bounds.heightPercent, bounds.heightPixels),
              }}
              onClosePane={onClosePane}
              onActivatePane={onActivatePane}
              onRenamePane={onRenamePane}
              onAttentionChange={onAttentionChange}
              onOpenFile={onOpenFile}
              onForkAcp={onForkAcp}
            />
          );
        })}
        {positions.handles.map((handle) => {
          const horizontal = handle.axis === "horizontal";
          const bounds = handle.bounds;
          return (
            <div
              className="pointer-events-none absolute"
              data-layout-split-id={handle.splitId}
              key={handle.splitId}
              style={{
                left: cssLength(bounds.leftPercent, bounds.leftPixels),
                top: cssLength(bounds.topPercent, bounds.topPixels),
                width: cssLength(bounds.widthPercent, bounds.widthPixels),
                height: cssLength(bounds.heightPercent, bounds.heightPixels),
                zIndex: 10,
              }}
            >
              <ResizeHandle
                axis={horizontal ? "x" : "y"}
                label={horizontal ? "Resize pane width" : "Resize pane height"}
                max={0.85}
                min={0.15}
                relative
                value={handle.ratio}
                style={{
                  position: "absolute",
                  left: horizontal
                    ? `calc(${handle.ratio * 100}% - ${handle.ratio * PANE_RESIZE_HANDLE_SIZE}px)`
                    : 0,
                  top: horizontal
                    ? 0
                    : `calc(${handle.ratio * 100}% - ${handle.ratio * PANE_RESIZE_HANDLE_SIZE}px)`,
                  height: horizontal ? "100%" : undefined,
                  width: horizontal ? undefined : "100%",
                  pointerEvents: "auto",
                }}
                onChange={(ratio) => onResizeSplit(tab.id, handle.splitId, ratio)}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function App() {
  const ui = useUiStore();
  const wallpaper = useWorkspaceWallpaper();
  const [wallpaperUrl, setWallpaperUrl] = useState<string>();
  useEffect(() => {
    const url = wallpaper ? URL.createObjectURL(wallpaper) : undefined;
    setWallpaperUrl(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [wallpaper]);
  const layoutRef = useRef<HTMLDivElement>(null);
  const [layoutWidth, setLayoutWidth] = useState(window.innerWidth);
  useEffect(() => {
    const element = layoutRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setLayoutWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The measured content row already excludes the workspace sidebar.
  const sidePaneMaxWidth = Math.max(300, layoutWidth - 340);
  const sidePaneDisplayWidth = Math.min(ui.sidePaneWidth, sidePaneMaxWidth);
  const [workspaces, setWorkspaces] = useState<VintageWorkspace[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [homeLoadStatus, setHomeLoadStatus] = useState<"idle" | "loading" | "failed">(() =>
    window.desktop?.loadWorkspaceState || window.desktop?.getHomeWorkspace ? "loading" : "idle",
  );
  const [workspaceStateReady, setWorkspaceStateReady] = useState(false);
  const [workspaceActionError, setWorkspaceActionError] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [tabTitleDraft, setTabTitleDraft] = useState("");
  const [attentionByPane, setAttentionByPane] = useState<Record<string, TerminalAttentionState>>(
    {},
  );
  const [attentionHistory, setAttentionHistory] = useState<SidebarAttentionHistoryItem[]>([]);
  const [attentionToasts, setAttentionToasts] = useState<ToastAttentionItem[]>([]);
  const seenAttentionEventsRef = useRef(new Set<string>());
  const activeAttentionEventByPaneRef = useRef(new Map<string, string>());
  const pendingAttentionDismissalsRef = useRef(new Set<string>());
  const notificationNavigateRef = useRef<(target: AttentionNotificationTarget) => void>(() => {});
  const homeWorkspaceRequestRef = useRef<Promise<RegisteredWorkspace> | null>(null);
  const userSelectedWorkspaceRef = useRef(false);
  const active = workspaces.find((workspace) => workspace.id === activeId) ?? null;
  const draftTab = active?.tabs.find((tab) => tab.id === active.activeTabId);
  const draftPane = draftTab?.panes.find((pane) => pane.id === draftTab.activePaneId);
  const addToAcpDraft =
    draftPane?.kind === "acp"
      ? (text: string) =>
          window.dispatchEvent(
            new CustomEvent("vintage:acp-draft", {
              detail: { paneId: draftPane.id, text },
            }),
          )
      : undefined;
  const rex = useRexAttention(workspaces, ui.desktopNotifications);
  const [rexCloseRequest, setRexCloseRequest] = useState<RexCloseRequest>();
  const [rexTarget, setRexTarget] = useState<{ workspaceId: string; runId?: string }>();
  const rexWorkspace = workspaces.find(
    (workspace) =>
      workspace.id === rexTarget?.workspaceId &&
      workspace.kind === "project" &&
      workspace.available,
  );
  const openRex = (workspaceId: string, runId?: string) => {
    if (
      !workspaces.some(
        (workspace) =>
          workspace.id === workspaceId && workspace.kind === "project" && workspace.available,
      )
    )
      return;
    userSelectedWorkspaceRef.current = true;
    setActiveId(workspaceId);
    setRexTarget({ workspaceId, ...(runId ? { runId } : {}) });
  };
  const openRexTerminal = (workspaceId: string, runId: string, kind: RexLaunchKind) => {
    const workspace = workspaces.find(
      (item) => item.id === workspaceId && item.kind === "project" && item.available,
    );
    if (!workspace) return;
    const existing = workspace.tabs.find((tab) =>
      tab.panes.some((pane) => pane.kind === "rex" && pane.runId === runId),
    );
    const existingPane = existing?.panes.find(
      (pane) => pane.kind === "rex" && pane.runId === runId,
    );
    if (!existing && workspace.tabs.length >= WORKSPACE_LIMITS.spacesPerWorkspace) {
      setRexTarget(undefined);
      setWorkspaceActionError("Close a Space before opening this Rex terminal.");
      return;
    }
    const title = `Rex · ${rexLaunchLabels[kind]}`;
    const pane: RexPane = { id: id(), kind: "rex", title, runId };
    const next: Tab = {
      id: id(),
      title,
      panes: [pane],
      layout: { type: "pane", paneId: pane.id },
      activePaneId: pane.id,
    };
    setWorkspaces((items) =>
      items.map((item) => {
        if (item.id !== workspaceId) return item;
        if (existing && existingPane)
          return {
            ...item,
            activeTabId: existing.id,
            tabs: item.tabs.map((tab) =>
              tab.id === existing.id ? { ...tab, activePaneId: existingPane.id } : tab,
            ),
          };
        return { ...item, activeTabId: next.id, tabs: [...item.tabs, next] };
      }),
    );
    userSelectedWorkspaceRef.current = true;
    setActiveId(workspaceId);
    setRexTarget(undefined);
  };
  const attentionItems = [...collectAttentionItems(workspaces, attentionByPane), ...rex.items].sort(
    (left, right) =>
      right.attentionLevel - left.attentionLevel || right.lastActivityAt - left.lastActivityAt,
  );
  const { snapshot: monitorSnapshot } = useMonitorSnapshot(true, true);
  const { notices: monitorNotices, closeNotice: closeMonitorNotice } =
    useMonitorSessionNotifications(
      monitorSnapshot,
      attentionByPane,
      ui.desktopNotifications,
      ui.sessionWaitNotifications ?? true,
      rex.runs.flatMap((run) => run.reportingPids ?? []),
    );
  const monitorSessions = monitorSnapshot?.sessions ?? [];
  const sessionStatusByPane = monitorStatusByPane(monitorSessions);
  const agentsByPane = monitorAgentsByPane(monitorSessions);
  const rexRunsById = new Map(rex.runs.map((run) => [run.id, run]));
  const agentStatusByTabId: Record<string, AgentNavigationState> = {};
  const agentsByTabId: Record<string, MonitorAgent[]> = {};
  const agentStatesByTabId: Record<
    string,
    Partial<Record<MonitorAgent, AgentNavigationState>>
  > = {};
  for (const workspace of workspaces) {
    for (const tab of workspace.tabs) {
      const paneIds = tab.panes.map((pane) => pane.id);
      const agentStates = agentStatesForPanes(paneIds, monitorSessions);
      const agents = new Set(agentsForPanes(paneIds, agentsByPane));
      const paneStates = tab.panes.map((pane) => {
        if (pane.kind !== "rex") return sessionStatusByPane[pane.id] ?? attentionByPane[pane.id];
        const run = rexRunsById.get(pane.runId);
        if (!run || run.kind === "shell") return;
        const agent =
          run.kind === "agy" ? "antigravity" : run.kind === "opencode2" ? "opencode" : run.kind;
        let state = rexAgentStatus(run);
        if (run.status === "running" && !run.reportingPids?.length && run.processPids?.length) {
          const pids = new Set(run.processPids);
          const sessions = monitorSessions.filter(
            (session) =>
              session.agent === agent &&
              (pids.has(session.pid) || session.processPids?.some((pid) => pids.has(pid))),
          );
          const detected = monitorStatusByPane(
            sessions.map((session) => ({ ...session, paneId: pane.id })),
          )[pane.id];
          if (detected && detected.status !== "unknown") state = detected;
        }
        agents.add(agent);
        agentStates[agent] = strongestAgentStatus([agentStates[agent], state]) ?? state;
        return state;
      });
      const state = strongestAgentStatus(paneStates);
      if (state) agentStatusByTabId[tab.id] = state;
      agentStatesByTabId[tab.id] = agentStates;
      agentsByTabId[tab.id] = [...agents];
    }
  }

  useEffect(() => {
    let cancelled = false;

    const useLegacyHome = () => {
      const getHomeWorkspace = window.desktop?.getHomeWorkspace;
      if (!getHomeWorkspace) {
        setHomeLoadStatus("idle");
        return;
      }
      homeWorkspaceRequestRef.current ??= getHomeWorkspace();
      void homeWorkspaceRequestRef.current
        .then((home) => {
          if (cancelled) return;
          const firstSpace = createSpace("Space 1");
          const workspace: VintageWorkspace = {
            ...home,
            tabs: [firstSpace],
            activeTabId: firstSpace.id,
            available: true,
          };
          setWorkspaces((items) =>
            items.some((item) => item.id === home.id) ? items : [workspace, ...items],
          );
          setActiveId((currentId) =>
            userSelectedWorkspaceRef.current && currentId ? currentId : home.id,
          );
          setHomeLoadStatus("idle");
        })
        .catch(() => {
          if (cancelled) return;
          setHomeLoadStatus("failed");
        });
    };

    const loadWorkspaceState = window.desktop?.loadWorkspaceState;
    if (!loadWorkspaceState) {
      useLegacyHome();
      setWorkspaceStateReady(true);
      return () => {
        cancelled = true;
      };
    }

    void loadWorkspaceState()
      .then((saved: RestoredWorkspaceState) => {
        if (cancelled) return;
        const restored: VintageWorkspace[] = saved.workspaces.map((workspace) => {
          if (workspace.kind !== "home" || workspace.tabs.length > 0) return workspace;
          const firstSpace = createSpace("Space 1");
          return { ...workspace, tabs: [firstSpace], activeTabId: firstSpace.id };
        });
        const restoredIds = new Set(restored.map((workspace) => workspace.id));
        const homeId =
          restored.find((workspace) => workspace.kind === "home")?.id ?? "vintage:home";
        setWorkspaces((current) => [
          ...restored,
          ...current.filter((workspace) => !restoredIds.has(workspace.id)),
        ]);
        setActiveId((currentId) =>
          userSelectedWorkspaceRef.current && currentId
            ? currentId
            : (saved.activeWorkspaceId ?? homeId),
        );
        setHomeLoadStatus("idle");
        setWorkspaceStateReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setHomeLoadStatus("failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!workspaceStateReady) return;
    const saveWorkspaceState = window.desktop?.saveWorkspaceState;
    if (!saveWorkspaceState) return;
    const state = {
      version: 1 as const,
      workspaces: workspaces.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        path: workspace.path,
        kind: workspace.kind,
        tabs: workspace.tabs,
        activeTabId: workspace.activeTabId,
      })),
      activeWorkspaceId:
        activeId && workspaces.some((workspace) => workspace.id === activeId) ? activeId : null,
    };
    void saveWorkspaceState(state).catch((error: unknown) => {
      console.error("Unable to save workspace state.", error);
      setWorkspaceActionError(
        "Unable to save workspace changes. Your latest layout may not be restored after restarting.",
      );
    });
  }, [workspaceStateReady, workspaces, activeId]);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => applyTheme(ui.theme, ui.themePreferences, media.matches);
    apply();
    media.addEventListener("change", apply);
    document.documentElement.style.setProperty("--ui-font-size", `${ui.uiFontSize}px`);
    return () => media.removeEventListener("change", apply);
  }, [ui.theme, ui.themePreferences, ui.uiFontSize]);

  const update = (fn: (workspace: VintageWorkspace) => VintageWorkspace) => {
    if (active?.available)
      setWorkspaces((items) => items.map((item) => (item.id === active.id ? fn(item) : item)));
  };
  const resizeSplit = (tabId: string, splitId: string, ratio: number) =>
    update((workspace) => ({
      ...workspace,
      tabs: workspace.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, layout: resizePaneLayout(tab.layout, splitId, ratio) } : tab,
      ),
    }));
  const openWorkspace = async () => {
    const chosen = await window.desktop?.chooseWorkspace();
    if (!chosen) return;
    userSelectedWorkspaceRef.current = true;
    const existing = workspaces.find((item) => item.id === chosen.id);
    if (existing) return setActiveId(existing.id);
    const workspace: VintageWorkspace = {
      ...chosen,
      tabs: [createSpace("Space 1")],
      activeTabId: "",
      available: true,
    };
    workspace.activeTabId = workspace.tabs[0]!.id;
    setWorkspaces((items) => [...items, workspace]);
    setActiveId(workspace.id);
  };
  const addSpace = () =>
    update((workspace) => {
      if (!workspace.available) return workspace;
      if (workspace.tabs.length >= WORKSPACE_LIMITS.spacesPerWorkspace) {
        setWorkspaceActionError(
          `A workspace can contain up to ${WORKSPACE_LIMITS.spacesPerWorkspace} Spaces. Close a Space before adding another.`,
        );
        return workspace;
      }
      const title = nextNumberedTitle(
        "Space",
        workspace.tabs.map((tab) => tab.title),
      );
      const next = createSpace(title);
      return { ...workspace, tabs: [...workspace.tabs, next], activeTabId: next.id };
    });
  const addAcp = () =>
    update((workspace) => {
      if (!workspace.available) return workspace;
      const tab = workspace.tabs.find((item) => item.id === workspace.activeTabId);
      if (!tab) {
        if (workspace.tabs.length >= WORKSPACE_LIMITS.spacesPerWorkspace) {
          setWorkspaceActionError(
            `A workspace can contain up to ${WORKSPACE_LIMITS.spacesPerWorkspace} Spaces. Close a Space before adding another.`,
          );
          return workspace;
        }
        const pane: AcpPane = { id: id(), title: "ACP 1", kind: "acp" };
        const next: Tab = {
          id: id(),
          title: nextNumberedTitle(
            "Space",
            workspace.tabs.map((item) => item.title),
          ),
          panes: [pane],
          layout: { type: "pane", paneId: pane.id },
          activePaneId: pane.id,
        };
        return { ...workspace, tabs: [...workspace.tabs, next], activeTabId: next.id };
      }
      if (tab.panes.length >= MAX_PANES || layoutDepth(tab.layout) >= MAX_LAYOUT_DEPTH) {
        setWorkspaceActionError(
          "This Space has reached its pane or layout depth limit. Close a pane or open ACP in another Space.",
        );
        return workspace;
      }
      const pane: AcpPane = {
        id: id(),
        title: nextNumberedTitle(
          "ACP",
          tab.panes.map((item) => item.title),
        ),
        kind: "acp",
      };
      const layout: PaneLayout = splitPaneLayout(
        tab.layout,
        tab.activePaneId,
        pane.id,
        "horizontal",
      ) ?? {
        type: "split",
        splitId: id(),
        axis: "horizontal",
        ratio: 0.5,
        first: tab.layout,
        second: { type: "pane", paneId: pane.id },
      };
      return {
        ...workspace,
        tabs: workspace.tabs.map((item) =>
          item.id === tab.id
            ? { ...item, panes: [...item.panes, pane], layout, activePaneId: pane.id }
            : item,
        ),
      };
    });
  const removeWorkspace = (workspaceId: string) => {
    const workspace = workspaces.find((item) => item.id === workspaceId);
    if (!workspace || workspace.kind !== "project") return;
    userSelectedWorkspaceRef.current = true;
    const nextWorkspaces = workspaces.filter((item) => item.id !== workspaceId);
    setWorkspaces(nextWorkspaces);
    setActiveId((currentId) =>
      currentId === workspaceId
        ? (nextWorkspaces.find((item) => item.kind === "home")?.id ?? nextWorkspaces[0]?.id ?? null)
        : currentId,
    );
  };
  const locateWorkspace = async (workspaceId: string) => {
    const locate = window.desktop?.locateWorkspace;
    if (!locate) return;
    setWorkspaceActionError(null);
    try {
      const located = await locate(workspaceId);
      if (!located) return;
      setWorkspaces((items) =>
        items.map((workspace) =>
          workspace.id === workspaceId ? { ...workspace, ...located, available: true } : workspace,
        ),
      );
      userSelectedWorkspaceRef.current = true;
      setActiveId(workspaceId);
    } catch (error) {
      setWorkspaceActionError(error instanceof Error ? error.message : "Unable to locate folder");
    }
  };
  const requestCloseRex = (workspaceId: string, panes: Pane[], closeView: () => void) => {
    const runIds = new Set<string>();
    for (const pane of panes) {
      if (pane.kind !== "rex") continue;
      const run = rex.runs.find(
        (item) => item.workspaceId === workspaceId && item.id === pane.runId,
      );
      if (run?.status !== "stopped" && run?.status !== "missing") runIds.add(pane.runId);
    }
    if (runIds.size === 0) closeView();
    else setRexCloseRequest({ workspaceId, runIds: [...runIds], closeView });
  };
  const closeTab = (tabId: string) => {
    const tab = active?.tabs.find((item) => item.id === tabId);
    if (!active || !tab) return;
    requestCloseRex(active.id, tab.panes, () =>
      update((workspace) => {
        const tabs = workspace.tabs.filter((item) => item.id !== tabId);
        return {
          ...workspace,
          tabs,
          activeTabId:
            workspace.activeTabId === tabId ? (tabs.at(-1)?.id ?? "") : workspace.activeTabId,
        };
      }),
    );
  };
  const split = (direction: "right" | "down") =>
    update((workspace) => {
      const tab = workspace.tabs.find((item) => item.id === workspace.activeTabId);
      if (!tab || tab.panes.length >= MAX_PANES) return workspace;
      const pane: TerminalPane = {
        id: id(),
        title: nextNumberedTitle(
          "Terminal",
          tab.panes.map((item) => item.title),
        ),
        kind: "terminal",
      };
      const layout = splitPaneLayout(
        tab.layout,
        tab.activePaneId,
        pane.id,
        direction === "right" ? "horizontal" : "vertical",
      );
      if (!layout) return workspace;
      return {
        ...workspace,
        tabs: workspace.tabs.map((item) =>
          item.id === tab.id
            ? { ...item, panes: [...item.panes, pane], layout, activePaneId: pane.id }
            : item,
        ),
      };
    });
  const activatePane = (workspaceId: string, tabId: string, paneId: string) =>
    setWorkspaces((items) =>
      items.map((workspace) =>
        workspace.id !== workspaceId
          ? workspace
          : {
              ...workspace,
              tabs: workspace.tabs.map((tab) =>
                tab.id === tabId ? { ...tab, activePaneId: paneId } : tab,
              ),
            },
      ),
    );
  const renamePane = (workspaceId: string, tabId: string, paneId: string, title: string) =>
    setWorkspaces((items) =>
      items.map((workspace) =>
        workspace.id !== workspaceId
          ? workspace
          : {
              ...workspace,
              tabs: workspace.tabs.map((tab) => {
                if (tab.id !== tabId) return tab;
                const pane = tab.panes.find((item) => item.id === paneId);
                if (!pane) return tab;
                return {
                  ...tab,
                  title: tab.title === pane.title ? title : tab.title,
                  panes: tab.panes.map((item) => (item.id === paneId ? { ...item, title } : item)),
                };
              }),
            },
      ),
    );
  const removePane = (workspaceId: string, tabId: string, paneId: string) =>
    setWorkspaces((items) =>
      items.map((workspace) => {
        if (workspace.id !== workspaceId) return workspace;
        const tabIndex = workspace.tabs.findIndex((tab) => tab.id === tabId);
        if (tabIndex < 0) return workspace;
        const tab = workspace.tabs[tabIndex]!;
        const layout = removePaneFromLayout(tab.layout, paneId);
        if (!layout) {
          const tabs = workspace.tabs.filter((item) => item.id !== tabId);
          return {
            ...workspace,
            tabs,
            activeTabId:
              workspace.activeTabId === tabId ? (tabs.at(-1)?.id ?? "") : workspace.activeTabId,
          };
        }
        const remaining = new Set(paneIds(layout));
        const activePaneId = remaining.has(tab.activePaneId)
          ? tab.activePaneId
          : paneIds(layout)[0]!;
        return {
          ...workspace,
          tabs: workspace.tabs.map((item) =>
            item.id === tabId
              ? {
                  ...item,
                  panes: item.panes.filter((pane) => remaining.has(pane.id)),
                  layout,
                  activePaneId,
                }
              : item,
          ),
        };
      }),
    );
  const closePane = (workspaceId: string, tabId: string, paneId: string) => {
    const pane = workspaces
      .find((workspace) => workspace.id === workspaceId)
      ?.tabs.find((tab) => tab.id === tabId)
      ?.panes.find((item) => item.id === paneId);
    if (!pane) return;
    requestCloseRex(workspaceId, [pane], () => removePane(workspaceId, tabId, paneId));
  };
  const openFile = (path: string, targetLine?: number) =>
    update((workspace) => {
      const tab = workspace.tabs.find((item) => item.id === workspace.activeTabId);
      if (!tab) return workspace;
      const existing = tab.panes.find((pane) => pane.kind === "file" && pane.path === path);
      if (existing) {
        return {
          ...workspace,
          tabs: workspace.tabs.map((item) =>
            item.id === tab.id
              ? {
                  ...item,
                  activePaneId: existing.id,
                  panes: item.panes.map((pane) =>
                    pane.id === existing.id && pane.kind === "file"
                      ? updateFilePaneTargetLine(pane, targetLine)
                      : pane,
                  ),
                }
              : item,
          ),
        };
      }
      if (tab.panes.length >= MAX_PANES || layoutDepth(tab.layout) >= MAX_LAYOUT_DEPTH) {
        setWorkspaceActionError(
          "This Space has reached its pane or layout depth limit. Close a pane or open the file in another Space.",
        );
        return workspace;
      }
      const pane: FilePane = {
        id: id(),
        title: path.split("/").at(-1) ?? path,
        kind: "file",
        path,
        ...(targetLine === undefined ? {} : { targetLine }),
      };
      const layout: PaneLayout = {
        type: "split",
        splitId: id(),
        axis: "horizontal",
        ratio: 0.5,
        first: tab.layout,
        second: { type: "pane", paneId: pane.id },
      };
      return {
        ...workspace,
        tabs: workspace.tabs.map((item) =>
          item.id === tab.id
            ? { ...item, panes: [...item.panes, pane], layout, activePaneId: pane.id }
            : item,
        ),
      };
    });
  const moveTab = (delta: number) =>
    update((workspace) => {
      const index = workspace.tabs.findIndex((tab) => tab.id === workspace.activeTabId);
      if (index < 0 || workspace.tabs.length < 2) return workspace;
      const next = (index + delta + workspace.tabs.length) % workspace.tabs.length;
      return { ...workspace, activeTabId: workspace.tabs[next]!.id };
    });
  const movePane = (delta: number) =>
    update((workspace) => ({
      ...workspace,
      tabs: workspace.tabs.map((tab) => {
        if (tab.id !== workspace.activeTabId || tab.panes.length < 2) return tab;
        const panes = paneIds(tab.layout);
        const index = panes.indexOf(tab.activePaneId);
        const next = (index + delta + panes.length) % panes.length;
        return { ...tab, activePaneId: panes[next]! };
      }),
    }));
  const moveWorkspace = (delta: number) => {
    if (!active || workspaces.length < 2) return;
    const index = workspaces.findIndex((workspace) => workspace.id === active.id);
    setActiveId(workspaces[(index + delta + workspaces.length) % workspaces.length]!.id);
  };
  const runShortcut = (action: ShortcutAction) => {
    switch (action) {
      case "previous-tab":
        return moveTab(-1);
      case "next-tab":
        return moveTab(1);
      case "previous-pane":
        return movePane(-1);
      case "next-pane":
        return movePane(1);
      case "previous-workspace":
        return moveWorkspace(-1);
      case "next-workspace":
        return moveWorkspace(1);
      case "open-command-palette":
        return setCommandPaletteOpen(true);
      case "new-terminal":
        return addSpace();
      case "split-right":
        return split("right");
      case "split-down":
        return split("down");
      case "toggle-sidebar":
        return ui.toggleSidebar();
      case "toggle-side-pane":
        return ui.toggleSidePane();
      case "open-notes":
        return ui.showSidePaneTab("notes");
      case "open-board":
        return ui.showSidePaneTab("board");
      case "toggle-notes":
        return ui.toggleNotesPanel();
      case "toggle-files":
        return ui.togglePanel("files");
      case "toggle-review":
        return ui.togglePanel("review");
      case "toggle-sessions":
        return ui.togglePanel("sessions");
      case "toggle-monitor":
        return ui.togglePanel("monitor");
      case "toggle-browser":
        return ui.togglePanel("browser");
      case "toggle-board":
        return ui.toggleBoardPanel();
      case "open-files":
        return ui.showSidePaneTab("files");
      case "open-review":
        return ui.showSidePaneTab("review");
      case "open-monitor":
        return ui.showSidePaneTab("monitor");
      case "open-browser":
        return ui.openBrowserPane();
      case "close-pane": {
        const tab = active?.tabs.find((item) => item.id === active.activeTabId);
        if (active && tab && tab.panes.length) closePane(active.id, tab.id, tab.activePaneId);
      }
    }
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        ui.settingsOpen ||
        commandPaletteOpen ||
        rexCloseRequest ||
        rexTarget ||
        event.defaultPrevented ||
        event.metaKey
      )
        return;
      const element = event.target instanceof Element ? event.target : null;
      const terminalPane = element?.closest<HTMLElement>('[data-pane-kind="terminal"]');
      if (
        terminalPane &&
        event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "w"
      ) {
        const tab = active?.tabs.find((item) => item.id === active.activeTabId);
        const paneId = terminalPane.dataset.paneId;
        if (
          active &&
          tab &&
          tab.panes.some((pane) => pane.id === paneId && pane.kind === "terminal")
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) closePane(active.id, tab.id, paneId!);
          return;
        }
      }
      const browserCommand = browserShortcut({
        key: event.key,
        control: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        shift: event.shiftKey,
      });
      if (
        browserCommand &&
        (element?.closest("[data-browser-shortcuts]") ||
          (browserCommand === "restore" && element?.closest("[data-side-pane]")))
      )
        return;
      const key = eventKey(event);
      const binding = ui.shortcuts.find(
        (item) =>
          item.key === key &&
          item.ctrl === event.ctrlKey &&
          item.alt === event.altKey &&
          item.shift === event.shiftKey,
      );
      if (!binding) return;
      // Handled inside TerminalPanel so search opens only in the focused terminal.
      if (binding.action === "find-in-terminal") return;
      if (
        binding.action !== "open-command-palette" &&
        element?.closest("input, select, textarea, [contenteditable=true]") &&
        !element.closest(".xterm")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      runShortcut(binding.action);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    commandPaletteOpen,
    ui.settingsOpen,
    ui.shortcuts,
    active,
    workspaces,
    rexCloseRequest,
    rexTarget,
    rex.runs,
  ]);

  const finishAttentionHistory = (id: string, outcome: SidebarAttentionHistoryItem["outcome"]) => {
    setAttentionHistory((items) =>
      items.map((item) =>
        item.id === id && item.outcome === "active"
          ? { ...item, outcome, completedAt: Date.now() }
          : item,
      ),
    );
    setAttentionToasts((items) => items.filter((item) => item.id !== id));
  };

  const updateAttention = (paneId: string, state: TerminalAttentionState | null) => {
    setAttentionByPane((current) => {
      // Attention-level 0 states (Thinking/Waiting/Completed in Agent Monitor) are kept:
      // the agent status dots need them even though they are not attention-worthy.
      if (state) return { ...current, [paneId]: state };
      if (!(paneId in current)) return current;
      const next = { ...current };
      delete next[paneId];
      return next;
    });

    const activeEventId = activeAttentionEventByPaneRef.current.get(paneId);
    if (!state || state.attentionLevel === 0) {
      if (!activeEventId) return;
      activeAttentionEventByPaneRef.current.delete(paneId);
      const dismissed = pendingAttentionDismissalsRef.current.delete(paneId);
      finishAttentionHistory(
        activeEventId,
        dismissed ? "dismissed" : state ? "resolved" : "closed",
      );
      return;
    }

    const nextEventId = attentionEventId(state);
    if (activeEventId && activeEventId !== nextEventId) {
      finishAttentionHistory(activeEventId, "resolved");
    }
    activeAttentionEventByPaneRef.current.set(paneId, nextEventId);
    if (seenAttentionEventsRef.current.has(nextEventId)) return;
    const item = sidebarItemForState(workspaces, paneId, state);
    if (!item) return;

    seenAttentionEventsRef.current.add(nextEventId);
    while (seenAttentionEventsRef.current.size > 500) {
      const oldest = seenAttentionEventsRef.current.values().next().value;
      if (oldest === undefined) break;
      seenAttentionEventsRef.current.delete(oldest);
    }
    setAttentionHistory((items) =>
      [{ ...item, id: nextEventId, outcome: "active" as const }, ...items].slice(0, 100),
    );
    if (state.attentionLevel >= 3 && (state.status !== "waiting_input" || claimWaitToast(paneId))) {
      setAttentionToasts((items) => {
        const next = [
          { id: nextEventId, item },
          ...items.filter((toast) => toast.id !== nextEventId),
        ];
        return next.length <= 4 ? next : next.slice(0, 4);
      });
    }
  };

  const commitTabTitle = (tabId: string) => {
    const title = tabTitleDraft.trim();
    setEditingTabId(null);
    if (!title) return;
    update((workspace) => ({
      ...workspace,
      tabs: workspace.tabs.map((tab) => (tab.id === tabId ? { ...tab, title } : tab)),
    }));
  };

  const topContent = (
    <SpaceTabStrip activeTabId={active?.activeTabId} workspaceId={active?.id} onNewSpace={addSpace}>
      {active?.tabs.map((tab) => (
        <div
          className="workspace-tab window-no-drag flex shrink-0 items-center gap-1.5 px-3 text-ui-sm"
          data-active={tab.id === active.activeTabId}
          key={tab.id}
        >
          <AgentStatusIcon state={agentStatusByTabId[tab.id] ?? null} showTerminal />
          <TabAttentionBadge state={strongestAttention(tab, attentionByPane)} />
          {editingTabId === tab.id ? (
            <input
              autoFocus
              aria-label="Rename tab"
              className="h-6 w-32 rounded border border-input-border bg-input px-1 text-ui-sm text-foreground outline-none focus:border-input-border-focused"
              value={tabTitleDraft}
              onBlur={() => commitTabTitle(tab.id)}
              onChange={(event) => setTabTitleDraft(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setEditingTabId(null);
              }}
            />
          ) : (
            <button
              className="h-full min-w-20 max-w-40 truncate text-left"
              title="Double-click to rename tab"
              onClick={() => update((workspace) => ({ ...workspace, activeTabId: tab.id }))}
              onDoubleClick={() => {
                setTabTitleDraft(tab.title);
                setEditingTabId(tab.id);
              }}
            >
              {tab.title}
            </button>
          )}
          <button
            aria-label={`Close ${tab.title} tab`}
            className="workspace-tab-close rounded-full p-0.5 hover:bg-hover"
            onClick={() => closeTab(tab.id)}
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </SpaceTabStrip>
  );

  const selectLocation = (workspaceId: string, tabId: string, paneId: string) => {
    const workspace = workspaces.find((item) => item.id === workspaceId);
    if (
      !workspace?.tabs.some(
        (tab) => tab.id === tabId && tab.panes.some((pane) => pane.id === paneId),
      )
    )
      return;
    setActiveId(workspaceId);
    userSelectedWorkspaceRef.current = true;
    setWorkspaces((items) =>
      items.map((workspace) =>
        workspace.id !== workspaceId
          ? workspace
          : {
              ...workspace,
              activeTabId: tabId,
              tabs: workspace.tabs.map((tab) =>
                tab.id === tabId ? { ...tab, activePaneId: paneId } : tab,
              ),
            },
      ),
    );
  };

  const newSpaceShortcut = shortcutText(ui.shortcuts, "new-terminal");
  const previousSpaceShortcut = shortcutText(ui.shortcuts, "previous-tab");
  const nextSpaceShortcut = shortcutText(ui.shortcuts, "next-tab");
  const previousPaneShortcut = shortcutText(ui.shortcuts, "previous-pane");
  const nextPaneShortcut = shortcutText(ui.shortcuts, "next-pane");
  const previousWorkspaceShortcut = shortcutText(ui.shortcuts, "previous-workspace");
  const nextWorkspaceShortcut = shortcutText(ui.shortcuts, "next-workspace");
  const splitRightShortcut = shortcutText(ui.shortcuts, "split-right");
  const splitDownShortcut = shortcutText(ui.shortcuts, "split-down");
  const toggleSidebarShortcut = shortcutText(ui.shortcuts, "toggle-sidebar");
  const toggleSidePaneShortcut = shortcutText(ui.shortcuts, "toggle-side-pane");
  const openNotesShortcut = shortcutText(ui.shortcuts, "open-notes");
  const openBoardShortcut = shortcutText(ui.shortcuts, "open-board");
  const toggleNotesShortcut = shortcutText(ui.shortcuts, "toggle-notes");
  const toggleBoardShortcut = shortcutText(ui.shortcuts, "toggle-board");
  const toggleFilesShortcut = shortcutText(ui.shortcuts, "toggle-files");
  const toggleReviewShortcut = shortcutText(ui.shortcuts, "toggle-review");
  const toggleSessionsShortcut = shortcutText(ui.shortcuts, "toggle-sessions");
  const toggleMonitorShortcut = shortcutText(ui.shortcuts, "toggle-monitor");
  const toggleBrowserShortcut = shortcutText(ui.shortcuts, "toggle-browser");
  const openFilesShortcut = shortcutText(ui.shortcuts, "open-files");
  const openReviewShortcut = shortcutText(ui.shortcuts, "open-review");
  const openMonitorShortcut = shortcutText(ui.shortcuts, "open-monitor");
  const openBrowserShortcut = shortcutText(ui.shortcuts, "open-browser");
  const findTerminalShortcut = shortcutText(ui.shortcuts, "find-in-terminal");
  const closePaneShortcut = shortcutText(ui.shortcuts, "close-pane");
  const paletteItems: CommandPaletteItem[] = commandPaletteOpen
    ? [
        {
          id: "action:new-space",
          kind: "action",
          section: "suggested",
          title: "New Space",
          ...(active ? { description: active.name } : {}),
          keywords: ["new", "space", "terminal", "tab"],
          icon: "new",
          ...(newSpaceShortcut ? { shortcut: newSpaceShortcut } : {}),
          disabled: !active?.available,
          onSelect: addSpace,
        },
        {
          id: "action:new-acp",
          kind: "action",
          section: "suggested",
          title: "New ACP",
          ...(active ? { description: `${active.name} · Split ACP agent next to terminal` } : {}),
          keywords: ["new", "acp", "agent", "protocol", "chat", "claude", "codex", "gemini"],
          icon: "new",
          disabled: !active?.available,
          onSelect: addAcp,
        },
        {
          id: "action:open-workspace",
          kind: "action",
          section: "suggested",
          title: "Open workspace",
          keywords: ["open", "folder", "project", "workspace"],
          icon: "workspace",
          onSelect: openWorkspace,
        },
        {
          id: "action:settings",
          kind: "action",
          section: "suggested",
          title: "Settings",
          keywords: ["preferences", "configure"],
          icon: "settings",
          onSelect: () => ui.setSettingsOpen(true),
        },
        {
          id: "action:previous-space",
          kind: "action",
          section: "actions",
          title: "Previous Space",
          keywords: ["previous", "space", "tab"],
          icon: "space",
          ...(previousSpaceShortcut ? { shortcut: previousSpaceShortcut } : {}),
          disabled: !active || active.tabs.length < 2,
          onSelect: () => moveTab(-1),
        },
        {
          id: "action:next-space",
          kind: "action",
          section: "actions",
          title: "Next Space",
          keywords: ["next", "space", "tab"],
          icon: "space",
          ...(nextSpaceShortcut ? { shortcut: nextSpaceShortcut } : {}),
          disabled: !active || active.tabs.length < 2,
          onSelect: () => moveTab(1),
        },
        {
          id: "action:previous-pane",
          kind: "action",
          section: "actions",
          title: "Previous Pane",
          keywords: ["previous", "terminal", "file", "pane"],
          icon: "terminal",
          ...(previousPaneShortcut ? { shortcut: previousPaneShortcut } : {}),
          disabled:
            !active?.tabs.find((tab) => tab.id === active.activeTabId) ||
            (active.tabs.find((tab) => tab.id === active.activeTabId)?.panes.length ?? 0) < 2,
          onSelect: () => movePane(-1),
        },
        {
          id: "action:next-pane",
          kind: "action",
          section: "actions",
          title: "Next Pane",
          keywords: ["next", "terminal", "file", "pane"],
          icon: "terminal",
          ...(nextPaneShortcut ? { shortcut: nextPaneShortcut } : {}),
          disabled:
            !active?.tabs.find((tab) => tab.id === active.activeTabId) ||
            (active.tabs.find((tab) => tab.id === active.activeTabId)?.panes.length ?? 0) < 2,
          onSelect: () => movePane(1),
        },
        {
          id: "action:previous-workspace",
          kind: "action",
          section: "actions",
          title: "Previous workspace",
          keywords: ["previous", "project", "folder"],
          icon: "workspace",
          ...(previousWorkspaceShortcut ? { shortcut: previousWorkspaceShortcut } : {}),
          disabled: workspaces.length < 2,
          onSelect: () => moveWorkspace(-1),
        },
        {
          id: "action:next-workspace",
          kind: "action",
          section: "actions",
          title: "Next workspace",
          keywords: ["next", "project", "folder"],
          icon: "workspace",
          ...(nextWorkspaceShortcut ? { shortcut: nextWorkspaceShortcut } : {}),
          disabled: workspaces.length < 2,
          onSelect: () => moveWorkspace(1),
        },
        {
          id: "action:split-right",
          kind: "action",
          section: "actions",
          title: "Split right",
          keywords: ["split", "terminal", "pane", "horizontal"],
          icon: "split-right",
          ...(splitRightShortcut ? { shortcut: splitRightShortcut } : {}),
          disabled: !active?.available,
          onSelect: () => split("right"),
        },
        {
          id: "action:split-down",
          kind: "action",
          section: "actions",
          title: "Split down",
          keywords: ["split", "terminal", "pane", "vertical"],
          icon: "split-down",
          ...(splitDownShortcut ? { shortcut: splitDownShortcut } : {}),
          disabled: !active?.available,
          onSelect: () => split("down"),
        },
        {
          id: "action:toggle-sidebar",
          kind: "action",
          section: "actions",
          title: "Toggle sidebar",
          keywords: ["show", "hide", "workspace list"],
          icon: "sidebar",
          ...(toggleSidebarShortcut ? { shortcut: toggleSidebarShortcut } : {}),
          onSelect: () => ui.toggleSidebar(),
        },
        {
          id: "action:toggle-side-pane",
          kind: "action",
          section: "actions",
          title: "Toggle side pane",
          keywords: ["show", "hide", "side", "panel", "files", "review", "browser", "usage"],
          icon: "browser",
          ...(toggleSidePaneShortcut ? { shortcut: toggleSidePaneShortcut } : {}),
          onSelect: () => ui.toggleSidePane(),
        },
        {
          id: "action:open-files",
          kind: "action",
          section: "actions",
          title: "Open Files pane",
          disabled: !ui.filesPanelEnabled,
          keywords: ["show", "files", "explorer", "preview", "side", "panel"],
          icon: "file",
          ...(openFilesShortcut ? { shortcut: openFilesShortcut } : {}),
          onSelect: () => ui.showSidePaneTab("files"),
        },
        {
          id: "action:open-notes",
          kind: "action",
          section: "actions",
          title: "Open Notes pane",
          disabled: !ui.notesPanelEnabled,
          ...(openNotesShortcut ? { shortcut: openNotesShortcut } : {}),
          keywords: ["memo", "scratchpad", "markdown", "notes"],
          icon: "file",
          onSelect: () => ui.showSidePaneTab("notes"),
        },
        {
          id: "action:open-board",
          kind: "action",
          section: "actions",
          title: "Open Board pane",
          disabled: !ui.boardPanelEnabled,
          keywords: ["kanban", "tasks", "board"],
          icon: "file",
          ...(openBoardShortcut ? { shortcut: openBoardShortcut } : {}),
          onSelect: () => ui.showSidePaneTab("board"),
        },
        {
          id: "action:toggle-files",
          kind: "action",
          section: "actions",
          title: "Toggle Files tab",
          keywords: ["files", "enable", "disable", "show", "hide"],
          icon: "file",
          ...(toggleFilesShortcut ? { shortcut: toggleFilesShortcut } : {}),
          onSelect: () => ui.togglePanel("files"),
        },
        {
          id: "action:toggle-review",
          kind: "action",
          section: "actions",
          title: "Toggle Review tab",
          keywords: ["review", "enable", "disable", "show", "hide"],
          icon: "review",
          ...(toggleReviewShortcut ? { shortcut: toggleReviewShortcut } : {}),
          onSelect: () => ui.togglePanel("review"),
        },
        {
          id: "action:toggle-browser",
          kind: "action",
          section: "actions",
          title: "Toggle Browser tab",
          keywords: ["browser", "enable", "disable", "show", "hide"],
          icon: "browser",
          ...(toggleBrowserShortcut ? { shortcut: toggleBrowserShortcut } : {}),
          onSelect: () => ui.togglePanel("browser"),
        },
        {
          id: "action:toggle-notes",
          kind: "action",
          section: "actions",
          title: "Toggle Notes tab",
          keywords: ["notes", "enable", "disable", "show", "hide"],
          icon: "file",
          ...(toggleNotesShortcut ? { shortcut: toggleNotesShortcut } : {}),
          onSelect: () => ui.toggleNotesPanel(),
        },
        {
          id: "action:toggle-board",
          kind: "action",
          section: "actions",
          title: "Toggle Board tab",
          keywords: ["board", "kanban", "enable", "disable", "show", "hide"],
          icon: "file",
          ...(toggleBoardShortcut ? { shortcut: toggleBoardShortcut } : {}),
          onSelect: () => ui.toggleBoardPanel(),
        },
        {
          id: "action:open-review",
          kind: "action",
          section: "actions",
          title: "Open Review pane",
          disabled: !ui.reviewPanelEnabled,
          keywords: ["show", "git", "diff", "changes", "review", "side", "panel"],
          icon: "review",
          ...(openReviewShortcut ? { shortcut: openReviewShortcut } : {}),
          onSelect: () => ui.showSidePaneTab("review"),
        },
        {
          id: "action:toggle-sessions",
          kind: "action",
          section: "actions",
          title: "Toggle Sessions tab",
          keywords: ["history", "sessions", "enable", "disable", "show", "hide"],
          icon: "terminal",
          ...(toggleSessionsShortcut ? { shortcut: toggleSessionsShortcut } : {}),
          onSelect: () => ui.togglePanel("sessions"),
        },
        {
          id: "action:open-sessions",
          kind: "action",
          section: "actions",
          title: "Open Sessions",
          keywords: ["history", "resume", "conversation", "agents", "sessions"],
          icon: "terminal",
          disabled: !ui.sessionsPanelEnabled,
          onSelect: () => ui.showSidePaneTab("sessions"),
        },
        {
          id: "action:open-monitor",
          kind: "action",
          section: "actions",
          title: "Open Monitor",
          keywords: ["agents", "activity", "execution", "monitor", "usage", "quota"],
          icon: "terminal",
          ...(openMonitorShortcut ? { shortcut: openMonitorShortcut } : {}),
          disabled: !ui.monitorPanelEnabled,
          onSelect: () => ui.showSidePaneTab("monitor"),
        },
        {
          id: "action:open-browser",
          kind: "action",
          section: "actions",
          title: "Open Browser pane",
          disabled: !ui.browserPanelEnabled,
          keywords: ["show", "browser", "web", "preview", "side", "panel"],
          icon: "browser",
          ...(openBrowserShortcut ? { shortcut: openBrowserShortcut } : {}),
          onSelect: () => ui.openBrowserPane(),
        },
        {
          id: "action:find-in-terminal",
          kind: "action",
          section: "actions",
          title: "Find in terminal",
          keywords: ["search", "find", "scrollback", "terminal"],
          icon: "find",
          ...(findTerminalShortcut ? { shortcut: findTerminalShortcut } : {}),
          disabled: !active?.available,
          onSelect: () => {
            window.dispatchEvent(new Event(findInTerminalEvent));
          },
        },
        {
          id: "action:toggle-monitor",
          kind: "action",
          section: "actions",
          title: "Toggle Monitor",
          keywords: ["show", "hide", "usage", "quota", "limits", "codexbar"],
          icon: "usage",
          ...(toggleMonitorShortcut ? { shortcut: toggleMonitorShortcut } : {}),
          onSelect: () => ui.togglePanel("monitor"),
        },
        {
          id: "action:close-pane",
          kind: "action",
          section: "actions",
          title: "Close active pane",
          keywords: ["close", "terminal", "file", "pane"],
          icon: "file",
          ...(closePaneShortcut ? { shortcut: closePaneShortcut } : {}),
          disabled: !active?.tabs.find((tab) => tab.id === active.activeTabId)?.panes.length,
          onSelect: () => {
            const tab = active?.tabs.find((item) => item.id === active.activeTabId);
            if (active && tab) closePane(active.id, tab.id, tab.activePaneId);
          },
        },
        ...workspaces.flatMap((workspace) => {
          const workspaceItem: CommandPaletteItem = {
            id: `workspace:${workspace.id}`,
            kind: "workspace",
            section: "workspaces",
            title: workspace.name,
            description: workspace.available ? workspace.path : "Folder unavailable",
            keywords: [workspace.path, workspace.kind],
            icon: "workspace",
            onSelect: () => {
              userSelectedWorkspaceRef.current = true;
              setActiveId(workspace.id);
            },
          };
          const spaceItems = workspace.tabs.map(
            (tab): CommandPaletteItem => ({
              id: `space:${workspace.id}:${tab.id}`,
              kind: "space",
              section: "spaces",
              title: tab.title,
              description: workspace.name,
              keywords: [workspace.name, workspace.path],
              icon: "space",
              onSelect: () => {
                userSelectedWorkspaceRef.current = true;
                setActiveId(workspace.id);
                setWorkspaces((items) =>
                  items.map((item) =>
                    item.id === workspace.id ? { ...item, activeTabId: tab.id } : item,
                  ),
                );
              },
            }),
          );
          const paneItems = workspace.tabs.flatMap((tab) =>
            tab.panes
              .filter(
                (pane) => pane.kind === "terminal" || pane.kind === "acp" || pane.kind === "rex",
              )
              .map(
                (pane): CommandPaletteItem => ({
                  id: `terminal:${workspace.id}:${tab.id}:${pane.id}`,
                  kind: "terminal",
                  section: "terminals",
                  title: pane.title,
                  description: `${workspace.name} · ${tab.title}`,
                  keywords: [workspace.name, workspace.path, tab.title, pane.title, pane.kind],
                  icon: "terminal",
                  onSelect: () => selectLocation(workspace.id, tab.id, pane.id),
                }),
              ),
          );
          return [workspaceItem, ...spaceItems, ...paneItems];
        }),
      ]
    : [];

  const navigateToRex = (workspaceId: string, runId: string) => {
    const run = rex.runs.find((run) => run.id === runId && run.workspaceId === workspaceId);
    if (run) openRexTerminal(workspaceId, runId, run.kind);
    else openRex(workspaceId, runId);
  };

  const selectAttention = (item: SidebarAttentionItem) => {
    if (item.rexRunId) navigateToRex(item.workspaceId, item.rexRunId);
    else selectLocation(item.workspaceId, item.tabId, item.paneId);
  };

  const navigateToPane = (paneId: string) => {
    for (const workspace of workspaces) {
      for (const tab of workspace.tabs) {
        if (tab.panes.some((pane) => pane.id === paneId)) {
          selectLocation(workspace.id, tab.id, paneId);
          return;
        }
      }
    }
  };
  notificationNavigateRef.current = (target) => {
    if (typeof target === "string") navigateToPane(target);
    else if ("rexRunId" in target) navigateToRex(target.workspaceId, target.rexRunId);
    else ui.openMonitorSession(target.monitorSessionId);
  };

  useEffect(() => {
    const subscribe = window.desktop?.onAttentionNotificationClick;
    if (!subscribe) return;
    return subscribe((paneId) => notificationNavigateRef.current(paneId));
  }, []);

  const dismissAttention = (item: SidebarAttentionItem) => {
    if (item.rexRunId) {
      rex.dismiss(item.rexRunId);
      return;
    }
    const dismiss = window.desktop?.dismissTerminalAttention;
    if (!dismiss) return;
    pendingAttentionDismissalsRef.current.add(item.paneId);
    void dismiss(item.sessionId).catch(() => {
      pendingAttentionDismissalsRef.current.delete(item.paneId);
    });
  };

  const closeAttentionToast = (id: string) =>
    setAttentionToasts((items) => items.filter((item) => item.id !== id));

  const sidebarContent = ui.sidebarOpen ? (
    <Sidebar
      workspaces={workspaces}
      attentionItems={attentionItems}
      attentionHistory={attentionHistory.filter((item) => item.outcome !== "active")}
      agentStatusByTabId={agentStatusByTabId}
      agentsByTabId={agentsByTabId}
      agentStatesByTabId={agentStatesByTabId}
      activeWorkspaceId={activeId}
      onOpenWorkspace={() => void openWorkspace()}
      onNewSpace={addSpace}
      onNewAcp={addAcp}
      canCreateSpace={Boolean(active?.available)}
      canCreateRex={active?.kind === "project" && active.available}
      canCreateAcp={Boolean(active?.available)}
      onLocateWorkspace={(workspaceId) => void locateWorkspace(workspaceId)}
      onRemoveWorkspace={removeWorkspace}
      {...(window.desktop?.platform === "linux" && typeof window.desktop.checkRex === "function"
        ? {
            onNewRex: () => {
              if (active) openRex(active.id);
            },
          }
        : {})}
      onSelectWorkspace={(workspaceId) => {
        userSelectedWorkspaceRef.current = true;
        setActiveId(workspaceId);
      }}
      onSelectTab={(workspaceId, tabId) => {
        userSelectedWorkspaceRef.current = true;
        setActiveId(workspaceId);
        setWorkspaces((items) =>
          items.map((workspace) =>
            workspace.id === workspaceId ? { ...workspace, activeTabId: tabId } : workspace,
          ),
        );
      }}
      onSelectAttention={selectAttention}
      onOpenSettings={() => ui.setSettingsOpen(true)}
    />
  ) : undefined;

  return (
    <>
      <WindowFrame
        sidebar={sidebarContent}
        topContent={topContent}
        onSplitRight={active?.available ? () => split("right") : undefined}
        onSplitDown={active?.available ? () => split("down") : undefined}
      >
        <div
          ref={layoutRef}
          data-workspace-content
          className="relative flex h-full min-h-0 bg-background"
        >
          <main
            className="relative isolate min-w-0 flex-1 overflow-hidden bg-background"
            data-theme-workspace
            data-workspace-wallpaper={wallpaperUrl ? "" : undefined}
            style={
              {
                "--wallpaper-panel-opacity": `${ui.themePreferences?.wallpaperOpacity ?? wallpaperDefaults.opacity}%`,
                "--wallpaper-panel-blur": `${ui.themePreferences?.wallpaperBlur ?? wallpaperDefaults.blur}px`,
              } as React.CSSProperties
            }
          >
            {wallpaperUrl && (
              <img
                aria-hidden="true"
                alt=""
                src={wallpaperUrl}
                className="pointer-events-none absolute inset-0 -z-10 h-full w-full select-none object-cover"
              />
            )}
            {workspaceActionError && active?.available && (
              <div
                role="alert"
                className="absolute inset-x-3 top-3 z-40 flex items-center gap-3 rounded-lg border border-destructive bg-panel px-3 py-2 text-ui-sm text-destructive"
              >
                <span className="flex-1">{workspaceActionError}</span>
                <Button
                  aria-label="Dismiss workspace error"
                  size="icon"
                  variant="ghost"
                  onClick={() => setWorkspaceActionError(null)}
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
            )}
            {!active ? (
              <div className="grid h-full place-items-center p-8 text-center">
                <div>
                  <h1 className="text-ui-xl font-semibold">
                    {homeLoadStatus === "loading"
                      ? "Starting your local terminal…"
                      : "Your workspace, ready when you are"}
                  </h1>
                  <p className="mt-2 text-ui-base text-foreground-subtle">
                    {homeLoadStatus === "failed"
                      ? "Your Home space could not be opened. You can start by opening a folder instead."
                      : "VINTAGE can start in Home, or you can open a project folder."}
                  </p>
                  <Button className="mt-5" variant="primary" onClick={() => void openWorkspace()}>
                    <FolderOpen />
                    Open folder
                  </Button>
                </div>
              </div>
            ) : !active.available ? (
              <div className="grid h-full place-items-center p-8 text-center">
                <div className="max-w-xl">
                  <h1 className="text-ui-xl font-semibold">Project folder is unavailable</h1>
                  <p className="mt-2 break-all text-ui-base text-foreground-subtle">
                    {active.path}
                  </p>
                  <p className="mt-2 text-ui-sm text-foreground-subtle">
                    Its Spaces and pane layout are saved. Locate the folder to resume browsing and
                    open fresh Terminal sessions.
                  </p>
                  {workspaceActionError && (
                    <p className="mt-3 text-ui-sm text-destructive" role="alert">
                      {workspaceActionError}
                    </p>
                  )}
                  <div className="mt-5 flex justify-center gap-2">
                    <Button variant="primary" onClick={() => void locateWorkspace(active.id)}>
                      <FolderOpen />
                      Locate folder
                    </Button>
                    <Button variant="ghost" onClick={() => removeWorkspace(active.id)}>
                      Remove from list
                    </Button>
                  </div>
                </div>
              </div>
            ) : active.tabs.length === 0 ? (
              <div className="grid h-full place-items-center p-8 text-center">
                <div>
                  <h1 className="text-ui-xl font-semibold">No spaces in {active.name}</h1>
                  <p className="mt-2 text-ui-base text-foreground-subtle">
                    Create a Space to start a fresh Terminal session.
                  </p>
                  <Button className="mt-5" variant="primary" onClick={addSpace}>
                    <Plus />
                    New space
                  </Button>
                </div>
              </div>
            ) : (
              workspaces.flatMap((workspace) =>
                !workspace.available
                  ? []
                  : workspace.tabs.map((tab) => (
                      <TabSurface
                        key={`${workspace.id}:${tab.id}`}
                        workspaceId={workspace.id}
                        tab={tab}
                        visible={workspace.id === activeId && tab.id === workspace.activeTabId}
                        onClosePane={(paneId) => closePane(workspace.id, tab.id, paneId)}
                        onActivatePane={(paneId) => activatePane(workspace.id, tab.id, paneId)}
                        onRenamePane={(paneId, title) =>
                          renamePane(workspace.id, tab.id, paneId, title)
                        }
                        onAttentionChange={updateAttention}
                        onResizeSplit={(tabId, splitId, ratio) =>
                          resizeSplit(tabId, splitId, ratio)
                        }
                        onForkAcp={(source) => {
                          if (workspace.tabs.length >= WORKSPACE_LIMITS.spacesPerWorkspace) {
                            setWorkspaceActionError(
                              "Close a Space before relaying an ACP conversation.",
                            );
                            return;
                          }
                          const title = `Relay from ${tab.title}`.slice(0, 80);
                          const pane: AcpPane = {
                            id: id(),
                            kind: "acp",
                            title: title.slice(0, 40),
                          };
                          const next: Tab = {
                            id: id(),
                            title,
                            panes: [pane],
                            layout: { type: "pane", paneId: pane.id },
                            activePaneId: pane.id,
                          };
                          acpForkRequests.set(pane.id, source);
                          setWorkspaces((items) =>
                            items.map((item) =>
                              item.id === workspace.id
                                ? { ...item, tabs: [...item.tabs, next], activeTabId: next.id }
                                : item,
                            ),
                          );
                        }}
                        onOpenFile={openFile}
                      />
                    )),
              )
            )}
          </main>
          <>
            {ui.sidePaneOpen && (
              <ResizeHandle
                axis="x"
                invert
                label="Resize browser pane"
                max={sidePaneMaxWidth}
                min={300}
                value={sidePaneDisplayWidth}
                onChange={ui.setSidePaneWidth}
              />
            )}
            <div
              aria-hidden={!ui.sidePaneOpen}
              className={`workspace-side-panel my-1 mr-1 overflow-hidden rounded-xl border border-border ${
                ui.sidePaneOpen
                  ? ""
                  : "pointer-events-none invisible absolute bottom-0 right-0 top-0"
              }`}
              style={{
                width: sidePaneDisplayWidth,
                flexShrink: 0,
              }}
            >
              <SidePane
                visible={ui.sidePaneOpen}
                workspaceId={active?.available ? active.id : null}
                workspaceName={active?.name ?? null}
                onOpenFile={openFile}
                workspacePath={active?.path}
                onAddToAcp={addToAcpDraft}
                onResumeSession={(session) => {
                  const workspace = workspaces.find(
                    (item) =>
                      item.available &&
                      sessionPathsEqual(
                        item.path,
                        session.cwd,
                        window.desktop?.platform === "win32",
                      ),
                  );
                  if (!workspace)
                    throw new Error(
                      "Open this session's project folder in VINTAGE before resuming.",
                    );
                  if (workspace.tabs.length >= WORKSPACE_LIMITS.spacesPerWorkspace)
                    throw new Error("Close a Space before resuming another session.");
                  const next = createSpace(session.title.slice(0, 80));
                  sessionLaunch.set(next.activePaneId, session.key);
                  setWorkspaces((items) =>
                    items.map((item) =>
                      item.id === workspace.id
                        ? { ...item, tabs: [...item.tabs, next], activeTabId: next.id }
                        : item,
                    ),
                  );
                  setActiveId(workspace.id);
                }}
                onResumeSessionInAcp={(session) => {
                  const workspace = workspaces.find(
                    (item) =>
                      item.available &&
                      sessionPathsEqual(
                        item.path,
                        session.cwd,
                        window.desktop?.platform === "win32",
                      ),
                  );
                  if (!workspace)
                    throw new Error(
                      "Open this session's project folder in VINTAGE before resuming.",
                    );
                  if (workspace.tabs.length >= WORKSPACE_LIMITS.spacesPerWorkspace)
                    throw new Error("Close a Space before resuming another session.");
                  const pane: AcpPane = {
                    id: id(),
                    title: session.title.slice(0, 40) || "ACP 1",
                    kind: "acp",
                    profileId: session.agent,
                    resumeSessionId: session.sessionId,
                    resumeSessionKey: session.key,
                  };
                  const next: Tab = {
                    id: id(),
                    title: session.title.slice(0, 80) || "ACP",
                    panes: [pane],
                    layout: { type: "pane", paneId: pane.id },
                    activePaneId: pane.id,
                  };
                  setWorkspaces((items) =>
                    items.map((item) =>
                      item.id === workspace.id
                        ? { ...item, tabs: [...item.tabs, next], activeTabId: next.id }
                        : item,
                    ),
                  );
                  setActiveId(workspace.id);
                }}
                onOpenTerminal={(paneId) => {
                  for (const workspace of workspaces) {
                    const tab = workspace.tabs.find((item) =>
                      item.panes.some((pane) => pane.id === paneId),
                    );
                    if (!tab) continue;
                    selectLocation(workspace.id, tab.id, paneId);
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLTextAreaElement>(
                          `[data-pane-id="${CSS.escape(paneId)}"] .xterm-helper-textarea`,
                        )
                        ?.focus(),
                    );
                    break;
                  }
                }}
              />
            </div>
          </>
        </div>
        <SettingsDialog />
      </WindowFrame>
      {rexWorkspace && window.desktop && (
        <RexDialog
          key={rexWorkspace.id}
          bridge={window.desktop}
          workspaceId={rexWorkspace.id}
          workspaceName={rexWorkspace.name}
          runs={rex.runs.filter((run) => run.workspaceId === rexWorkspace.id).reverse()}
          canLaunch={rexWorkspace.tabs.length < WORKSPACE_LIMITS.spacesPerWorkspace}
          initialRunId={rexTarget?.runId}
          onOpenTerminal={(runId, kind) => openRexTerminal(rexWorkspace.id, runId, kind)}
          onClose={() => setRexTarget(undefined)}
        />
      )}
      {rexCloseRequest && window.desktop && (
        <RexCloseDialog
          count={rexCloseRequest.runIds.length}
          onCancel={() => setRexCloseRequest(undefined)}
          onCloseView={() => {
            rexCloseRequest.closeView();
            setRexCloseRequest(undefined);
          }}
          onStop={async () => {
            const results = await Promise.allSettled(
              rexCloseRequest.runIds.map((runId) =>
                window.desktop!.stopRex(rexCloseRequest.workspaceId, runId),
              ),
            );
            const failure = results.find((result) => result.status === "rejected");
            if (failure) throw failure.reason;
          }}
        />
      )}
      <CharacterRipple />
      <CommandPalette
        open={commandPaletteOpen}
        items={paletteItems}
        onOpenChange={setCommandPaletteOpen}
      />
      <div
        aria-label="Attention notifications"
        className="pointer-events-none fixed right-5 top-16 z-[80] flex w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2"
      >
        {monitorNotices.map(({ id, session, item }) => (
          <AttentionToast
            key={id}
            item={item}
            summary={monitorWaitSummary}
            openLabel={session.paneId ? "Open Space" : "Open Monitor"}
            onOpen={() => {
              if (session.paneId) navigateToPane(session.paneId);
              else ui.openMonitorSession(session.id);
              closeMonitorNotice(id);
            }}
            onDismiss={() => closeMonitorNotice(id)}
            onClose={() => closeMonitorNotice(id)}
          />
        ))}
        {rex.notices.map(({ key, item, summary }) => (
          <AttentionToast
            key={key}
            item={item}
            summary={summary}
            openLabel="Open Rex terminal"
            onOpen={() => {
              selectAttention(item);
              rex.closeNotice(key);
            }}
            onDismiss={() => dismissAttention(item)}
            onClose={() => rex.closeNotice(key)}
          />
        ))}
        {attentionToasts.map(({ id, item }) => (
          <AttentionToast
            item={item}
            key={id}
            onOpen={() => {
              selectAttention(item);
              closeAttentionToast(id);
            }}
            onDismiss={() => {
              dismissAttention(item);
              closeAttentionToast(id);
            }}
            onClose={() => closeAttentionToast(id)}
          />
        ))}
      </div>
    </>
  );
}
