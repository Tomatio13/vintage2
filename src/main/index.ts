import { stopSessionAnalysisProcesses } from "./sessionAnalysisProcesses.js";
import { SessionAnalysisManager } from "./sessionAnalysis.js";
import { sessionHistory } from "./sessionHistory.js";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Notification,
  nativeImage,
  protocol,
  shell,
} from "electron";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { release as readPlatformRelease } from "node:os";
import { Readable } from "node:stream";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import appConfig from "../../app.config.mjs";
import {
  DesktopChannels,
  type AttentionNotification,
  type DesktopWindowState,
  type RestoredWorkspaceState,
  type RegisteredWorkspace,
  type WorkspaceFileEntry,
  type WorkspaceStateSnapshot,
} from "../shared/desktop.js";
import { kanbanDirectory, readKanban, saveKanban } from "./kanbanStore.js";
import { prepareKanbanCli } from "./kanbanCli.js";
import { kanbanInstructions } from "./kanbanInstructions.js";
import {
  copyEntry,
  renameEntry,
  entryText,
  createEntry,
  trashEntry,
} from "./workspaceFileOperations.js";
import { saveMarkdown, saveText } from "./markdownSave.js";
import { AttentionSettingsManager } from "./attentionSettings.js";
import { fetchCodexbarUsage, probeCodexbarStatus } from "./codexbarClient.js";
import { JevCredentialStore, JevSettingsManager } from "./jevSettings.js";
import { JevEvaluationQueue } from "./jevEvaluationQueue.js";
import { UpdateManager } from "./updateManager.js";
import { restartApp } from "./restartApp.js";
import { registerAcpIpc } from "./acpManager.js";
import { AcpSettingsManager } from "./acpSettings.js";
import { registerRexIpc } from "./rexManager.js";
import { monitorTerminalsForOwner, registerTerminalIpc } from "./terminalManager.js";
import { createRendererNavigationGuard, resolveDevServerUrl } from "./windowNavigation.js";
import {
  getWorkspaceGitReview,
  getWorkspaceGitReviewDiff,
  getWorkspaceGitReviewView,
} from "./workspaceGitReview.js";
import { restoreSavedProjects } from "./workspaceRestore.js";
import { parseWorkspaceState, WorkspaceStateManager } from "./workspaceState.js";
import { configureBrowserSession, configureWebviewSecurity } from "./webviewSecurity.js";
import { assertTrustedRendererSender } from "./ipcSecurity.js";
import {
  configureLocalBrowserSession,
  LOCAL_BROWSER_SCHEME,
  prepareLocalBrowserUrl,
  releaseLocalBrowserUrl,
  resolveLocalBrowserUrl,
} from "./localBrowser.js";

import { MonitorCollector, paneForMonitorPid } from "./monitorCollector.js";
import { listProcessRows } from "./processMonitor.js";

const monitorCollector = new MonitorCollector();
const currentDir = dirname(fileURLToPath(import.meta.url));
const rendererFileUrl = pathToFileURL(resolve(currentDir, "../renderer/index.html")).toString();
const devServerUrl = resolveDevServerUrl(process.env.VITE_DEV_SERVER_URL, app.isPackaged);
const isAllowedRendererNavigation = createRendererNavigationGuard({
  rendererFileUrl,
  devServerUrl,
});
let _mainWindow: BrowserWindow | null = null;
const workspaces = new Map<string, RegisteredWorkspace>();
const homeWorkspaceId = "vintage:home";
const maxFileBytes = 1_000_000;
const maxWorkspaceImageBytes = 10_000_000;
const maxWorkspaceHtmlBytes = 5_000_000;
const workspacePreviewScheme = "vintage-preview";
const workspaceImageMimeTypes: Record<string, string> = {
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};
const workspacePreviewMimeTypes: Record<string, string> = {
  ...workspaceImageMimeTypes,
  ".aac": "audio/aac",
  ".css": "text/css; charset=utf-8",
  ".flac": "audio/flac",
  ".htm": "text/html; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".m4a": "audio/mp4",
  ".m4v": "video/mp4",
  ".mkv": "video/x-matroska",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".oga": "audio/ogg",
  ".ogg": "audio/ogg",
  ".ogv": "video/ogg",
  ".opus": "audio/ogg",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const ignoredWorkspaceEntries = new Set([".git", "node_modules", "dist", "build", "target"]);
const notificationHistory: number[] = [];
const lastNotificationByKey = new Map<string, number>();
const NOTIFICATION_DEDUPE_MS = 5_000;
const NOTIFICATION_LIMIT_PER_SECOND = 2;
const NOTIFICATION_LIMIT_PER_MINUTE = 30;

protocol.registerSchemesAsPrivileged([
  {
    scheme: workspacePreviewScheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
  {
    scheme: LOCAL_BROWSER_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

function registeredWorkspace(rawId: unknown): RegisteredWorkspace {
  if (typeof rawId !== "string") throw new TypeError("Workspace id must be a string");
  const workspace = workspaces.get(rawId);
  if (!workspace) throw new Error("Workspace is not registered in this application session");
  return workspace;
}

async function registerHomeWorkspace(): Promise<RegisteredWorkspace> {
  const path = await realpath(app.getPath("home"));
  const existing = workspaces.get(homeWorkspaceId);
  if (existing) return existing;
  const workspace: RegisteredWorkspace = {
    id: homeWorkspaceId,
    name: "Home",
    path,
    kind: "home",
  };
  workspaces.set(workspace.id, workspace);
  return workspace;
}

async function restoreWorkspaceState(
  workspaceState: WorkspaceStateManager,
): Promise<RestoredWorkspaceState> {
  const saved = workspaceState.getState();
  const home = await registerHomeWorkspace();
  const savedHome = saved.workspaces.find((workspace) => workspace.kind === "home");
  const restoredHome = {
    ...home,
    tabs: savedHome?.tabs ?? [],
    activeTabId: savedHome?.activeTabId ?? "",
    available: true,
  } satisfies RestoredWorkspaceState["workspaces"][number];
  const savedProjects = saved.workspaces.filter((workspace) => workspace.kind === "project");
  const projects = await restoreSavedProjects(savedProjects, home.path);
  for (const project of projects.registered) workspaces.set(project.id, project);
  const restored = [restoredHome, ...projects.projects];

  const activeWorkspaceId = restored.some((workspace) => workspace.id === saved.activeWorkspaceId)
    ? saved.activeWorkspaceId
    : home.id;
  return { version: 1, workspaces: restored, activeWorkspaceId };
}

async function listWorkspaceEntries(
  directory: string,
  relative = "",
): Promise<WorkspaceFileEntry[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => !ignoredWorkspaceEntries.has(entry.name))
      .sort((left, right) =>
        left.isDirectory() === right.isDirectory()
          ? left.name.localeCompare(right.name)
          : left.isDirectory()
            ? -1
            : 1,
      )
      .map(async (entry) => {
        const path = relative ? `${relative}/${entry.name}` : entry.name;
        if (!entry.isDirectory() || entry.isSymbolicLink())
          return { path, name: entry.name, kind: "file" };
        return {
          path,
          name: entry.name,
          kind: "directory",
        };
      }),
  );
}

async function resolveWorkspaceDirectory(workspaceId: unknown, rawPath: unknown): Promise<string> {
  if (rawPath !== undefined && (typeof rawPath !== "string" || rawPath.includes("\0"))) {
    throw new TypeError("Workspace directory path must be a string");
  }
  const root = await realpath(registeredWorkspace(workspaceId).path);
  const directory = await realpath(resolve(root, (rawPath as string | undefined) ?? ""));
  const pathFromRoot = relative(root, directory);
  if (isAbsolute(pathFromRoot) || /^\.\.(?:[\\/]|$)/u.test(pathFromRoot)) {
    throw new Error("Directory is outside the workspace");
  }
  if (!(await lstat(directory)).isDirectory()) throw new Error("Workspace path is not a directory");
  return directory;
}

async function resolveWorkspaceFile(workspaceId: unknown, rawPath: unknown): Promise<string> {
  if (typeof rawPath !== "string" || !rawPath || rawPath.includes("\0")) {
    throw new TypeError("Workspace file path must be a non-empty string");
  }
  const root = await realpath(registeredWorkspace(workspaceId).path);
  const file = await realpath(resolve(root, rawPath));
  const pathFromRoot = relative(root, file);
  if (file === root || isAbsolute(pathFromRoot) || /^\.\.(?:[\\/]|$)/u.test(pathFromRoot)) {
    throw new Error("File is outside the workspace");
  }
  if (!(await lstat(file)).isFile()) throw new Error("Workspace path is not a regular file");
  return file;
}

function workspacePreviewUrl(workspace: RegisteredWorkspace, file: string): string {
  const relativePath = relative(workspace.path, file);
  const pathSegments = relativePath.split(sep);
  return `${workspacePreviewScheme}://local/${[workspace.id, ...pathSegments].map(encodeURIComponent).join("/")}`;
}

function registerWorkspacePreviewProtocol(): void {
  protocol.handle(workspacePreviewScheme, async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405 });
    }

    try {
      const url = new URL(request.url);
      if (url.hostname !== "local") return new Response("Preview unavailable", { status: 404 });
      const segments = url.pathname
        .slice(1)
        .split("/")
        .map((segment) => decodeURIComponent(segment));
      const workspaceId = segments.shift();
      const rawPath = segments.join("/");
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      const extension = extname(file).toLowerCase();
      const mimeType = workspacePreviewMimeTypes[extension];
      if (!mimeType) return new Response("Preview unavailable", { status: 404 });

      const fileStat = await stat(file);
      if (
        ([".html", ".htm", ".css"].includes(extension) && fileStat.size > maxWorkspaceHtmlBytes) ||
        (workspaceImageMimeTypes[extension] && fileStat.size > maxWorkspaceImageBytes)
      ) {
        return new Response("Preview file exceeds the size limit", { status: 413 });
      }
      const headers = new Headers({
        "Accept-Ranges": "bytes",
        "Cache-Control": "no-store",
        "Content-Length": String(fileStat.size),
        "Content-Type": mimeType,
        "X-Content-Type-Options": "nosniff",
      });
      if ([".html", ".htm", ".svg"].includes(extension)) {
        headers.set(
          "Content-Security-Policy",
          "default-src 'none'; img-src vintage-preview: data: blob:; style-src vintage-preview: 'unsafe-inline'; font-src vintage-preview: data:; media-src vintage-preview: data: blob:; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'",
        );
      }

      let status = 200;
      let start = 0;
      let end = fileStat.size - 1;
      const rangeHeader = request.headers.get("range");
      if (rangeHeader && fileStat.size > 0) {
        const match = /^bytes=(\d*)-(\d*)$/u.exec(rangeHeader);
        if (!match || (!match[1] && !match[2])) {
          headers.set("Content-Range", `bytes */${fileStat.size}`);
          return new Response(null, { status: 416, headers });
        }
        if (!match[1]) {
          const suffixLength = Number.parseInt(match[2] ?? "", 10);
          start = Math.max(0, fileStat.size - suffixLength);
        } else {
          start = Number.parseInt(match[1], 10);
        }
        end = match[2] && match[1] ? Math.min(Number.parseInt(match[2], 10), end) : end;
        if (start >= fileStat.size || start > end) {
          headers.set("Content-Range", `bytes */${fileStat.size}`);
          return new Response(null, { status: 416, headers });
        }
        status = 206;
        headers.set("Content-Length", String(end - start + 1));
        headers.set("Content-Range", `bytes ${start}-${end}/${fileStat.size}`);
      }

      if (request.method === "HEAD") return new Response(null, { status, headers });
      if (fileStat.size === 0) return new Response(null, { status, headers });
      const stream = createReadStream(file, { start, end });
      return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
        status,
        headers,
      });
    } catch {
      return new Response("Preview unavailable", { status: 404 });
    }
  });
}

const WINDOWS_11_FIRST_BUILD = 22000;

function resolveMacOSMajorVersion(platformRelease = readPlatformRelease()): number | null {
  if (process.platform !== "darwin") return null;
  const darwinMajor = Number.parseInt(platformRelease.split(".")[0] ?? "", 10);
  if (!Number.isFinite(darwinMajor)) return null;
  return darwinMajor >= 25 ? darwinMajor + 1 : darwinMajor - 9;
}

function supportsNativeWindowsRoundedCorners(platformRelease = readPlatformRelease()): boolean {
  if (process.platform !== "win32") return false;
  const build = Number.parseInt(platformRelease.split(".")[2] ?? "", 10);
  return Number.isFinite(build) && build >= WINDOWS_11_FIRST_BUILD;
}

function readWindowState(window: BrowserWindow): DesktopWindowState {
  return {
    isMaximized: window.isMaximized(),
    isFullScreen: window.isFullScreen(),
    macOSMajorVersion: resolveMacOSMajorVersion(),
    supportsNativeRoundedCorners: supportsNativeWindowsRoundedCorners(),
  };
}

function publishWindowState(window: BrowserWindow): void {
  window.webContents.send(DesktopChannels.windowStateChanged, readWindowState(window));
}

function resolveSenderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow {
  assertTrustedRendererSender(event, isAllowedRendererNavigation);
  const window = BrowserWindow.fromWebContents(event.sender);
  if (!window) throw new Error("The IPC sender is not attached to an application window");
  return window;
}

function parseAttentionNotification(raw: unknown): AttentionNotification {
  if (!raw || typeof raw !== "object") throw new TypeError("Notification is required");
  const {
    title,
    body,
    dedupeKey,
    attentionLevel,
    targetPaneId,
    targetMonitorSessionId,
    targetRex,
    force,
  } = raw as Partial<AttentionNotification>;
  if (typeof title !== "string" || !title.trim() || title.length > 120) {
    throw new TypeError("Notification title must be 1-120 characters");
  }
  if (typeof body !== "string" || !body.trim() || body.length > 500) {
    throw new TypeError("Notification body must be 1-500 characters");
  }
  if (typeof dedupeKey !== "string" || !dedupeKey || dedupeKey.length > 200) {
    throw new TypeError("Notification dedupe key must be 1-200 characters");
  }
  if (
    attentionLevel !== 1 &&
    attentionLevel !== 2 &&
    attentionLevel !== 3 &&
    attentionLevel !== 4
  ) {
    throw new TypeError("Notification attention level must be between 1 and 4");
  }
  const validTarget = (value: unknown, max: number) =>
    typeof value === "string" && value.length > 0 && value.length <= max;
  if (targetRex !== undefined) {
    if (
      !targetRex ||
      !validTarget(targetRex.rexRunId, 120) ||
      !validTarget(targetRex.workspaceId, 120) ||
      targetPaneId !== undefined ||
      targetMonitorSessionId !== undefined
    )
      throw new TypeError("A single valid Rex notification target is required");
  } else if (targetMonitorSessionId !== undefined) {
    if (!validTarget(targetMonitorSessionId, 500) || targetPaneId !== undefined)
      throw new TypeError("A single valid notification target is required");
  } else if (!validTarget(targetPaneId, 120)) {
    throw new TypeError("Notification target pane is required");
  }
  if (force !== undefined && typeof force !== "boolean") {
    throw new TypeError("Notification force must be a boolean");
  }
  return {
    title: title.trim(),
    body: body.trim(),
    dedupeKey,
    attentionLevel,
    ...(targetRex !== undefined
      ? { targetRex: { rexRunId: targetRex.rexRunId, workspaceId: targetRex.workspaceId } }
      : targetMonitorSessionId !== undefined
        ? { targetMonitorSessionId }
        : { targetPaneId: targetPaneId! }),
    ...(force ? { force: true } : {}),
  };
}

function reserveNotification(dedupeKey: string, now = Date.now()): boolean {
  const minuteAgo = now - 60_000;
  while (notificationHistory[0] !== undefined && notificationHistory[0] < minuteAgo) {
    notificationHistory.shift();
  }
  for (const [key, timestamp] of lastNotificationByKey) {
    if (timestamp < now - NOTIFICATION_DEDUPE_MS) lastNotificationByKey.delete(key);
  }
  const previous = lastNotificationByKey.get(dedupeKey);
  if (previous !== undefined && now - previous < NOTIFICATION_DEDUPE_MS) return false;
  const recentCount = notificationHistory.filter((timestamp) => timestamp >= now - 1_000).length;
  if (
    recentCount >= NOTIFICATION_LIMIT_PER_SECOND ||
    notificationHistory.length >= NOTIFICATION_LIMIT_PER_MINUTE
  ) {
    return false;
  }
  notificationHistory.push(now);
  lastNotificationByKey.set(dedupeKey, now);
  return true;
}

function registerDesktopIpc(
  jevSettings: JevSettingsManager,
  attentionSettings: AttentionSettingsManager,
  workspaceState: WorkspaceStateManager,
  updates: UpdateManager,
): void {
  ipcMain.handle(DesktopChannels.minimize, (event) => resolveSenderWindow(event).minimize());
  ipcMain.handle(DesktopChannels.toggleMaximize, (event) => {
    const window = resolveSenderWindow(event);
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
    return readWindowState(window);
  });
  ipcMain.handle(DesktopChannels.close, (event) => resolveSenderWindow(event).close());
  ipcMain.handle(DesktopChannels.getWindowState, (event) =>
    readWindowState(resolveSenderWindow(event)),
  );
  ipcMain.handle(DesktopChannels.openExternal, async (event, rawUrl: unknown) => {
    resolveSenderWindow(event);
    if (typeof rawUrl !== "string") throw new TypeError("URL must be a string");
    const url = new URL(rawUrl);
    if (!new Set(["https:", "http:", "mailto:"]).has(url.protocol))
      throw new Error(`Unsupported external URL protocol: ${url.protocol}`);
    await shell.openExternal(url.toString());
  });
  ipcMain.handle(DesktopChannels.browserLocalPrepare, async (event, tabId, rawUrl) => {
    resolveSenderWindow(event);
    return prepareLocalBrowserUrl(event.sender.id, tabId, rawUrl);
  });
  ipcMain.handle(DesktopChannels.browserLocalResolve, (event, rawUrl) => {
    resolveSenderWindow(event);
    return resolveLocalBrowserUrl(event.sender.id, rawUrl);
  });
  ipcMain.handle(DesktopChannels.browserLocalRelease, (event, tabId) => {
    resolveSenderWindow(event);
    releaseLocalBrowserUrl(event.sender.id, tabId);
  });
  ipcMain.handle(DesktopChannels.clipboardWriteText, (event, text: unknown) => {
    resolveSenderWindow(event);
    if (typeof text !== "string") throw new TypeError("Clipboard text must be a string");
    return clipboard.writeText(text);
  });
  ipcMain.handle(DesktopChannels.showAttentionNotification, (event, raw: unknown) => {
    const window = resolveSenderWindow(event);
    const payload = parseAttentionNotification(raw);
    if ((!payload.force && window.isFocused()) || !Notification.isSupported()) return false;
    if (!reserveNotification(payload.dedupeKey)) return false;
    const notification = new Notification({
      title: payload.attentionLevel === 4 ? `CRITICAL · ${payload.title}` : payload.title,
      body: payload.body,
      icon: resolve(currentDir, "../../build/icon.png"),
      ...(payload.attentionLevel === 4 && process.platform === "linux"
        ? { urgency: "critical" as const }
        : {}),
      ...(payload.attentionLevel === 4 && ["linux", "win32"].includes(process.platform)
        ? { timeoutType: "never" as const }
        : {}),
    });
    notification.on("click", () => {
      if (window.isDestroyed()) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      window.webContents.send(
        DesktopChannels.attentionNotificationClicked,
        payload.targetRex ??
          (payload.targetMonitorSessionId !== undefined
            ? { monitorSessionId: payload.targetMonitorSessionId }
            : payload.targetPaneId),
      );
    });
    notification.show();
    return true;
  });
  ipcMain.handle(DesktopChannels.jevSettingsGet, (event) => {
    resolveSenderWindow(event);
    return jevSettings.status();
  });
  ipcMain.handle(DesktopChannels.jevSettingsSet, (event, apiKey: unknown) => {
    resolveSenderWindow(event);
    return jevSettings.setApiKey(apiKey);
  });
  ipcMain.handle(DesktopChannels.jevSettingsClear, (event) => {
    resolveSenderWindow(event);
    return jevSettings.clearApiKey();
  });
  ipcMain.handle(DesktopChannels.attentionSettingsGet, (event) => {
    resolveSenderWindow(event);
    return attentionSettings.getSettings();
  });
  ipcMain.handle(DesktopChannels.attentionSettingsSet, (event, raw: unknown) => {
    resolveSenderWindow(event);
    return attentionSettings.setSettings(raw);
  });
  app.on("before-quit", stopSessionAnalysisProcesses);
  const sessionAnalysis = new SessionAnalysisManager(app.getPath("userData"), (key) =>
    sessionHistory.analysisSource(key),
  );
  ipcMain.handle(DesktopChannels.sessionAnalysisSettingsGet, (event) => {
    resolveSenderWindow(event);
    return sessionAnalysis.getSettings();
  });
  ipcMain.handle(DesktopChannels.sessionAnalysisSettingsSet, (event, raw: unknown) => {
    resolveSenderWindow(event);
    return sessionAnalysis.setSettings(raw);
  });
  ipcMain.handle(DesktopChannels.sessionAnalysisProbe, (event, raw: unknown) => {
    resolveSenderWindow(event);
    return sessionAnalysis.probe(raw);
  });
  ipcMain.handle(DesktopChannels.sessionAnalyze, (event, key: unknown, force: unknown) => {
    resolveSenderWindow(event);
    return sessionAnalysis.analyze(key, force);
  });
  ipcMain.handle(DesktopChannels.sessionHistoryList, async (event, refresh: unknown) => {
    resolveSenderWindow(event);
    const list = await (refresh === true ? sessionHistory.refresh() : sessionHistory.list());
    return {
      ...list,
      sessions: list.sessions.map((session) => ({
        ...session,
        analysis: sessionAnalysis.get(session.key, session.updatedAt),
      })),
    };
  });
  ipcMain.handle(DesktopChannels.sessionHistoryDetail, (event, key: unknown) => {
    resolveSenderWindow(event);
    return sessionHistory.detail(key);
  });
  ipcMain.handle(DesktopChannels.monitorSnapshotGet, async (event) => {
    resolveSenderWindow(event);
    const snapshot = await monitorCollector.collect();
    const terminals = monitorTerminalsForOwner(event.sender.id);
    const rows = terminals.length ? await listProcessRows() : null;
    return {
      ...snapshot,
      sessions: snapshot.sessions.map((session) => ({
        ...session,
        paneId:
          session.status !== "Done" && rows
            ? paneForMonitorPid(session.pid, rows, terminals)
            : null,
      })),
    };
  });
  ipcMain.handle(DesktopChannels.codexbarUsageGet, (event, rawPath: unknown) => {
    resolveSenderWindow(event);
    return fetchCodexbarUsage(typeof rawPath === "string" ? rawPath : "");
  });
  ipcMain.handle(DesktopChannels.codexbarStatusGet, (event, rawPath: unknown) => {
    resolveSenderWindow(event);
    return probeCodexbarStatus(typeof rawPath === "string" ? rawPath : "");
  });
  ipcMain.handle(DesktopChannels.codexbarPathChoose, async (event) => {
    const result = await dialog.showOpenDialog(resolveSenderWindow(event), {
      title: "Choose codexbar executable",
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });
  ipcMain.handle(DesktopChannels.updateGetStatus, (event) => {
    resolveSenderWindow(event);
    return updates.getStatus();
  });
  ipcMain.handle(DesktopChannels.updateCheck, (event) => {
    resolveSenderWindow(event);
    return updates.checkForUpdates();
  });
  ipcMain.handle(DesktopChannels.updateDownload, (event) => {
    resolveSenderWindow(event);
    return updates.downloadUpdate();
  });
  ipcMain.handle(DesktopChannels.updateInstall, (event) => {
    resolveSenderWindow(event);
    return updates.installUpdate();
  });
  ipcMain.handle(DesktopChannels.appRestart, (event) => {
    resolveSenderWindow(event);
    restartApp();
  });
  ipcMain.handle(DesktopChannels.workspaceHome, async (event) => {
    resolveSenderWindow(event);
    return registerHomeWorkspace();
  });
  ipcMain.handle(DesktopChannels.workspaceStateLoad, async (event) => {
    resolveSenderWindow(event);
    return restoreWorkspaceState(workspaceState);
  });
  ipcMain.handle(DesktopChannels.workspaceStateSave, async (event, rawState: unknown) => {
    resolveSenderWindow(event);
    const snapshot: WorkspaceStateSnapshot = parseWorkspaceState(rawState);
    const home = snapshot.workspaces.find((workspace) => workspace.kind === "home");
    if (
      !home ||
      home.id !== homeWorkspaceId ||
      home.path !== (await realpath(app.getPath("home")))
    ) {
      throw new Error("Workspace state must include the registered Home workspace");
    }
    const previous = workspaceState.getState();
    for (const project of snapshot.workspaces.filter((workspace) => workspace.kind === "project")) {
      const registered = workspaces.get(project.id);
      if (registered?.kind === "project" && registered.path === project.path) continue;
      const saved = previous.workspaces.find((workspace) => workspace.id === project.id);
      if (registered || saved?.kind !== "project" || saved.path !== project.path) {
        throw new Error("Workspace state contains an unregistered Project");
      }
    }
    workspaceState.saveState(snapshot);
  });
  ipcMain.handle(
    DesktopChannels.workspaceLocate,
    async (event, rawWorkspaceId: unknown): Promise<RegisteredWorkspace | null> => {
      const window = resolveSenderWindow(event);
      if (typeof rawWorkspaceId !== "string") throw new TypeError("Workspace id must be a string");
      const saved = workspaceState
        .getState()
        .workspaces.find(
          (workspace) => workspace.id === rawWorkspaceId && workspace.kind === "project",
        );
      if (!saved) throw new Error("Saved Project was not found");
      const result = await dialog.showOpenDialog(window, {
        title: `Locate ${saved.name}`,
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const path = await realpath(result.filePaths[0]);
      if (!(await lstat(path)).isDirectory())
        throw new Error("Selected Project path is not a directory");
      if (path === (await realpath(app.getPath("home")))) {
        throw new Error("Home cannot be used as a Project folder");
      }
      const alreadyRegistered = [...workspaces.values()].some(
        (workspace) => workspace.id !== rawWorkspaceId && workspace.path === path,
      );
      const alreadySaved = workspaceState
        .getState()
        .workspaces.some(
          (workspace) =>
            workspace.id !== rawWorkspaceId &&
            workspace.kind === "project" &&
            workspace.path === path,
        );
      if (alreadyRegistered || alreadySaved)
        throw new Error("That folder is already in the Project list");
      const workspace: RegisteredWorkspace = {
        id: saved.id,
        name: basename(path) || path,
        path,
        kind: "project",
      };
      workspaces.set(workspace.id, workspace);
      workspaceState.relocateProject(workspace.id, workspace.path, workspace.name);
      return workspace;
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceChoose,
    async (event): Promise<RegisteredWorkspace | null> => {
      const result = await dialog.showOpenDialog(resolveSenderWindow(event), {
        title: "Open VINTAGE workspace",
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const path = await realpath(result.filePaths[0]);
      if (path === (await realpath(app.getPath("home")))) return registerHomeWorkspace();
      const existing = [...workspaces.values()].find((workspace) => workspace.path === path);
      if (existing) return existing;
      const workspace: RegisteredWorkspace = {
        id: randomUUID(),
        name: basename(path),
        path,
        kind: "project",
      };
      workspaces.set(workspace.id, workspace);
      return workspace;
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceListFiles,
    async (event, workspaceId: unknown, directoryPath: unknown) => {
      resolveSenderWindow(event);
      const directory = await resolveWorkspaceDirectory(workspaceId, directoryPath);
      return listWorkspaceEntries(directory, (directoryPath as string | undefined) ?? "");
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceCopyEntry,
    async (event, sourceId: unknown, source: unknown, targetId: unknown, directory: unknown) => {
      resolveSenderWindow(event);
      await copyEntry(
        registeredWorkspace(sourceId).path,
        source,
        registeredWorkspace(targetId).path,
        directory,
      );
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceCreateEntry,
    async (event, id: unknown, directory: unknown, name: unknown, kind: unknown) => {
      resolveSenderWindow(event);
      await createEntry(registeredWorkspace(id).path, directory, name, kind);
    },
  );
  ipcMain.handle(DesktopChannels.workspaceTrashEntry, async (event, id: unknown, path: unknown) => {
    resolveSenderWindow(event);
    await trashEntry(registeredWorkspace(id).path, path, (target) => shell.trashItem(target));
  });
  ipcMain.handle(
    DesktopChannels.workspaceRenameEntry,
    async (event, id: unknown, path: unknown, name: unknown) => {
      resolveSenderWindow(event);
      await renameEntry(registeredWorkspace(id).path, path, name);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceStartDrag,
    async (event, id: unknown, rawPath: unknown) => {
      resolveSenderWindow(event);
      const file = await entryText(registeredWorkspace(id).path, rawPath, "full");
      const info = await stat(file);
      if (!info.isFile() && !info.isDirectory()) throw new Error("Unsupported file type");
      // A non-empty icon is required by native drag on macOS.
      const icon = nativeImage.createFromBitmap(Buffer.alloc(32 * 32 * 4, 180), {
        width: 32,
        height: 32,
      });
      const fileIcon = await app.getFileIcon(file);
      event.sender.startDrag({ file, icon: fileIcon.isEmpty() ? icon : fileIcon });
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceCopyEntryText,
    async (event, id: unknown, path: unknown, kind: unknown) => {
      resolveSenderWindow(event);
      await clipboard.writeText(await entryText(registeredWorkspace(id).path, path, kind));
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceFileVersion,
    async (event, workspaceId: unknown, rawPath: unknown): Promise<string | null> => {
      resolveSenderWindow(event);
      try {
        const file = await resolveWorkspaceFile(workspaceId, rawPath);
        const details = await stat(file, { bigint: true });
        return `${details.ino}:${details.size}:${details.mtimeNs}:${details.ctimeNs}`;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceKanbanCopy,
    async (event, workspaceId: unknown, cardId: unknown) => {
      resolveSenderWindow(event);
      if (cardId !== undefined && (typeof cardId !== "string" || cardId.length > 128))
        throw new Error("Invalid card ID.");
      const workspace = registeredWorkspace(workspaceId);
      const dir = await kanbanDirectory(app.getPath("userData"), workspace.path);
      const snapshot = await readKanban(dir);
      const card =
        typeof cardId === "string"
          ? snapshot.board.cards.find((card) => card.id === cardId)
          : undefined;
      if (cardId !== undefined && !card)
        throw new Error("Card no longer exists. Reload the board.");
      await prepareKanbanCli(dir);
      await clipboard.writeText(kanbanInstructions(dir, workspace.path, card));
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceKanbanRead,
    async (event, workspaceId: unknown, initial: unknown) => {
      resolveSenderWindow(event);
      return readKanban(
        await kanbanDirectory(app.getPath("userData"), registeredWorkspace(workspaceId).path),
        initial,
      );
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceKanbanSave,
    async (event, workspaceId: unknown, board: unknown, expected: unknown) => {
      resolveSenderWindow(event);
      return saveKanban(
        await kanbanDirectory(app.getPath("userData"), registeredWorkspace(workspaceId).path),
        board,
        expected,
      );
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceWriteText,
    async (event, workspaceId: unknown, rawPath: unknown, content: unknown, expected: unknown) => {
      resolveSenderWindow(event);
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      await saveText(file, content, expected);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceWriteMarkdown,
    async (event, workspaceId: unknown, rawPath: unknown, content: unknown, expected: unknown) => {
      resolveSenderWindow(event);
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      await saveMarkdown(file, content, expected);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceExportNote,
    async (event, workspaceId: unknown, content: unknown) => {
      const owner = resolveSenderWindow(event);
      if (typeof content !== "string" || Buffer.byteLength(content) > maxFileBytes)
        throw new Error("Note must be at most 1 MB.");
      const root = registeredWorkspace(workspaceId).path;
      const result = await dialog.showSaveDialog(owner, {
        defaultPath: resolve(root, "notes.md"),
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (result.canceled || !result.filePath) return null;
      const parent = await realpath(dirname(result.filePath));
      const relativeParent = relative(await realpath(root), parent);
      if (isAbsolute(relativeParent) || /^\.\.(?:[\\/]|$)/u.test(relativeParent))
        throw new Error("Choose a location inside this workspace.");
      if (extname(result.filePath).toLowerCase() !== ".md") throw new Error("Choose a .md file.");
      await writeFile(resolve(parent, basename(result.filePath)), content, { flag: "wx" });
      return relative(root, result.filePath);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceReadFile,
    async (event, workspaceId: unknown, rawPath: unknown) => {
      resolveSenderWindow(event);
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      const fileHandle = await open(file, "r");
      try {
        const buffer = Buffer.alloc(maxFileBytes + 1);
        const { bytesRead } = await fileHandle.read(buffer, 0, buffer.byteLength, 0);
        const fileStat = await fileHandle.stat();
        return {
          path: rawPath as string,
          content: buffer.toString("utf8", 0, Math.min(bytesRead, maxFileBytes)),
          truncated: fileStat.size > maxFileBytes || bytesRead > maxFileBytes,
        };
      } finally {
        await fileHandle.close();
      }
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceReadImage,
    async (event, workspaceId: unknown, rawPath: unknown) => {
      resolveSenderWindow(event);
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      const mimeType = workspaceImageMimeTypes[extname(file).toLowerCase()];
      if (typeof mimeType !== "string") throw new Error("Unsupported workspace image type");
      if ((await stat(file)).size > maxWorkspaceImageBytes) {
        throw new Error("Workspace image exceeds the size limit");
      }
      const image = await readFile(file);
      if (image.byteLength > maxWorkspaceImageBytes) {
        throw new Error("Workspace image exceeds the size limit");
      }
      return `data:${mimeType};base64,${image.toString("base64")}`;
    },
  );
  ipcMain.handle(
    DesktopChannels.workspacePreviewUrl,
    async (event, workspaceId: unknown, rawPath: unknown) => {
      resolveSenderWindow(event);
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      if (extname(file).toLowerCase() === ".pdf") return pathToFileURL(file).toString();
      if (!workspacePreviewMimeTypes[extname(file).toLowerCase()]) {
        throw new Error("This file type cannot be previewed");
      }
      return workspacePreviewUrl(registeredWorkspace(workspaceId), file);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceOpenFile,
    async (event, workspaceId: unknown, rawPath: unknown) => {
      resolveSenderWindow(event);
      const file = await resolveWorkspaceFile(workspaceId, rawPath);
      const error = await shell.openPath(file);
      if (error) throw new Error(error);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceGitReview,
    async (event, workspaceId: unknown, source: unknown) => {
      resolveSenderWindow(event);
      return getWorkspaceGitReview(registeredWorkspace(workspaceId), source);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceGitReviewDiff,
    async (event, workspaceId: unknown, request: unknown) => {
      resolveSenderWindow(event);
      return getWorkspaceGitReviewDiff(registeredWorkspace(workspaceId), request);
    },
  );
  ipcMain.handle(
    DesktopChannels.workspaceGitReviewView,
    async (event, workspaceId: unknown, request: unknown) => {
      resolveSenderWindow(event);
      return getWorkspaceGitReviewView(registeredWorkspace(workspaceId), request);
    },
  );
}

async function createMainWindow(): Promise<BrowserWindow> {
  const isMac = process.platform === "darwin";
  const isWindows = process.platform === "win32";
  const isLinux = process.platform === "linux";
  const appIconPath = resolve(currentDir, "../../build/icon.png");
  const window = new BrowserWindow({
    ...appConfig.window,
    show: false,
    backgroundColor: "#00000000",
    ...(!isMac ? { icon: appIconPath } : {}),
    ...(isMac
      ? {
          titleBarStyle: "hidden" as const,
          trafficLightPosition: { x: 22, y: 23 },
          vibrancy: "under-window" as const,
          visualEffectState: "active" as const,
        }
      : {}),
    ...(isWindows
      ? {
          frame: false,
          backgroundMaterial: "acrylic" as const,
        }
      : {}),
    ...(isLinux
      ? {
          transparent: true,
          frame: false,
          hasShadow: false,
          autoHideMenuBar: true,
        }
      : {}),
    webPreferences: {
      preload: resolve(currentDir, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      // Session transitions must still be collected while minimized.
      backgroundThrottling: false,
    },
  });
  configureWebviewSecurity(window);
  window.on("maximize", () => publishWindowState(window));
  window.on("unmaximize", () => publishWindowState(window));
  window.on("enter-full-screen", () => publishWindowState(window));
  window.on("leave-full-screen", () => publishWindowState(window));
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (["https:", "http:", "mailto:"].includes(parsed.protocol)) {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Malformed URLs are dropped instead of handed to the OS.
    }
    return { action: "deny" };
  });
  // The renderer is a single-page app: block top-level navigation attempts
  // (for example an unhandled link click) away from the app's own origin.
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedRendererNavigation(url)) event.preventDefault();
  });
  if (devServerUrl) await window.loadURL(devServerUrl);
  else await window.loadFile(resolve(currentDir, "../renderer/index.html"));
  return window;
}

app.setName(appConfig.productName);
app.whenReady().then(async () => {
  registerWorkspacePreviewProtocol();
  const jevSettings = new JevSettingsManager(new JevCredentialStore(app.getPath("userData")));
  const attentionSettings = new AttentionSettingsManager(app.getPath("userData"));
  const acpSettings = new AcpSettingsManager(app.getPath("userData"));
  const workspaceState = new WorkspaceStateManager(app.getPath("userData"));
  const evaluationQueue = new JevEvaluationQueue(jevSettings.evaluator);
  jevSettings.initialize();
  attentionSettings.initialize();
  acpSettings.initialize();
  workspaceState.initialize();
  await restoreWorkspaceState(workspaceState);
  const updates = new UpdateManager();
  registerDesktopIpc(jevSettings, attentionSettings, workspaceState, updates);
  registerTerminalIpc(
    (id) => registeredWorkspace(id).path,
    evaluationQueue,
    attentionSettings,
    (event) => {
      resolveSenderWindow(event);
    },
  );
  registerAcpIpc(
    (id) => registeredWorkspace(id).path,
    acpSettings,
    attentionSettings,
    (event) => resolveSenderWindow(event),
  );
  const disposeRex = registerRexIpc(
    app.getPath("userData"),
    registeredWorkspace,
    resolveSenderWindow,
  );
  app.on("before-quit", () => {
    disposeRex();
    workspaceState.flush();
  });
  configureBrowserSession();
  configureLocalBrowserSession();
  _mainWindow = await createMainWindow();
  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) _mainWindow = await createMainWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
