import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import { checkRexTerminalHelper, registerRexTerminalIpc } from "./rexTerminal.js";
import { DesktopChannels, type RegisteredWorkspace } from "../shared/desktop.js";
import {
  rexLaunchKinds,
  rexLaunchLabels,
  type RexLaunchKind,
  type RexRun,
  type RexStatus,
  type RexUpdate,
} from "../shared/rex.js";

const exec = promisify(execFile);
const terminal = "com.superlogical.terminal";
const args = ["--autostart=false", "--timeout", "4s"];
const previewLimit = 48 * 1024;
const connectionError =
  "Could not connect to the local Rex server. Start your personal Rex server and retry.";

type StoredRun = {
  id: string;
  workspaceId: string;
  kind: RexLaunchKind;
  createdAt: number;
  sessionId?: string;
  blockId?: string;
  stopped?: boolean;
};

function isStoredRun(value: unknown): value is StoredRun {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<StoredRun>;
  return (
    typeof run.id === "string" &&
    typeof run.workspaceId === "string" &&
    rexLaunchKinds.includes(run.kind as RexLaunchKind) &&
    Number.isFinite(run.createdAt) &&
    (run.sessionId === undefined || typeof run.sessionId === "string") &&
    (run.blockId === undefined || typeof run.blockId === "string")
  );
}

type ProgramRecord = { state: string; kind?: string };
type RexProcess = {
  last_exit?: { exit_code?: number };
  child?: { pid: number };
  foreground?: { pid: number };
};
type RexEvent = {
  type: string;
  payload?: {
    session_id?: string;
    event?: { type?: string; payload?: { block_id?: string; name?: string } };
  };
};

function isMissing(error: unknown): boolean {
  const stderr = (error as { stderr?: unknown } | undefined)?.stderr;
  return typeof stderr === "string" && /code=(not_found|session_not_found)\b/.test(stderr);
}

function blockLabel(run: StoredRun): string {
  return `${rexLaunchLabels[run.kind]} · ${run.id}`;
}

function programStatus(records: ProgramRecord[]): RexStatus {
  const blocked = records.find((record) => record.state === "blocked");
  if (blocked) {
    if (blocked.kind === "permission") return "waiting_permission";
    if (blocked.kind === "question") return "waiting_answer";
    if (blocked.kind === "auth") return "waiting_auth";
    return "waiting";
  }
  if (records.some((record) => record.state === "error")) return "failed";
  if (records.some((record) => record.state === "working")) return "running";
  if (records.some((record) => record.state === "done")) return "completed";
  return "running";
}

function isAlert(status: RexStatus): boolean {
  return status === "failed" || status.startsWith("waiting");
}

function rexSettings() {
  const env = { ...process.env };
  const endpoint = env.REX_SERVER?.startsWith("unix:///") ? env.REX_SERVER : "";
  delete env.REX_SERVER;
  delete env.REX_BLOCK;
  delete env.REX_SESSION;
  delete env.REX_CLIENT;
  return { env, endpoint };
}

class RexManager {
  private readonly file: string;
  private readonly settings = rexSettings();
  private readonly runs: StoredRun[];
  private readonly visible = new Map<string, RexRun>();
  private readonly owners = new Set<WebContents>();
  private readonly launching = new Set<string>();
  private eventProcess: ChildProcess | undefined;
  private timer?: ReturnType<typeof setTimeout>;
  private refreshing = false;
  private queuedRefresh = false;
  private liveRefresh = false;
  private disposed = false;
  private healthy = false;

  constructor(
    userData: string,
    private readonly resolveWorkspace: (workspaceId: unknown) => RegisteredWorkspace,
  ) {
    this.file = join(userData, "rex-sessions.json");
    try {
      const stored = JSON.parse(readFileSync(this.file, "utf8"));
      this.runs =
        stored.version === 1 &&
        stored.endpoint === this.settings.endpoint &&
        Array.isArray(stored.runs)
          ? stored.runs.filter(isStoredRun)
          : [];
    } catch {
      this.runs = [];
    }
  }

  private save(): void {
    const temporary = `${this.file}.tmp`;
    writeFileSync(
      temporary,
      JSON.stringify({ version: 1, endpoint: this.settings.endpoint, runs: this.runs }),
      { mode: 0o600 },
    );
    renameSync(temporary, this.file);
  }

  private command(command: string[]): string[] {
    const { endpoint } = this.settings;
    return [...args, ...(endpoint ? ["-S", endpoint] : []), ...command];
  }

  private async call<T>(method: string, input = {}, sessionId?: string): Promise<T> {
    const { stdout } = await exec(
      "rex",
      this.command([
        "api",
        "call",
        ...(sessionId ? ["-s", sessionId] : []),
        method,
        JSON.stringify(input),
      ]),
      { env: this.settings.env, timeout: 6500, maxBuffer: 2 * 1024 * 1024 },
    );
    return JSON.parse(stdout) as T;
  }

  private project(id: unknown): RegisteredWorkspace {
    const workspace = this.resolveWorkspace(id);
    if (workspace.kind !== "project") throw new Error("Rex is available in regular Projects.");
    return workspace;
  }

  private subscribedRuns(): StoredRun[] {
    return this.runs.filter((run) => {
      try {
        this.project(run.workspaceId);
        return true;
      } catch {
        return false;
      }
    });
  }

  snapshot(owner?: WebContents): RexUpdate {
    if (owner && !this.owners.has(owner)) {
      this.owners.add(owner);
      owner.once("destroyed", () => this.owners.delete(owner));
      if (!this.refreshing) this.schedule(false, 0);
    }
    return {
      runs: this.subscribedRuns().map((run) => this.visible.get(run.id) ?? this.view(run)),
      notify: [],
    };
  }

  private publish(notify: string[] = []): void {
    if (this.disposed) return;
    const update = { ...this.snapshot(), notify };
    for (const owner of this.owners) {
      if (!owner.isDestroyed()) owner.send(DesktopChannels.rexUpdated, update);
    }
  }

  private view(
    run: StoredRun,
    status: RexStatus = run.stopped ? "stopped" : "pending",
    exitCode?: number,
    processPids: number[] = [],
    reportsStatus = false,
  ): RexRun {
    const previous = this.visible.get(run.id);
    const sameStatus = previous?.status === status && previous.exitCode === exitCode;
    const reportingPids = reportsStatus ? processPids : [];
    if (
      sameStatus &&
      (previous.processPids ?? []).join(",") === processPids.join(",") &&
      (previous.reportingPids ?? []).join(",") === reportingPids.join(",")
    )
      return previous;
    return {
      id: run.id,
      workspaceId: run.workspaceId,
      kind: run.kind,
      status,
      changedAt: sameStatus ? previous.changedAt : previous ? Date.now() : run.createdAt,
      ...(processPids.length ? { processPids } : {}),
      ...(reportingPids.length ? { reportingPids } : {}),
      ...(exitCode === undefined ? {} : { exitCode }),
    };
  }

  async check(workspaceId: unknown): Promise<void> {
    this.project(workspaceId);
    let version: { api_revision: number };
    try {
      version = await this.call("server.version");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error("Superlogical Rex CLI was not found on VINTAGE’s PATH.");
      }
      throw new Error(connectionError);
    }
    if (!(version.api_revision >= 31))
      throw new Error("Rex API revision 31 or newer is required. Update the personal server.");
  }

  private async sessions(): Promise<{ session_id: string; label: string }[]> {
    const response = await this.call<{ sessions: { session_id: string; label: string }[] }>(
      "session.list",
    );
    return response.sessions ?? [];
  }

  private async blocks(sessionId: string): Promise<{ block_id: string; label: string }[]> {
    const response = await this.call<{ blocks: { block_id: string; label: string }[] }>(
      "session.list_blocks",
      {},
      sessionId,
    );
    return response.blocks ?? [];
  }

  private sessionSuffix(workspaceId: string): string {
    return ` · ${createHash("sha256").update(workspaceId).digest("hex").slice(0, 16)}`;
  }

  private sessionForProject(
    sessions: Awaited<ReturnType<RexManager["sessions"]>>,
    workspaceId: string,
  ) {
    const storedIds = new Set(
      this.runs.filter((run) => run.workspaceId === workspaceId).map((run) => run.sessionId),
    );
    return (
      sessions.find((session) => storedIds.has(session.session_id)) ??
      sessions.find(
        (session) =>
          session.label?.startsWith("VINTAGE · ") &&
          session.label.endsWith(this.sessionSuffix(workspaceId)),
      )
    );
  }

  async launch(workspaceId: unknown, rawKind: unknown): Promise<string> {
    const workspace = this.project(workspaceId);
    if (!rexLaunchKinds.includes(rawKind as RexLaunchKind))
      throw new TypeError("Invalid Rex launch kind.");
    const kind = rawKind as RexLaunchKind;
    if (this.launching.has(workspace.id))
      throw new Error("Rex is already starting a terminal for this Project.");
    this.launching.add(workspace.id);
    let run: StoredRun | undefined;
    try {
      await this.check(workspace.id);
      await checkRexTerminalHelper();
      await this.localSocket();
      if (!(await stat(workspace.path)).isDirectory())
        throw new Error("Project folder is unavailable.");
      const label = `VINTAGE · ${workspace.name.slice(0, 48)}${this.sessionSuffix(workspace.id)}`;
      const sessions = await this.sessions();
      const current = this.sessionForProject(sessions, workspace.id);
      run = this.runs.find(
        (item) =>
          item.workspaceId === workspace.id && item.kind === kind && !item.blockId && !item.stopped,
      );
      if (!run) {
        run = { id: randomUUID(), workspaceId: workspace.id, kind, createdAt: Date.now() };
        this.runs.push(run);
        this.save();
      }
      const runLabel = blockLabel(run);
      const existing =
        current &&
        (await this.blocks(current.session_id)).find((block) => block.label === runLabel);
      if (existing) {
        run.sessionId = current.session_id;
        run.blockId = existing.block_id;
        this.save();
        return run.id;
      }
      const session =
        current ??
        (await this.call<{ session_id: string }>("session.create", {
          label,
          idempotency_key: label,
        }));
      run.sessionId = session.session_id;
      this.save();
      const result = await this.call<{ block_ids: string[] }>(
        "session.new_window",
        {
          window_label: rexLaunchLabels[kind],
          idempotency_key: run.id,
          layout: {
            block: {
              flavor: `${terminal}.shell`,
              label: runLabel,
              options: {
                cwd: workspace.path,
                exit: { on_completion: false },
                ...(kind === "shell" ? {} : { command: [kind], interactive: true }),
              },
            },
          },
        },
        run.sessionId,
      );
      if (!result.block_ids?.[0]) throw new Error("Rex returned no terminal block.");
      run.blockId = result.block_ids[0];
      this.save();
      return run.id;
    } catch (error) {
      if (!run) throw error;
      throw new Error("Rex did not confirm the launch. Retry the same launch to reconcile it.");
    } finally {
      this.launching.delete(workspace.id);
      if (run) {
        if (!this.visible.has(run.id)) this.visible.set(run.id, this.view(run));
        this.publish();
        this.schedule(Boolean(run.blockId), 0);
      }
    }
  }

  private requireRun(
    workspaceId: unknown,
    runId: unknown,
  ): StoredRun & { sessionId: string; blockId: string } {
    const workspace = this.project(workspaceId);
    const run = this.runs.find((item) => item.workspaceId === workspace.id && item.id === runId);
    if (!run?.sessionId || !run.blockId || run.stopped)
      throw new Error("Rex terminal is unavailable.");
    return { ...run, sessionId: run.sessionId, blockId: run.blockId };
  }

  async attachmentTarget(workspaceId: unknown, runId: unknown) {
    const workspace = this.project(workspaceId);
    const saved = this.runs.find((item) => item.workspaceId === workspace.id && item.id === runId);
    if (saved && !saved.stopped && !saved.blockId) {
      const session = this.sessionForProject(await this.sessions(), workspace.id);
      const block =
        session &&
        (await this.blocks(session.session_id)).find((item) => item.label === blockLabel(saved));
      if (block && !saved.stopped) {
        saved.sessionId = session.session_id;
        saved.blockId = block.block_id;
        this.save();
      }
    }
    const { sessionId, blockId } = this.requireRun(workspaceId, runId);
    return { sessionId, blockId, socket: await this.localSocket() };
  }

  private async localSocket(): Promise<string> {
    const { stdout } = await exec("rex", this.command(["server", "status", "--json"]), {
      env: this.settings.env,
      timeout: 6500,
      maxBuffer: 1024 * 1024,
    });
    const endpoint: unknown = JSON.parse(stdout).endpoint;
    if (typeof endpoint !== "string" || !endpoint.startsWith("unix:///")) {
      throw new Error("Only a local Rex Unix socket is supported.");
    }
    return decodeURIComponent(new URL(endpoint).pathname);
  }

  capture(workspaceId: unknown, runId: unknown): Promise<string> {
    const run = this.requireRun(workspaceId, runId);
    return new Promise((resolve, reject) => {
      const child = spawn(
        "rex",
        this.command(["capture", "-s", run.sessionId, "-b", run.blockId, "--trim"]),
        {
          env: this.settings.env,
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 6500,
        },
      );
      let tail = "";
      child.stdout.setEncoding("utf8").on("data", (data: string) => {
        tail = (tail + data).slice(-previewLimit);
      });
      child.once("error", () => reject(new Error("Rex output could not be read.")));
      child.once("close", (code) =>
        code === 0 ? resolve(tail) : reject(new Error("Rex output could not be read.")),
      );
    });
  }

  async stop(workspaceId: unknown, runId: unknown): Promise<void> {
    const workspace = this.project(workspaceId);
    const stored = this.runs.find((item) => item.workspaceId === workspace.id && item.id === runId);
    if (stored?.stopped) return;
    if (!stored?.sessionId || !stored.blockId) throw new Error("Rex terminal is unavailable.");
    try {
      await this.call("block.close", { block_id: stored.blockId }, stored.sessionId);
    } catch (error) {
      if (!isMissing(error)) {
        throw new Error(
          "Rex did not confirm that the terminal closed. Check its status and retry.",
        );
      }
    }
    stored.stopped = true;
    this.save();
    this.visible.set(stored.id, this.view(stored, "stopped"));
    this.publish();
  }

  private schedule(live: boolean, delay = 100): void {
    if (this.disposed || this.owners.size === 0) return;
    this.liveRefresh ||= live;
    if (this.refreshing) {
      this.queuedRefresh = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const report = this.liveRefresh;
      this.liveRefresh = false;
      void this.refresh(report);
    }, delay);
  }

  private watch(): void {
    if (this.eventProcess || this.disposed) return;
    const child = spawn("rex", this.command(["events", "--all", "--json"]), {
      env: this.settings.env,
      stdio: ["ignore", "pipe", "ignore"],
    });
    this.eventProcess = child;
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      let event: RexEvent;
      try {
        event = JSON.parse(line) as RexEvent;
      } catch {
        return;
      }
      const sessionId = event.payload?.session_id;
      if (!sessionId || !this.runs.some((run) => run.sessionId === sessionId && !run.stopped))
        return;
      const name = event.payload?.event?.payload?.name;
      if (
        event.type === "session_destroyed" ||
        event.payload?.event?.type === "block_closed" ||
        name === "program_status_changed" ||
        name === "program_status_removed" ||
        name === "child_exited"
      ) {
        this.schedule(this.healthy);
      }
    });
    child.once("error", () => {});
    child.once("close", () => {
      this.eventProcess = undefined;
      this.healthy = false;
      this.schedule(false, 1500);
    });
  }

  private async refresh(live: boolean): Promise<void> {
    const runs = this.subscribedRuns().filter(
      (run) => !run.stopped && !this.launching.has(run.workspaceId),
    );
    if (runs.length === 0) {
      this.eventProcess?.kill();
      this.publish();
      return;
    }
    this.refreshing = true;
    const notify: string[] = [];
    try {
      const sessions = await this.sessions();
      this.watch();
      const blocksBySession = new Map<string, Awaited<ReturnType<RexManager["blocks"]>>>();
      for (const run of runs) {
        if (this.disposed || run.stopped || this.launching.has(run.workspaceId)) continue;
        const session = run.sessionId
          ? sessions.find((item) => item.session_id === run.sessionId)
          : this.sessionForProject(sessions, run.workspaceId);
        if (!session) {
          this.visible.set(run.id, this.view(run, run.blockId ? "missing" : "pending"));
          continue;
        }
        let blocks = blocksBySession.get(session.session_id);
        if (!blocks) {
          try {
            blocks = await this.blocks(session.session_id);
          } catch (error) {
            if (!isMissing(error)) throw error;
            blocks = [];
          }
          blocksBySession.set(session.session_id, blocks);
        }
        const block = blocks.find((item) =>
          run.blockId ? item.block_id === run.blockId : item.label === blockLabel(run),
        );
        if (!block) {
          this.visible.set(run.id, this.view(run, run.blockId ? "missing" : "pending"));
          continue;
        }
        if (!run.blockId) {
          run.blockId = block.block_id;
          run.sessionId = session.session_id;
          this.save();
        }
        let status: { records: ProgramRecord[] };
        let process: RexProcess;
        try {
          [status, process] = await Promise.all([
            this.call<{ records: ProgramRecord[] }>(
              `${terminal}.program_status`,
              { block_id: block.block_id },
              session.session_id,
            ),
            this.call<RexProcess>(
              `${terminal}.process`,
              { block_id: block.block_id },
              session.session_id,
            ),
          ]);
        } catch (error) {
          if (!isMissing(error)) throw error;
          if (!run.stopped) this.visible.set(run.id, this.view(run, "missing"));
          continue;
        }
        if (run.stopped || this.launching.has(run.workspaceId)) continue;
        const exitCode = process.last_exit?.exit_code;
        const records = status.records ?? [];
        const processPids =
          exitCode === undefined
            ? [process.child?.pid, process.foreground?.pid].filter(
                (pid): pid is number => typeof pid === "number",
              )
            : [];
        const previous = this.visible.get(run.id);
        const next = this.view(
          run,
          exitCode === undefined ? programStatus(records) : exitCode === 0 ? "completed" : "failed",
          exitCode,
          processPids,
          records.length > 0,
        );
        if (
          (live || this.healthy) &&
          previous &&
          previous.status !== "disconnected" &&
          (!isAlert(previous.status) ||
            (previous.status === "failed") !== (next.status === "failed")) &&
          isAlert(next.status)
        )
          notify.push(run.id);
        this.visible.set(run.id, next);
      }
      this.healthy = true;
    } catch {
      this.healthy = false;
      for (const run of runs) {
        if (!run.stopped && run.blockId) this.visible.set(run.id, this.view(run, "disconnected"));
      }
    } finally {
      this.refreshing = false;
      this.publish(notify);
      const queued = this.queuedRefresh;
      this.queuedRefresh = false;
      this.schedule(false, queued ? 0 : 10_000);
    }
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.eventProcess?.kill();
  }
}

export function registerRexIpc(
  userData: string,
  workspace: (id: unknown) => RegisteredWorkspace,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
): () => void {
  const rex = new RexManager(userData, workspace);
  ipcMain.handle(DesktopChannels.rexList, (event) => {
    assertTrustedSender(event);
    return process.platform === "linux" ? rex.snapshot(event.sender) : { runs: [], notify: [] };
  });
  const handlers = [
    [DesktopChannels.rexCheck, (workspaceId: unknown) => rex.check(workspaceId)],
    [
      DesktopChannels.rexLaunch,
      (workspaceId: unknown, kind: unknown) => rex.launch(workspaceId, kind),
    ],
    [
      DesktopChannels.rexCapture,
      (workspaceId: unknown, id: unknown) => rex.capture(workspaceId, id),
    ],
    [DesktopChannels.rexStop, (workspaceId: unknown, id: unknown) => rex.stop(workspaceId, id)],
  ] as const;
  for (const [channel, action] of handlers) {
    ipcMain.handle(channel, (event, workspaceId: unknown, argument: unknown) => {
      assertTrustedSender(event);
      if (process.platform !== "linux") throw new Error("Rex integration is available on Linux.");
      return action(workspaceId, argument);
    });
  }
  const disposeTerminals = registerRexTerminalIpc(
    (workspaceId, runId) => rex.attachmentTarget(workspaceId, runId),
    assertTrustedSender,
  );
  return () => {
    disposeTerminals();
    rex.dispose();
  };
}
