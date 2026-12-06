import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { _electron as electron } from "playwright-core";

const root = mkdtempSync(join(tmpdir(), "vintage-rex-smoke-"));
const profile = join(root, "profile");
const bin = join(root, "bin");
const path = join(root, "project");
const workspaceId = "rex-smoke-project";
const endpoint = `unix://${join(root, "rex.sock")}`;
const binary = process.env.VINTAGE_TEST_REX_BINARY ?? "rex";
const env = {
  ...process.env,
  PATH: [bin, ...(binary === "rex" ? [] : [dirname(resolve(binary))]), process.env.PATH].join(":"),
  REX_SERVER: endpoint,
  XDG_CONFIG_HOME: join(root, "config"),
  XDG_STATE_HOME: join(root, "state"),
  XDG_CACHE_HOME: join(root, "cache"),
};
mkdirSync(profile);
mkdirSync(bin);
writeFileSync(
  join(bin, "agy"),
  String.raw`#!/bin/sh
printf '\033]7501;state=blocked:kind=permission:app=vintage-test\033\\'
read -r answer
exit 0
`,
  { mode: 0o755 },
);
mkdirSync(path);
mkdirSync(env.XDG_CONFIG_HOME);
mkdirSync(env.XDG_STATE_HOME);
mkdirSync(env.XDG_CACHE_HOME);
writeFileSync(
  join(profile, "workspace-state.json"),
  JSON.stringify({
    version: 1,
    activeWorkspaceId: workspaceId,
    workspaces: [
      { id: workspaceId, name: "Rex smoke", path, kind: "project", activeTabId: "", tabs: [] },
    ],
  }),
);
const server = spawn(
  binary,
  ["server", "run", "--listen", endpoint, "--state-dir", env.XDG_STATE_HOME],
  {
    env,
    stdio: ["ignore", "ignore", "pipe"],
  },
);
let serverLog = "";
server.stderr.on("data", (chunk) => {
  serverLog += chunk;
});
server.on("error", (error) => {
  serverLog += error.message;
});

function cli(...args) {
  return execFileSync(binary, ["--autostart=false", "--timeout", "1s", "-S", endpoint, ...args], {
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function openRex(window) {
  await window.getByRole("button", { name: "New Rex", exact: true }).click();
  return window.getByRole("dialog", { name: "Rex terminals" });
}

let app;
const launch = () =>
  electron.launch({
    args: ["--no-sandbox", `--user-data-dir=${profile}`, resolve("dist/main/index.js")],
    env,
  });

try {
  let connected = false;
  for (let attempt = 0; attempt < 30 && !connected; attempt++) {
    try {
      cli("api", "call", "server.version");
      connected = true;
    } catch {
      await delay(100);
    }
  }
  assert.ok(connected, `Isolated Rex server did not start: ${serverLog}`);
  app = await launch();
  let window = await app.firstWindow();
  const newSpace = window.getByRole("button", { name: "New space", exact: true }).first();
  assert.equal(
    await newSpace.evaluate((button) => button.nextElementSibling?.textContent?.trim()),
    "New Rex",
  );
  await window.getByRole("button", { name: "Rex smoke", exact: true }).hover();
  await window.getByRole("button", { name: "Actions for Rex smoke" }).click();
  const menu = window.getByRole("menu", { name: "Actions for Rex smoke" });
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["Remove"]);
  await window.keyboard.press("Escape");
  let dialog = await openRex(window);
  const programs = dialog.getByLabel("Program");
  await programs.getByRole("option", { name: "Grok", exact: true }).waitFor({ state: "attached" });
  await programs
    .getByRole("option", { name: "Antigravity (agy)", exact: true })
    .waitFor({ state: "attached" });
  await programs
    .getByRole("option", { name: "OpenCode (opencode2)", exact: true })
    .waitFor({ state: "attached" });
  await dialog.getByRole("button", { name: "Launch in Rex" }).click();
  let panel = window.getByRole("region", { name: "Rex · Shell" });
  await panel.getByText("Attached", { exact: true }).waitFor();
  const rexRow = window.locator("aside").getByRole("button", { name: "Rex", exact: true });
  assert.equal(await rexRow.innerText(), "Rex");
  assert.equal(await rexRow.getAttribute("aria-pressed"), "true");
  const terminal = panel.locator(".xterm-helper-textarea");
  await terminal.focus();
  await window.keyboard.insertText("printf 'REX-INPUT-%s\\n' '日本語'");
  await window.keyboard.press("Enter");
  await panel.locator(".xterm-rows").getByText("REX-INPUT-日本語", { exact: false }).waitFor();

  const rows = panel.locator(".xterm-rows");
  await window.evaluate(() => {
    document.documentElement.style.setProperty("--color-terminal-foreground", "#123456");
    window.dispatchEvent(new Event("vintage-theme-changed"));
  });
  await window.waitForFunction(() => {
    const rows = document.querySelector('[data-pane-kind="rex"] .xterm-rows');
    return rows && getComputedStyle(rows).color === "rgb(18, 52, 86)";
  });
  await window.getByRole("button", { name: "Open settings", exact: true }).click();
  await window.getByRole("button", { name: "Appearance", exact: true }).click();
  const png = await window.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 4;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffdd00";
    context.fillRect(0, 0, 4, 4);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await window.getByLabel("Workspace background image").setInputFiles({
    name: "rex-wallpaper.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await window.locator("[data-workspace-wallpaper] img").first().waitFor({ state: "attached" });
  assert.ok(
    await rows.evaluate((element) => {
      const viewport = element.closest(".xterm").querySelector(".xterm-viewport");
      return (
        getComputedStyle(viewport).backgroundColor === "rgba(0, 0, 0, 0)" &&
        !Array.from(element.querySelectorAll("span")).some(
          (cell) => cell.style.backgroundColor === "rgb(0, 0, 0)",
        )
      );
    }),
  );
  await window.getByRole("button", { name: "Remove image", exact: true }).click();
  await window.keyboard.press("Escape");

  const {
    runs: [run],
  } = JSON.parse(readFileSync(join(profile, "rex-sessions.json"), "utf8"));
  assert.equal(run.kind, "shell");
  const send = (value) => cli("send", "-s", run.sessionId, "-b", run.blockId, value);
  const submit = (command) => {
    send(command);
    cli("send-key", "-s", run.sessionId, "-b", run.blockId, "enter");
  };
  const processInfo = () =>
    JSON.parse(
      cli(
        "api",
        "call",
        "-s",
        run.sessionId,
        "com.superlogical.terminal.process",
        JSON.stringify({ block_id: run.blockId }),
      ),
    );
  const pid = processInfo().child.pid;
  assert.equal(processInfo().child.cwd, path);

  const pane = window.locator('[data-pane-kind="rex"]');
  let closeRex = window.getByRole("dialog", { name: "Close Rex terminal?" });
  const closePane = pane.getByRole("button", { name: "Close Rex · Shell" });
  await closePane.click();
  await closeRex.getByRole("button", { name: "Cancel", exact: true }).click();
  await panel.getByText("Attached", { exact: true }).waitFor();
  assert.equal(processInfo().child.pid, pid);
  await closePane.click();
  await closeRex.getByRole("button", { name: "Keep in background" }).click();
  await panel.waitFor({ state: "hidden" });
  assert.equal(processInfo().child.pid, pid);
  dialog = await openRex(window);
  await dialog.getByRole("button", { name: "Open terminal", exact: true }).click();
  await panel.getByText("Attached", { exact: true }).waitFor();
  await panel.locator(".xterm-rows").getByText("REX-INPUT-日本語", { exact: false }).waitFor();

  submit(String.raw`printf '\033[?1049h\033[HREX-ALT-%s' screen; sleep 300`);
  await panel.locator(".xterm-rows").getByText("REX-ALT-screen", { exact: false }).waitFor();
  await terminal.focus();
  await window.keyboard.press("Control+c");
  submit(String.raw`printf '\033[?1049l'`);
  await panel.locator(".xterm-rows").getByText("REX-INPUT-日本語", { exact: false }).waitFor();

  const sidebarHeadings = window.locator("aside").getByText(/^(Local|Projects)$/);
  const headingPositions = () =>
    sidebarHeadings.evaluateAll((headings) =>
      headings.map((heading) => [heading.textContent, heading.getBoundingClientRect().top]),
    );
  const beforeAttention = await headingPositions();
  assert.deepEqual(
    beforeAttention.map(([name]) => name),
    ["Local", "Projects"],
  );
  submit(
    String.raw`printf '\033]7501;state=blocked:kind=permission:app=vintage-test\033\\'; sleep 300`,
  );
  const projectAttention = window.getByLabel("1 items need attention");
  await projectAttention.waitFor();
  assert.deepEqual(await headingPositions(), beforeAttention);
  const toasts = window.getByLabel("Attention notifications");
  await toasts.getByRole("button", { name: "Open Rex terminal" }).click();
  await panel.getByText("Attached", { exact: true }).waitFor();
  await terminal.focus();
  await window.keyboard.press("Control+c");
  submit(String.raw`printf '\033]7501;state=clear:app=vintage-test\033\\'`);
  await projectAttention.waitFor({ state: "hidden" });
  assert.deepEqual(await headingPositions(), beforeAttention);

  const stateFile = join(profile, "rex-sessions.json");
  submit("sleep 3; printf 'REX-%s\\n' survived");
  await app.close();
  app = undefined;
  // Reproduce an interrupted launch whose block exists but whose response was never persisted.
  const saved = JSON.parse(readFileSync(stateFile, "utf8"));
  delete saved.runs[0].blockId;
  writeFileSync(stateFile, JSON.stringify(saved));
  await delay(3300);
  assert.equal(processInfo().child.pid, pid);
  app = await launch();
  window = await app.firstWindow();
  closeRex = window.getByRole("dialog", { name: "Close Rex terminal?" });
  panel = window.getByRole("region", { name: "Rex · Shell" });
  await panel.getByText("Attached", { exact: true }).waitFor();
  await panel.locator(".xterm-rows").getByText("REX-survived", { exact: false }).waitFor();
  dialog = await openRex(window);
  await dialog.getByRole("button", { name: "Preview output" }).click();
  const recovered = JSON.parse(readFileSync(stateFile, "utf8")).runs;
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].blockId, run.blockId);
  await dialog.getByLabel("Rex output").getByText("REX-survived", { exact: false }).waitFor();
  await dialog.getByRole("button", { name: "Close Rex terminals" }).click();
  await window.getByRole("button", { name: "Close Rex · Shell tab" }).click();
  await closeRex.getByRole("button", { name: "Stop terminal", exact: true }).click();
  await panel.waitFor({ state: "hidden" });
  assert.throws(() => processInfo(), /not_found/);
  dialog = await openRex(window);
  await dialog.getByText("Stopped", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Launch in Rex" }).click();
  await window
    .getByRole("region", { name: "Rex · Shell" })
    .filter({ visible: true })
    .getByText("Attached", { exact: true })
    .waitFor();
  dialog = await openRex(window);
  await dialog.getByLabel("Program").selectOption("agy");
  await dialog.getByRole("button", { name: "Launch in Rex" }).click();
  const agentRow = window
    .locator("aside")
    .getByRole("button", { name: "Rex", exact: true, pressed: true });
  await agentRow.getByText("AG", { exact: true }).waitFor();
  await agentRow.getByRole("img", { name: "Agent status: Input needed" }).waitFor();
  const agentPanel = window.getByRole("region", { name: "Rex · Antigravity (agy)" });
  await agentPanel.getByText("Attached", { exact: true }).waitFor();
  await agentPanel.locator(".xterm-helper-textarea").focus();
  await window.keyboard.press("Enter");
  await agentRow.getByRole("img", { name: "Agent status: Completed" }).waitFor();
  await window.getByRole("button", { name: "Close Rex · Antigravity (agy) tab" }).click();
  await closeRex.getByRole("button", { name: "Stop terminal", exact: true }).click();
  await agentPanel.waitFor({ state: "hidden" });
  dialog = await openRex(window);
  const exited = once(server, "exit");
  server.kill();
  await exited;
  await dialog.getByText("Rex disconnected", { exact: true }).waitFor();
  await dialog
    .getByRole("listitem")
    .filter({ hasText: "Antigravity (agy)" })
    .getByText("Stopped", { exact: true })
    .waitFor();
  await dialog.getByRole("button", { name: "Close Rex terminals" }).click();
  await window.getByRole("button", { name: "Close Rex · Shell tab" }).click();
  await closeRex.getByRole("button", { name: "Stop terminal", exact: true }).click();
  await closeRex
    .getByRole("alert")
    .getByText(/did not confirm/)
    .waitFor();
  await closeRex.getByRole("button", { name: "Cancel", exact: true }).click();
  await panel.getByText("Detached", { exact: true }).waitFor();

  console.log(
    "Rex smoke passed: interactive input, alternate screen, detach, Attention, restart, output, stop, and disconnect.",
  );
} finally {
  await app?.close();
  if (server.pid && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  rmSync(root, { recursive: true, force: true });
}
