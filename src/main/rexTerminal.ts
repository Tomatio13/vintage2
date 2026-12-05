import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { app, ipcMain, type IpcMainInvokeEvent } from "electron";
import { spawn, type IPty } from "node-pty";
import { DesktopChannels } from "../shared/desktop.js";

const exec = promisify(execFile);

type Target = { socket: string; sessionId: string; blockId: string };
type Attachment = { process?: IPty; dispose(): void };

function readSize(raw: unknown): { cols: number; rows: number } {
  const { cols, rows } = (raw ?? {}) as { cols?: number; rows?: number };
  if (
    typeof cols !== "number" ||
    !Number.isInteger(cols) ||
    cols < 1 ||
    cols > 500 ||
    typeof rows !== "number" ||
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > 500
  )
    throw new TypeError("Invalid Rex terminal dimensions.");
  return { cols, rows };
}

async function findHelper(): Promise<string> {
  const candidates = [
    ...(!app.isPackaged
      ? [fileURLToPath(new URL("../../node_modules/.bin/rex-attach", import.meta.url))]
      : []),
    join(app.getPath("home"), ".local", "bin", "rex-attach"),
    ...(process.env.PATH ?? "")
      .split(delimiter)
      .filter((path) => path.startsWith("/"))
      .map((path) => join(path, "rex-attach")),
  ];
  for (const file of candidates) {
    try {
      await access(file, constants.X_OK);
      return file;
    } catch {
      continue;
    }
  }
  throw new Error("Install rex-attach on VINTAGE’s PATH to open an interactive Rex terminal.");
}

export async function checkRexTerminalHelper(): Promise<void> {
  const helper = await findHelper();
  try {
    await exec(helper, ["--version"], { timeout: 3000, maxBuffer: 16 * 1024 });
  } catch {
    throw new Error("rex-attach could not run. Check that it is installed for this system.");
  }
}

export function registerRexTerminalIpc(
  target: (workspaceId: unknown, runId: unknown) => Promise<Target>,
  assertTrustedSender: (event: IpcMainInvokeEvent) => void,
): () => void {
  const attachments = new Map<string, Attachment>();
  const key = (event: IpcMainInvokeEvent, id: unknown) => {
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id))
      throw new TypeError("Invalid Rex attachment ID.");
    return `${event.sender.id}:${id}`;
  };

  ipcMain.handle(
    DesktopChannels.rexAttach,
    async (event, workspaceId: unknown, runId: unknown, id: unknown, rawSize: unknown) => {
      assertTrustedSender(event);
      if (process.platform !== "linux") throw new Error("Rex terminals are available on Linux.");
      const handle = key(event, id);
      const size = readSize(rawSize);
      if (attachments.has(handle)) throw new Error("Rex terminal is already attached.");
      const owner = event.sender;
      const detach = () => attachment.dispose();
      const navigate = (
        _event: unknown,
        _url: string,
        _isInPlace: boolean,
        isMainFrame: boolean,
      ) => {
        if (isMainFrame) detach();
      };
      let buffer = "";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        if (buffer && !owner.isDestroyed())
          owner.send(DesktopChannels.rexOutput, { attachmentId: id, data: buffer });
        buffer = "";
      };
      const attachment: Attachment = {
        dispose: () => {
          if (attachments.get(handle) !== attachment) return;
          attachments.delete(handle);
          owner.removeListener("destroyed", detach);
          owner.removeListener("render-process-gone", detach);
          owner.removeListener("did-start-navigation", navigate);
          clearTimeout(timer);
          attachment.process?.kill();
        },
      };
      attachments.set(handle, attachment);
      owner.once("destroyed", detach);
      owner.once("render-process-gone", detach);
      owner.on("did-start-navigation", navigate);
      try {
        const [helper, { socket, sessionId, blockId }] = await Promise.all([
          findHelper(),
          target(workspaceId, runId),
        ]);
        if (attachments.get(handle) !== attachment || owner.isDestroyed()) return;
        const pty = spawn(
          helper,
          [
            "--socket",
            socket,
            "--session",
            sessionId,
            "--block",
            blockId,
            "--no-inherit-theme",
            "--images",
            "off",
          ],
          { ...size, name: "xterm-256color" },
        );
        attachment.process = pty;
        pty.onData((data) => {
          if (attachments.get(handle) !== attachment) return;
          buffer += data;
          if (buffer.length >= 32 * 1024) flush();
          else timer ??= setTimeout(flush, 8);
        });
        pty.onExit(({ exitCode }) => {
          if (attachments.get(handle) !== attachment) return;
          flush();
          if (!owner.isDestroyed())
            owner.send(DesktopChannels.rexOutput, { attachmentId: id, exitCode });
          delete attachment.process;
          attachment.dispose();
        });
      } catch (error) {
        attachment.dispose();
        if (error instanceof Error) throw error;
        throw new Error("Could not attach to the Rex terminal.");
      }
    },
  );
  ipcMain.handle(DesktopChannels.rexDetach, (event, id: unknown) => {
    assertTrustedSender(event);
    attachments.get(key(event, id))?.dispose();
  });
  ipcMain.handle(DesktopChannels.rexWrite, (event, id: unknown, data: unknown) => {
    assertTrustedSender(event);
    if (typeof data !== "string" || data.length > 1024 * 1024)
      throw new TypeError("Invalid Rex terminal input.");
    attachments.get(key(event, id))?.process?.write(data);
  });
  ipcMain.handle(DesktopChannels.rexResize, (event, id: unknown, rawSize: unknown) => {
    assertTrustedSender(event);
    const { cols, rows } = readSize(rawSize);
    attachments.get(key(event, id))?.process?.resize(cols, rows);
  });
  return () => {
    for (const attachment of attachments.values()) attachment.dispose();
  };
}
