import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "react";
import { createRexTerminalColors } from "../lib/rexTerminalColors.js";
import { useWorkspaceWallpaper } from "../lib/workspaceWallpaper.js";
import { resolveTerminalTheme } from "../lib/terminalTheme.js";
import { useUiStore } from "../store/uiStore.js";
import { Button } from "./Button.js";

interface RexTerminalPanelProps {
  workspaceId: string;
  runId: string;
  title: string;
  active: boolean;
  visible: boolean;
}

export function RexTerminalPanel({
  workspaceId,
  runId,
  title,
  active,
  visible,
}: RexTerminalPanelProps) {
  const host = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [opened, setOpened] = useState(visible);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<"attaching" | "attached" | "detached">("attaching");
  const [error, setError] = useState("");
  const fontFamily = useUiStore((state) => state.terminalFontFamily);
  const fontSize = useUiStore((state) => state.terminalFontSize);
  const wallpaperEnabled = Boolean(useWorkspaceWallpaper());
  const fitRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    if (visible) setOpened(true);
  }, [visible]);

  useEffect(() => {
    const bridge = window.desktop;
    const element = host.current;
    if (!opened || !element || !bridge?.attachRex) return;
    const attachmentId = crypto.randomUUID();
    const terminal = new Terminal({
      disableStdin: true,
      cursorBlink: true,
      allowProposedApi: true,
      allowTransparency: true,
    });
    const fit = new FitAddon();
    const translateColors = createRexTerminalColors();
    let disposed = false;
    let attached = false;
    let exited = false;
    terminalRef.current = terminal;
    fitRef.current = fit;
    terminal.loadAddon(fit);
    terminal.loadAddon(new Unicode11Addon());
    terminal.unicode.activeVersion = "11";
    terminal.open(element);
    fit.fit();
    setStatus("attaching");
    setError("");

    const onError = (error: unknown) => {
      if (disposed) return;
      attached = false;
      terminal.options.disableStdin = true;
      setStatus("detached");
      setError(error instanceof Error ? error.message : String(error));
    };
    const off = bridge.onRexOutput((event) => {
      if (event.attachmentId !== attachmentId) return;
      if (event.data) terminal.write(translateColors(event.data));
      if (event.exitCode !== undefined) {
        terminal.write(translateColors("", true));
        exited = true;
        attached = false;
        terminal.options.disableStdin = true;
        setStatus("detached");
        if (event.exitCode)
          setError("Rex attachment exited. The terminal output may contain details.");
      }
    });
    const input = terminal.onData((data) => {
      if (attached) void bridge.writeRex(attachmentId, data).catch(onError);
    });
    const size = () => ({ cols: Math.min(500, terminal.cols), rows: Math.min(500, terminal.rows) });
    const resized = terminal.onResize(() => {
      if (attached) void bridge.resizeRex(attachmentId, size()).catch(onError);
    });
    const observer = new ResizeObserver(() => {
      if (visibleRef.current && element.clientWidth > 0 && element.clientHeight > 0) fit.fit();
    });
    observer.observe(element);

    void bridge
      .attachRex(workspaceId, runId, attachmentId, size())
      .then(() => {
        if (disposed || exited) return;
        attached = true;
        terminal.options.disableStdin = false;
        setStatus("attached");
        return bridge.resizeRex(attachmentId, size());
      })
      .catch(onError);

    return () => {
      disposed = true;
      off();
      observer.disconnect();
      input.dispose();
      resized.dispose();
      terminal.dispose();
      terminalRef.current = null;
      fitRef.current = null;
      void bridge.detachRex(attachmentId).catch(() => {});
    };
  }, [attempt, opened, runId, workspaceId]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;
    terminal.options.fontFamily = fontFamily;
    terminal.options.fontSize = fontSize;
    if (visible) fitRef.current?.fit();
  }, [attempt, opened, fontFamily, fontSize, visible]);

  useEffect(() => {
    const update = () => {
      const terminal = terminalRef.current;
      if (terminal) terminal.options.theme = resolveTerminalTheme(wallpaperEnabled);
    };
    update();
    window.addEventListener("vintage-theme-changed", update);
    return () => window.removeEventListener("vintage-theme-changed", update);
  }, [attempt, opened, wallpaperEnabled]);

  useEffect(() => {
    if (active && status === "attached") terminalRef.current?.focus();
  }, [active, status]);

  return (
    <section
      data-wallpaper-terminal
      className="flex min-h-0 flex-1 flex-col bg-terminal"
      aria-label={title}
    >
      <header className="flex min-h-7 items-center gap-2 px-2 pr-9 text-ui-sm">
        <span className="min-w-0 truncate font-medium">{title}</span>
        <span className="text-ui-xs text-foreground-subtle" role="status">
          {status === "attaching" ? "Connecting…" : status === "attached" ? "Attached" : "Detached"}
        </span>
        {status === "detached" && (
          <Button variant="ghost" size="compact" onClick={() => retry((value) => value + 1)}>
            Reconnect
          </Button>
        )}
      </header>
      {error && (
        <p className="px-2 text-ui-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <div ref={host} className="relative min-h-0 flex-1 overflow-hidden px-1" />
    </section>
  );
}
