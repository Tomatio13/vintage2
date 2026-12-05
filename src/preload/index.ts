import type { RexUpdate } from "../shared/rex.js";
import type { AcpEvent } from "../shared/acp.js";
import type { BrowserCommand } from "../shared/browserShortcuts.js";
import { contextBridge, ipcRenderer, webUtils } from "electron";

import {
  DesktopChannels,
  type AttentionSettings,
  type DesktopBridge,
  type DesktopWindowState,
  type DesktopUpdateStatus,
  type AttentionNotification,
  type AttentionNotificationTarget,
  type TerminalDataEvent,
  type TerminalExitEvent,
  type TerminalAttentionState,
  type TerminalClipboardPasteResult,
  type TerminalMonitorMode,
  type WorkspaceGitReviewDiffRequest,
  type WorkspaceGitReviewViewRequest,
  type WorkspaceGitReviewWorkingSource,
} from "../shared/desktop.js";

const bridge: DesktopBridge = {
  platform: process.platform,
  getUpdateStatus: () => ipcRenderer.invoke(DesktopChannels.updateGetStatus),
  checkForUpdates: () => ipcRenderer.invoke(DesktopChannels.updateCheck),
  downloadUpdate: () => ipcRenderer.invoke(DesktopChannels.updateDownload),
  installUpdate: () => ipcRenderer.invoke(DesktopChannels.updateInstall),
  restartApp: () => ipcRenderer.invoke(DesktopChannels.appRestart),
  onUpdateStatusChanged(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, status: DesktopUpdateStatus) =>
      listener(status);
    ipcRenderer.on(DesktopChannels.updateStatusChanged, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.updateStatusChanged, wrapped);
  },
  minimize: () => ipcRenderer.invoke(DesktopChannels.minimize),
  toggleMaximize: () => ipcRenderer.invoke(DesktopChannels.toggleMaximize),
  close: () => ipcRenderer.invoke(DesktopChannels.close),
  getWindowState: () => ipcRenderer.invoke(DesktopChannels.getWindowState),
  onWindowStateChanged(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, state: DesktopWindowState) =>
      listener(state);
    ipcRenderer.on(DesktopChannels.windowStateChanged, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.windowStateChanged, wrapped);
  },
  onBrowserOpenTabRequested(listener) {
    const wrapped = (
      _event: Electron.IpcRendererEvent,
      guestId: number,
      url: string,
      background = false,
    ) => listener(guestId, url, background);
    ipcRenderer.on(DesktopChannels.browserOpenTabRequested, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.browserOpenTabRequested, wrapped);
  },
  onBrowserFindRequested(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, guestId: number) => listener(guestId);
    ipcRenderer.on(DesktopChannels.browserFindRequested, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.browserFindRequested, wrapped);
  },
  onBrowserCommandRequested(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, guestId: number, command: BrowserCommand) =>
      listener(guestId, command);
    ipcRenderer.on(DesktopChannels.browserCommandRequested, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.browserCommandRequested, wrapped);
  },
  onBrowserZoomRequested(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, guestId: number, direction: "in" | "out") =>
      listener(guestId, direction);
    ipcRenderer.on(DesktopChannels.browserZoomRequested, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.browserZoomRequested, wrapped);
  },
  openExternal: (url) => ipcRenderer.invoke(DesktopChannels.openExternal, url),
  prepareLocalBrowserUrl: (tabId, url) =>
    ipcRenderer.invoke(DesktopChannels.browserLocalPrepare, tabId, url),
  resolveLocalBrowserUrl: (url) => ipcRenderer.invoke(DesktopChannels.browserLocalResolve, url),
  releaseLocalBrowserUrl: (tabId) => ipcRenderer.invoke(DesktopChannels.browserLocalRelease, tabId),
  showAttentionNotification: (notification: AttentionNotification) =>
    ipcRenderer.invoke(DesktopChannels.showAttentionNotification, notification),
  onAttentionNotificationClick(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, target: AttentionNotificationTarget) =>
      listener(target);
    ipcRenderer.on(DesktopChannels.attentionNotificationClicked, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.attentionNotificationClicked, wrapped);
  },
  writeClipboardText: (text) => ipcRenderer.invoke(DesktopChannels.clipboardWriteText, text),
  getJevSettings: () => ipcRenderer.invoke(DesktopChannels.jevSettingsGet),
  setJevApiKey: (apiKey) => ipcRenderer.invoke(DesktopChannels.jevSettingsSet, apiKey),
  clearJevApiKey: () => ipcRenderer.invoke(DesktopChannels.jevSettingsClear),
  getAttentionSettings: () => ipcRenderer.invoke(DesktopChannels.attentionSettingsGet),
  setAttentionSettings: (settings: AttentionSettings) =>
    ipcRenderer.invoke(DesktopChannels.attentionSettingsSet, settings),
  getMonitorSnapshot: () => ipcRenderer.invoke(DesktopChannels.monitorSnapshotGet),
  getSessionAnalysisSettings: () => ipcRenderer.invoke(DesktopChannels.sessionAnalysisSettingsGet),
  setSessionAnalysisSettings: (settings) =>
    ipcRenderer.invoke(DesktopChannels.sessionAnalysisSettingsSet, settings),
  probeSessionAnalysis: (settings) =>
    ipcRenderer.invoke(DesktopChannels.sessionAnalysisProbe, settings),
  analyzeSession: (key, force) => ipcRenderer.invoke(DesktopChannels.sessionAnalyze, key, force),
  listSessionHistory: (refresh) => ipcRenderer.invoke(DesktopChannels.sessionHistoryList, refresh),
  getSessionHistoryDetail: (key) => ipcRenderer.invoke(DesktopChannels.sessionHistoryDetail, key),
  getCodexbarUsage: (path: string) => ipcRenderer.invoke(DesktopChannels.codexbarUsageGet, path),
  getCodexbarStatus: (path: string) => ipcRenderer.invoke(DesktopChannels.codexbarStatusGet, path),
  chooseCodexbarPath: () => ipcRenderer.invoke(DesktopChannels.codexbarPathChoose),
  getHomeWorkspace: () => ipcRenderer.invoke(DesktopChannels.workspaceHome),
  chooseWorkspace: () => ipcRenderer.invoke(DesktopChannels.workspaceChoose),
  loadWorkspaceState: () => ipcRenderer.invoke(DesktopChannels.workspaceStateLoad),
  saveWorkspaceState: (state) => ipcRenderer.invoke(DesktopChannels.workspaceStateSave, state),
  locateWorkspace: (workspaceId) =>
    ipcRenderer.invoke(DesktopChannels.workspaceLocate, workspaceId),
  listWorkspaceFiles: (workspaceId, directoryPath) =>
    ipcRenderer.invoke(DesktopChannels.workspaceListFiles, workspaceId, directoryPath),
  copyWorkspaceEntry: (sourceWorkspaceId, sourcePath, targetWorkspaceId, directoryPath) =>
    ipcRenderer.invoke(
      DesktopChannels.workspaceCopyEntry,
      sourceWorkspaceId,
      sourcePath,
      targetWorkspaceId,
      directoryPath,
    ),
  createWorkspaceEntry: (workspaceId, directoryPath, name, kind) =>
    ipcRenderer.invoke(
      DesktopChannels.workspaceCreateEntry,
      workspaceId,
      directoryPath,
      name,
      kind,
    ),
  trashWorkspaceEntry: (workspaceId, path) =>
    ipcRenderer.invoke(DesktopChannels.workspaceTrashEntry, workspaceId, path),
  renameWorkspaceEntry: (workspaceId, path, name) =>
    ipcRenderer.invoke(DesktopChannels.workspaceRenameEntry, workspaceId, path, name),
  startWorkspaceDrag: (id, path) =>
    ipcRenderer.invoke(DesktopChannels.workspaceStartDrag, id, path),
  getDroppedFilePath: (file) => webUtils.getPathForFile(file),
  copyWorkspaceEntryText: (workspaceId, path, kind) =>
    ipcRenderer.invoke(DesktopChannels.workspaceCopyEntryText, workspaceId, path, kind),
  getWorkspaceFileVersion: (workspaceId, path) =>
    ipcRenderer.invoke(DesktopChannels.workspaceFileVersion, workspaceId, path),
  writeWorkspaceText: (workspaceId, path, content, expectedContent) =>
    ipcRenderer.invoke(
      DesktopChannels.workspaceWriteText,
      workspaceId,
      path,
      content,
      expectedContent,
    ),
  writeWorkspaceMarkdown: (workspaceId, path, content, expectedContent) =>
    ipcRenderer.invoke(
      DesktopChannels.workspaceWriteMarkdown,
      workspaceId,
      path,
      content,
      expectedContent,
    ),
  exportWorkspaceNote: (workspaceId, content) =>
    ipcRenderer.invoke(DesktopChannels.workspaceExportNote, workspaceId, content),
  copyWorkspaceKanbanInstructions: (workspaceId, cardId) =>
    ipcRenderer.invoke(DesktopChannels.workspaceKanbanCopy, workspaceId, cardId),
  readWorkspaceKanban: (workspaceId, initial) =>
    ipcRenderer.invoke(DesktopChannels.workspaceKanbanRead, workspaceId, initial),
  saveWorkspaceKanban: (workspaceId, board, expectedRevision) =>
    ipcRenderer.invoke(DesktopChannels.workspaceKanbanSave, workspaceId, board, expectedRevision),
  readWorkspaceFile: (workspaceId, path) =>
    ipcRenderer.invoke(DesktopChannels.workspaceReadFile, workspaceId, path),
  readWorkspaceImage: (workspaceId, path) =>
    ipcRenderer.invoke(DesktopChannels.workspaceReadImage, workspaceId, path),
  getWorkspacePreviewUrl: (workspaceId, path) =>
    ipcRenderer.invoke(DesktopChannels.workspacePreviewUrl, workspaceId, path),
  openWorkspaceFile: (workspaceId, path) =>
    ipcRenderer.invoke(DesktopChannels.workspaceOpenFile, workspaceId, path),
  getWorkspaceGitReview: (workspaceId: string, source: WorkspaceGitReviewWorkingSource) =>
    ipcRenderer.invoke(DesktopChannels.workspaceGitReview, workspaceId, source),
  getWorkspaceGitReviewDiff: (workspaceId: string, request: WorkspaceGitReviewDiffRequest) =>
    ipcRenderer.invoke(DesktopChannels.workspaceGitReviewDiff, workspaceId, request),
  getWorkspaceGitReviewView: (workspaceId: string, request: WorkspaceGitReviewViewRequest) =>
    ipcRenderer.invoke(DesktopChannels.workspaceGitReviewView, workspaceId, request),
  listRex: () => ipcRenderer.invoke(DesktopChannels.rexList),
  checkRex: (workspaceId) => ipcRenderer.invoke(DesktopChannels.rexCheck, workspaceId),
  launchRex: (workspaceId, kind) =>
    ipcRenderer.invoke(DesktopChannels.rexLaunch, workspaceId, kind),
  attachRex: (workspaceId, runId, attachmentId, size) =>
    ipcRenderer.invoke(DesktopChannels.rexAttach, workspaceId, runId, attachmentId, size),
  detachRex: (attachmentId) => ipcRenderer.invoke(DesktopChannels.rexDetach, attachmentId),
  writeRex: (attachmentId, data) =>
    ipcRenderer.invoke(DesktopChannels.rexWrite, attachmentId, data),
  resizeRex: (attachmentId, size) =>
    ipcRenderer.invoke(DesktopChannels.rexResize, attachmentId, size),
  onRexOutput: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, output: Parameters<typeof listener>[0]) =>
      listener(output);
    ipcRenderer.on(DesktopChannels.rexOutput, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.rexOutput, wrapped);
  },
  captureRex: (workspaceId, runId) =>
    ipcRenderer.invoke(DesktopChannels.rexCapture, workspaceId, runId),
  stopRex: (workspaceId, runId) => ipcRenderer.invoke(DesktopChannels.rexStop, workspaceId, runId),
  onRexUpdated: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, update: RexUpdate) => listener(update);
    ipcRenderer.on(DesktopChannels.rexUpdated, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.rexUpdated, wrapped);
  },
  createTerminal: (options) => ipcRenderer.invoke(DesktopChannels.terminalCreate, options),
  readyTerminal: (sessionId) => ipcRenderer.invoke(DesktopChannels.terminalReady, sessionId),
  writeTerminal: (sessionId, data) =>
    ipcRenderer.invoke(DesktopChannels.terminalWrite, sessionId, data),
  pasteTerminalClipboard: (sessionId): Promise<TerminalClipboardPasteResult> =>
    ipcRenderer.invoke(DesktopChannels.terminalPasteClipboard, sessionId),
  resizeTerminal: (sessionId, size) =>
    ipcRenderer.invoke(DesktopChannels.terminalResize, sessionId, size),
  setTerminalActive: (sessionId, active) =>
    ipcRenderer.invoke(DesktopChannels.terminalSetActive, sessionId, active),
  setTerminalMonitorMode: (sessionId, mode: TerminalMonitorMode) =>
    ipcRenderer.invoke(DesktopChannels.terminalSetMonitorMode, sessionId, mode),
  dismissTerminalAttention: (sessionId) =>
    ipcRenderer.invoke(DesktopChannels.terminalDismissAttention, sessionId),
  closeTerminal: (sessionId) => ipcRenderer.invoke(DesktopChannels.terminalClose, sessionId),
  onTerminalData(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: TerminalDataEvent) =>
      listener(payload);
    ipcRenderer.on(DesktopChannels.terminalData, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.terminalData, wrapped);
  },
  onTerminalExit(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: TerminalExitEvent) =>
      listener(payload);
    ipcRenderer.on(DesktopChannels.terminalExit, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.terminalExit, wrapped);
  },
  onTerminalAttention(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, state: TerminalAttentionState) =>
      listener(state);
    ipcRenderer.on(DesktopChannels.terminalAttention, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.terminalAttention, wrapped);
  },
  getAcpSettings: () => ipcRenderer.invoke(DesktopChannels.acpSettingsGet),
  setAcpSettings: (settings) => ipcRenderer.invoke(DesktopChannels.acpSettingsSet, settings),
  probeAcpProfile: (profileId, executable, args) =>
    ipcRenderer.invoke(DesktopChannels.acpProbe, profileId, executable, args),
  chooseAcpExecutable: () => ipcRenderer.invoke(DesktopChannels.acpPathChoose),
  createAcpSession: (options) => ipcRenderer.invoke(DesktopChannels.acpCreate, options),
  readyAcpSession: (sessionId) => ipcRenderer.invoke(DesktopChannels.acpReady, sessionId),
  sendAcpPrompt: (sessionId, text, images) =>
    ipcRenderer.invoke(DesktopChannels.acpPrompt, sessionId, text, images),
  cancelAcpPrompt: (sessionId) => ipcRenderer.invoke(DesktopChannels.acpCancel, sessionId),
  respondAcpPermission: (sessionId, requestId, optionId) =>
    ipcRenderer.invoke(DesktopChannels.acpPermission, sessionId, requestId, optionId),
  configureAcpSession: (sessionId, patch) =>
    ipcRenderer.invoke(DesktopChannels.acpConfigure, sessionId, patch),
  resetAcpSession: (sessionId) => ipcRenderer.invoke(DesktopChannels.acpReset, sessionId),
  setAcpActive: (sessionId, active) =>
    ipcRenderer.invoke(DesktopChannels.acpSetActive, sessionId, active),
  setAcpMonitorMode: (sessionId, mode) =>
    ipcRenderer.invoke(DesktopChannels.acpSetMonitorMode, sessionId, mode),
  closeAcpSession: (sessionId) => ipcRenderer.invoke(DesktopChannels.acpClose, sessionId),
  readAcpImage: (workspaceId, rawPath) =>
    ipcRenderer.invoke(DesktopChannels.acpReadImage, workspaceId, rawPath),
  onAcpEvent(listener) {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: AcpEvent) => listener(payload);
    ipcRenderer.on(DesktopChannels.acpEvent, wrapped);
    return () => ipcRenderer.removeListener(DesktopChannels.acpEvent, wrapped);
  },
};

contextBridge.exposeInMainWorld("desktop", bridge);
