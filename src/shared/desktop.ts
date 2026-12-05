import type { RexLaunchKind, RexUpdate } from "./rex.js";
import type {
  AcpCreateOptions,
  AcpEvent,
  AcpPermissionPolicy,
  AcpProbeResult,
  AcpPromptImage,
  AcpSessionSnapshot,
  AcpSettings,
} from "./acp.js";
import type { BrowserCommand } from "./browserShortcuts.js";
import type { KanbanDocument, KanbanSnapshot } from "./kanban.js";
export const WORKSPACE_LIMITS = {
  spacesPerWorkspace: 256,
  panesPerSpace: 64,
  layoutDepth: 8,
} as const;

export const DesktopChannels = {
  minimize: "desktop:minimize",
  toggleMaximize: "desktop:toggle-maximize",
  close: "desktop:close",
  getWindowState: "desktop:get-window-state",
  windowStateChanged: "desktop:window-state-changed",
  browserOpenTabRequested: "browser:open-tab-requested",
  browserFindRequested: "browser:find-requested",
  browserCommandRequested: "browser:command-requested",
  browserZoomRequested: "browser:zoom-requested",
  openExternal: "desktop:open-external",
  browserLocalPrepare: "browser:local-prepare",
  browserLocalResolve: "browser:local-resolve",
  browserLocalRelease: "browser:local-release",
  showAttentionNotification: "attention:show-notification",
  attentionNotificationClicked: "attention:notification-clicked",
  clipboardWriteText: "clipboard:write-text",
  jevSettingsGet: "jev:settings-get",
  jevSettingsSet: "jev:settings-set",
  jevSettingsClear: "jev:settings-clear",
  attentionSettingsGet: "attention:settings-get",
  attentionSettingsSet: "attention:settings-set",
  monitorSnapshotGet: "monitor:snapshot-get",
  sessionAnalysisSettingsGet: "sessions:analysis-settings:get",
  sessionAnalysisSettingsSet: "sessions:analysis-settings:set",
  sessionAnalysisProbe: "sessions:analysis:probe",
  sessionAnalyze: "sessions:analyze",
  sessionHistoryList: "sessions:list",
  sessionHistoryDetail: "sessions:detail",
  codexbarUsageGet: "codexbar:usage-get",
  codexbarStatusGet: "codexbar:status-get",
  codexbarPathChoose: "codexbar:path-choose",
  workspaceChoose: "workspace:choose",
  workspaceHome: "workspace:home",
  workspaceStateLoad: "workspace:state-load",
  workspaceStateSave: "workspace:state-save",
  workspaceLocate: "workspace:locate",
  workspaceCopyEntry: "workspace:copy-entry",
  workspaceCreateEntry: "workspace:create-entry",
  workspaceTrashEntry: "workspace:trash-entry",
  workspaceRenameEntry: "workspace:rename-entry",
  workspaceStartDrag: "workspace:start-drag",
  workspaceCopyEntryText: "workspace:copy-entry-text",
  workspaceListFiles: "workspace:list-files",
  workspaceKanbanCopy: "workspace:kanban-copy",
  workspaceKanbanRead: "workspace:kanban-read",
  workspaceKanbanSave: "workspace:kanban-save",
  workspaceWriteText: "workspace:write-text",
  workspaceWriteMarkdown: "workspace:write-markdown",
  workspaceExportNote: "workspace:export-note",
  workspaceReadFile: "workspace:read-file",
  workspaceFileVersion: "workspace:file-version",
  workspaceReadImage: "workspace:read-image",
  workspacePreviewUrl: "workspace:preview-url",
  workspaceOpenFile: "workspace:open-file",
  workspaceGitReview: "workspace:git-review",
  workspaceGitReviewView: "workspace:git-review-view",
  workspaceGitReviewDiff: "workspace:git-review-diff",
  rexList: "rex:list",
  rexCheck: "rex:check",
  rexLaunch: "rex:launch",
  rexCapture: "rex:capture",
  rexStop: "rex:stop",
  rexUpdated: "rex:updated",
  rexAttach: "rex:attach",
  rexDetach: "rex:detach",
  rexWrite: "rex:write",
  rexResize: "rex:resize",
  rexOutput: "rex:output",
  terminalCreate: "terminal:create",
  terminalReady: "terminal:ready",
  terminalWrite: "terminal:write",
  terminalPasteClipboard: "terminal:paste-clipboard",
  terminalResize: "terminal:resize",
  terminalSetActive: "terminal:set-active",
  terminalSetMonitorMode: "terminal:set-monitor-mode",
  terminalDismissAttention: "terminal:dismiss-attention",
  terminalClose: "terminal:close",
  terminalData: "terminal:data",
  terminalExit: "terminal:exit",
  terminalAttention: "terminal:attention",
  acpSettingsGet: "acp:settings-get",
  acpSettingsSet: "acp:settings-set",
  acpProbe: "acp:probe",
  acpPathChoose: "acp:path-choose",
  acpCreate: "acp:create",
  acpReady: "acp:ready",
  acpPrompt: "acp:prompt",
  acpCancel: "acp:cancel",
  acpPermission: "acp:permission",
  acpConfigure: "acp:configure",
  acpReset: "acp:reset",
  acpSetActive: "acp:set-active",
  acpSetMonitorMode: "acp:set-monitor-mode",
  acpClose: "acp:close",
  acpReadImage: "acp:read-image",
  acpEvent: "acp:event",
  updateGetStatus: "update:get-status",
  updateStatusChanged: "update:status-changed",
  updateCheck: "update:check",
  updateDownload: "update:download",
  updateInstall: "update:install",
  appRestart: "app:restart",
} as const;

export interface RegisteredWorkspace {
  id: string;
  name: string;
  path: string;
  kind: "home" | "project";
}

export type WorkspacePaneSnapshot =
  | { id: string; title: string; kind: "terminal" }
  | { id: string; title: string; kind: "rex"; runId: string }
  | { id: string; title: string; kind: "file"; path: string; targetLine?: number | undefined }
  | {
      id: string;
      title: string;
      kind: "acp";
      profileId?: string | undefined;
      resumeSessionId?: string | undefined;
      resumeSessionKey?: string | undefined;
    };

export type WorkspacePaneLayoutSnapshot =
  | { type: "pane"; paneId: string }
  | {
      type: "split";
      splitId: string;
      axis: "horizontal" | "vertical";
      ratio: number;
      first: WorkspacePaneLayoutSnapshot;
      second: WorkspacePaneLayoutSnapshot;
    };

export interface WorkspaceSpaceSnapshot {
  id: string;
  title: string;
  panes: WorkspacePaneSnapshot[];
  layout: WorkspacePaneLayoutSnapshot;
  activePaneId: string;
}

export interface PersistedWorkspace extends RegisteredWorkspace {
  tabs: WorkspaceSpaceSnapshot[];
  activeTabId: string;
}

export interface WorkspaceStateSnapshot {
  version: 1;
  workspaces: PersistedWorkspace[];
  activeWorkspaceId: string | null;
}

export interface RestoredWorkspace extends PersistedWorkspace {
  available: boolean;
}

export interface RestoredWorkspaceState {
  version: 1;
  workspaces: RestoredWorkspace[];
  activeWorkspaceId: string | null;
}

export interface WorkspaceFileEntry {
  path: string;
  name: string;
  kind: "file" | "directory";
  children?: WorkspaceFileEntry[];
}

export interface WorkspaceFileContent {
  path: string;
  content: string;
  truncated: boolean;
}

export type WorkspaceGitReviewWorkingSource = "unstaged" | "staged";
export type WorkspaceGitReviewSource = WorkspaceGitReviewWorkingSource | "branch";
export type WorkspaceGitReviewMode = "working" | "branch";

export type WorkspaceGitReviewChangeKind =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "untracked"
  | "conflicted";

export interface WorkspaceGitReviewChange {
  path: string;
  originalPath?: string;
  source?: WorkspaceGitReviewSource;
  kind: WorkspaceGitReviewChangeKind;
  added: number | null;
  removed: number | null;
}

export interface WorkspaceGitReviewViewRequest {
  mode: WorkspaceGitReviewMode;
  baseRef?: string;
}

export interface WorkspaceGitReviewCommit {
  hash: string;
  parents: string[];
  subject: string;
  author: string;
  date: string;
  refs: string[];
}

export interface WorkspaceGitReviewViewSnapshot {
  history?: WorkspaceGitReviewCommit[];
  historyMessage?: string | null;
  status: "ready" | "not-repository" | "git-unavailable";
  changes: WorkspaceGitReviewChange[];
  currentBranch: string | null;
  baseRef: string | null;
  baseBranches: string[];
  comparisonMessage: string | null;
}

export interface WorkspaceGitReviewSnapshot {
  status: "ready" | "not-repository" | "git-unavailable";
  changes: WorkspaceGitReviewChange[];
}

export interface WorkspaceGitReviewDiffRequest {
  source: WorkspaceGitReviewSource;
  path: string;
  originalPath?: string;
  kind: WorkspaceGitReviewChangeKind;
  contextLines?: number;
  baseRef?: string;
}

export interface WorkspaceGitReviewDiff {
  availability: "patch" | "binary" | "unavailable";
  patch: string | null;
  summary: string | null;
}

export type JevApiKeySource = "saved" | "environment" | "none";

export interface JevSettingsStatus {
  configured: boolean;
  source: JevApiKeySource;
  secureStorageAvailable: boolean;
  storageBackend: string | null;
}

export type AttentionNotificationTarget =
  | string
  | { monitorSessionId: string }
  | { rexRunId: string; workspaceId: string };

export interface AttentionNotification {
  title: string;
  body: string;
  dedupeKey: string;
  attentionLevel: AttentionLevel;
  targetPaneId?: string;
  targetMonitorSessionId?: string;
  targetRex?: { rexRunId: string; workspaceId: string };
  force?: boolean;
}

export type AttentionLevel = 1 | 2 | 3 | 4;

export type TerminalMonitorMode =
  | "monitor"
  | "agent_monitor"
  | "ignore"
  | "mute"
  | "always_notify"
  | "ignore_until_error";

export const DEFAULT_TERMINAL_MONITOR_MODE: TerminalMonitorMode = "ignore_until_error";

export const DEFAULT_ATTENTION_SETTINGS = {
  debounceMs: 800,
  agentMonitorIntervalSeconds: 10,
  attentionThreshold: 1,
  notificationThreshold: 3,
} as const satisfies AttentionSettings;

export interface AttentionSettings {
  debounceMs: number;
  agentMonitorIntervalSeconds: number;
  attentionThreshold: AttentionLevel;
  notificationThreshold: AttentionLevel;
}

export interface CodexbarIdentity {
  accountEmail?: string | null;
  plan?: string | null;
}

export interface CodexbarWindow {
  kind: string;
  label?: string | null;
  usedPercent?: number | null;
  remainingPercent?: number | null;
  resetAt?: string | null;
  idle?: boolean;
}

export interface CodexbarAccount {
  id: string;
  label?: string | null;
  active?: boolean;
  identity?: CodexbarIdentity | null;
  windows?: CodexbarWindow[] | null;
  error?: unknown;
  updatedAt?: string | null;
}

export interface CodexbarProviderRow {
  id: string;
  name: string;
  enabled: boolean;
  source?: string | null;
  status?: { level?: string | null; label?: string | null } | null;
  identity?: CodexbarIdentity | null;
  windows?: CodexbarWindow[] | null;
  credits?: { remaining?: number | null; unit?: string | null } | null;
  limitResetCredits?: { available?: number | null; nextExpiresAt?: string | null } | null;
  cost?: { todayUSD?: number | null; last30DaysUSD?: number | null } | null;
  display?: { accentColor?: string | null; sortKey?: number | null } | null;
  error?: unknown;
  updatedAt?: string | null;
  accounts?: CodexbarAccount[] | null;
}

export interface CodexbarSnapshot {
  schemaVersion: number;
  generatedAt: string;
  staleAfterSeconds?: number;
  host?: { codexBarVersion?: string | null } | null;
  providers: CodexbarProviderRow[];
}

export type CodexbarUsageResult =
  | { ok: true; snapshot: CodexbarSnapshot }
  | {
      ok: false;
      errorKind: "not-configured" | "not-found" | "timeout" | "exec-failed" | "parse-error";
      message: string;
      resolvedPath: string | null;
    };

export type CodexbarStatusResult =
  | { found: true; resolvedPath: string; version: string | null }
  | { found: false; message: string };

export type DesktopUpdateStatus =
  | { status: "idle" | "checking" | "up-to-date"; currentVersion: string }
  | { status: "unsupported"; currentVersion: string; message: string }
  | { status: "available"; currentVersion: string; availableVersion: string }
  | {
      status: "downloaded";
      currentVersion: string;
      availableVersion: string;
      installMethod?: "restart" | "system-installer" | "installed";
      message?: string;
    }
  | {
      status: "downloading";
      currentVersion: string;
      availableVersion: string;
      percent: number;
      bytesPerSecond: number;
    }
  | { status: "error"; currentVersion: string; message: string };

export interface DesktopWindowState {
  isMaximized: boolean;
  isFullScreen: boolean;
  macOSMajorVersion: number | null;
  supportsNativeRoundedCorners: boolean | null;
}

export interface TerminalSession {
  id: string;
  shell: string;
  cwd: string;
  monitorMode: TerminalMonitorMode;
  /** True when the session survived a renderer reload and was reattached. */
  reattached?: boolean;
}

export interface TerminalDataEvent {
  sessionId: string;
  data: string;
}

export type TerminalClipboardPasteResult =
  | { kind: "empty" }
  | { kind: "text"; text: string }
  | { kind: "image"; filePath: string };

export interface TerminalExitEvent {
  sessionId: string;
  exitCode: number;
  signal?: number;
}

export type TerminalAttentionStatus =
  | "idle"
  | "running"
  | "completed"
  | "thinking"
  | "waiting"
  | "failed"
  | "waiting_input"
  | "warning"
  | "unknown";

export type TerminalAttentionReason =
  | "command_completed"
  | "command_failed"
  | "long_running_completed"
  | "input_request"
  | "agent_activity"
  | "error_output"
  | "warning_output"
  | "session_ended"
  | "semantic_judgment";

export interface TerminalAttentionState {
  sessionId: string;
  status: TerminalAttentionStatus;
  attentionLevel: 0 | 1 | 2 | 3 | 4;
  userActionRequired: boolean;
  source: "shell" | "pty" | "session" | "jev";
  reason?: TerminalAttentionReason;
  durationMs?: number;
  semanticHash?: string;
  judgmentConfidence?: number;
  judgmentModel?: string;
  keepMonitoring?: boolean;
  lastEvaluationAt?: number;
  lastExitCode?: number;
  lastActivityAt: number;
  monitorMode?: TerminalMonitorMode;
  notificationThreshold?: AttentionLevel;
}

export interface TerminalResize {
  cols: number;
  rows: number;
}

export type TerminalShell =
  | "system"
  | "zsh"
  | "bash"
  | "fish"
  | "cmd"
  | "powershell"
  | "pwsh"
  | "gitbash";

export const TERMINAL_SHELLS: readonly TerminalShell[] = [
  "system",
  "zsh",
  "bash",
  "fish",
  "cmd",
  "powershell",
  "pwsh",
  "gitbash",
];

export interface TerminalCreateOptions extends TerminalResize {
  workspaceId: string;
  /** Stable pane identity; used to reattach sessions after a reload. */
  paneId: string;
  shell?: TerminalShell;
  tabTitle?: string;
  paneTitle?: string;
  resumeSessionKey?: string;
}

export interface DesktopBridge {
  platform: NodeJS.Platform;
  getUpdateStatus(): Promise<DesktopUpdateStatus>;
  checkForUpdates(): Promise<DesktopUpdateStatus>;
  downloadUpdate(): Promise<DesktopUpdateStatus>;
  installUpdate(): Promise<void>;
  restartApp(): Promise<void>;
  onUpdateStatusChanged(listener: (status: DesktopUpdateStatus) => void): () => void;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<DesktopWindowState>;
  close(): Promise<void>;
  getWindowState(): Promise<DesktopWindowState>;
  onBrowserOpenTabRequested(
    listener: (guestId: number, url: string, background: boolean) => void,
  ): () => void;
  onBrowserCommandRequested(
    listener: (guestId: number, command: BrowserCommand) => void,
  ): () => void;
  onBrowserFindRequested(listener: (guestId: number) => void): () => void;
  onBrowserZoomRequested(listener: (guestId: number, direction: "in" | "out") => void): () => void;
  onWindowStateChanged(listener: (state: DesktopWindowState) => void): () => void;
  openExternal(url: string): Promise<void>;
  prepareLocalBrowserUrl(tabId: string, url: string): Promise<{ url: string; displayUrl: string }>;
  resolveLocalBrowserUrl(url: string): Promise<string | null>;
  releaseLocalBrowserUrl(tabId: string): Promise<void>;
  showAttentionNotification(notification: AttentionNotification): Promise<boolean>;
  onAttentionNotificationClick(listener: (target: AttentionNotificationTarget) => void): () => void;
  writeClipboardText(text: string): Promise<void>;
  getJevSettings(): Promise<JevSettingsStatus>;
  setJevApiKey(apiKey: string): Promise<JevSettingsStatus>;
  clearJevApiKey(): Promise<JevSettingsStatus>;
  getAttentionSettings(): Promise<AttentionSettings>;
  setAttentionSettings(settings: AttentionSettings): Promise<AttentionSettings>;
  getMonitorSnapshot(): Promise<import("./monitor.js").MonitorSnapshot>;
  getSessionAnalysisSettings(): Promise<import("./sessionAnalysis.js").SessionAnalysisSettings>;
  setSessionAnalysisSettings(
    settings: import("./sessionAnalysis.js").SessionAnalysisSettings,
  ): Promise<import("./sessionAnalysis.js").SessionAnalysisSettings>;
  probeSessionAnalysis(
    settings: import("./sessionAnalysis.js").SessionAnalysisSettings,
  ): Promise<import("./sessionAnalysis.js").AnalysisProbe>;
  analyzeSession(
    key: string,
    force?: boolean,
  ): Promise<import("./sessionAnalysis.js").SessionAnalysis>;
  listSessionHistory(refresh?: boolean): Promise<import("./sessionHistory.js").SessionHistoryList>;
  getSessionHistoryDetail(key: string): Promise<import("./sessionHistory.js").SessionHistoryDetail>;
  getCodexbarUsage(path: string): Promise<CodexbarUsageResult>;
  getCodexbarStatus(path: string): Promise<CodexbarStatusResult>;
  chooseCodexbarPath(): Promise<string | null>;
  getHomeWorkspace(): Promise<RegisteredWorkspace>;
  chooseWorkspace(): Promise<RegisteredWorkspace | null>;
  loadWorkspaceState(): Promise<RestoredWorkspaceState>;
  saveWorkspaceState(state: WorkspaceStateSnapshot): Promise<void>;
  locateWorkspace(workspaceId: string): Promise<RegisteredWorkspace | null>;
  listWorkspaceFiles(workspaceId: string, directoryPath?: string): Promise<WorkspaceFileEntry[]>;
  copyWorkspaceEntry(
    sourceWorkspaceId: string,
    sourcePath: string,
    targetWorkspaceId: string,
    directoryPath: string,
  ): Promise<void>;
  createWorkspaceEntry(
    workspaceId: string,
    directoryPath: string,
    name: string,
    kind: "file" | "directory",
  ): Promise<void>;
  trashWorkspaceEntry(workspaceId: string, path: string): Promise<void>;
  renameWorkspaceEntry(workspaceId: string, path: string, name: string): Promise<void>;
  startWorkspaceDrag(workspaceId: string, path: string): Promise<void>;
  getDroppedFilePath(file: File): string;
  copyWorkspaceEntryText(
    workspaceId: string,
    path: string,
    kind: "name" | "relative" | "full",
  ): Promise<void>;
  getWorkspaceFileVersion(workspaceId: string, path: string): Promise<string | null>;
  copyWorkspaceKanbanInstructions(workspaceId: string, cardId?: string): Promise<void>;
  readWorkspaceKanban(workspaceId: string, initial?: KanbanDocument): Promise<KanbanSnapshot>;
  saveWorkspaceKanban(
    workspaceId: string,
    board: KanbanDocument,
    expectedRevision: string,
  ): Promise<KanbanSnapshot>;
  readWorkspaceFile(workspaceId: string, path: string): Promise<WorkspaceFileContent>;
  writeWorkspaceText(
    workspaceId: string,
    path: string,
    content: string,
    expectedContent: string,
  ): Promise<void>;
  writeWorkspaceMarkdown(
    workspaceId: string,
    path: string,
    content: string,
    expectedContent: string,
  ): Promise<void>;
  exportWorkspaceNote(workspaceId: string, content: string): Promise<string | null>;
  readWorkspaceImage(workspaceId: string, path: string): Promise<string>;
  getWorkspacePreviewUrl(workspaceId: string, path: string): Promise<string>;
  openWorkspaceFile(workspaceId: string, path: string): Promise<void>;
  getWorkspaceGitReview(
    workspaceId: string,
    source: WorkspaceGitReviewWorkingSource,
  ): Promise<WorkspaceGitReviewSnapshot>;
  getWorkspaceGitReviewDiff(
    workspaceId: string,
    request: WorkspaceGitReviewDiffRequest,
  ): Promise<WorkspaceGitReviewDiff>;
  getWorkspaceGitReviewView(
    workspaceId: string,
    request: WorkspaceGitReviewViewRequest,
  ): Promise<WorkspaceGitReviewViewSnapshot>;
  listRex(): Promise<RexUpdate>;
  checkRex(workspaceId: string): Promise<void>;
  launchRex(workspaceId: string, kind: RexLaunchKind): Promise<string>;
  attachRex(
    workspaceId: string,
    runId: string,
    attachmentId: string,
    size: TerminalResize,
  ): Promise<void>;
  detachRex(attachmentId: string): Promise<void>;
  writeRex(attachmentId: string, data: string): Promise<void>;
  resizeRex(attachmentId: string, size: TerminalResize): Promise<void>;
  onRexOutput(
    listener: (event: { attachmentId: string; data?: string; exitCode?: number }) => void,
  ): () => void;
  captureRex(workspaceId: string, runId: string): Promise<string>;
  stopRex(workspaceId: string, runId: string): Promise<void>;
  onRexUpdated(listener: (update: RexUpdate) => void): () => void;
  createTerminal(options: TerminalCreateOptions): Promise<TerminalSession>;
  readyTerminal(sessionId: string): Promise<void>;
  writeTerminal(sessionId: string, data: string): Promise<void>;
  pasteTerminalClipboard(sessionId: string): Promise<TerminalClipboardPasteResult>;
  resizeTerminal(sessionId: string, size: TerminalResize): Promise<void>;
  setTerminalActive(sessionId: string, active: boolean): Promise<void>;
  setTerminalMonitorMode(sessionId: string, mode: TerminalMonitorMode): Promise<void>;
  dismissTerminalAttention(sessionId: string): Promise<void>;
  closeTerminal(sessionId: string): Promise<void>;
  onTerminalData(listener: (event: TerminalDataEvent) => void): () => void;
  onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void;
  onTerminalAttention(listener: (state: TerminalAttentionState) => void): () => void;
  getAcpSettings(): Promise<AcpSettings>;
  setAcpSettings(settings: AcpSettings): Promise<AcpSettings>;
  probeAcpProfile(profileId: string, executable?: string, args?: string[]): Promise<AcpProbeResult>;
  chooseAcpExecutable(): Promise<string | null>;
  createAcpSession(options: AcpCreateOptions): Promise<AcpSessionSnapshot>;
  readyAcpSession(sessionId: string): Promise<void>;
  sendAcpPrompt(sessionId: string, text: string, images?: AcpPromptImage[]): Promise<void>;
  cancelAcpPrompt(sessionId: string): Promise<void>;
  respondAcpPermission(sessionId: string, requestId: string, optionId: string): Promise<void>;
  configureAcpSession(
    sessionId: string,
    patch: {
      profileId?: string;
      modelId?: string;
      reasoningId?: string;
      modeId?: string;
      permissionPolicy?: AcpPermissionPolicy;
    },
  ): Promise<AcpSessionSnapshot>;
  resetAcpSession(sessionId: string): Promise<AcpSessionSnapshot>;
  setAcpActive(sessionId: string, active: boolean): Promise<void>;
  setAcpMonitorMode(sessionId: string, mode: TerminalMonitorMode): Promise<void>;
  closeAcpSession(sessionId: string): Promise<void>;
  readAcpImage(workspaceId: string, rawPath: string): Promise<string | null>;
  onAcpEvent(listener: (event: AcpEvent) => void): () => void;
}
