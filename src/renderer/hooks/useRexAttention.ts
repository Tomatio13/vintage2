import { useEffect, useRef, useState } from "react";
import { DEFAULT_ATTENTION_SETTINGS } from "../../shared/desktop.js";
import { rexLaunchLabels, type RexRun, type RexStatus, type RexUpdate } from "../../shared/rex.js";
import type { SidebarAttentionItem } from "../components/Sidebar.js";

export const rexStatusLabels: Record<RexStatus, string> = {
  pending: "Launch unconfirmed",
  running: "Running",
  waiting_permission: "Approval required",
  waiting_answer: "Waiting for an answer",
  waiting_auth: "Sign-in required",
  waiting: "Waiting for input",
  completed: "Completed",
  failed: "Failed",
  stopped: "Stopped",
  missing: "Terminal no longer exists",
  disconnected: "Rex disconnected",
};

type WorkspaceLabel = { id: string; name: string };
type Notice = { key: string; item: SidebarAttentionItem; summary: string };

function incident(run: RexRun): string {
  return `rex:${run.id}:${run.status}:${run.changedAt}`;
}

function attentionItem(
  run: RexRun,
  workspaces: WorkspaceLabel[],
): SidebarAttentionItem | undefined {
  const workspace = workspaces.find(({ id }) => id === run.workspaceId);
  if (!workspace || !(run.status.startsWith("waiting") || run.status === "failed")) return;
  return {
    paneId: `rex:${run.id}`,
    rexRunId: run.id,
    sessionId: run.id,
    paneTitle: rexLaunchLabels[run.kind],
    tabId: "",
    tabTitle: "Rex",
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    status: run.status === "failed" ? "failed" : "waiting_input",
    source: "rex",
    attentionLevel: 3,
    lastActivityAt: run.changedAt,
  };
}

export function useRexAttention(workspaces: WorkspaceLabel[], desktopNotifications: boolean) {
  const [runs, setRuns] = useState<RexRun[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dismissed, setDismissed] = useState<Record<string, string>>({});
  const [threshold, setThreshold] = useState<number>(DEFAULT_ATTENTION_SETTINGS.attentionThreshold);
  const current = useRef({ workspaces, desktopNotifications });
  const latest = useRef<RexRun[]>([]);
  current.current = { workspaces, desktopNotifications };

  useEffect(() => {
    const bridge = window.desktop;
    if (bridge?.platform !== "linux" || !bridge.onRexUpdated) return;
    let mounted = true;
    let received = false;

    const getSettings = () => bridge.getAttentionSettings().catch(() => DEFAULT_ATTENTION_SETTINGS);
    const receive = ({ runs, notify }: RexUpdate) => {
      latest.current = runs;
      setRuns(runs);
      const keys = new Set(runs.map(incident));
      setNotices((items) => items.filter((notice) => keys.has(notice.key)));
      if (!notify.length) return;
      void getSettings().then((settings) => {
        if (!mounted) return;
        setThreshold(settings.attentionThreshold);
        for (const run of runs) {
          if (!notify.includes(run.id)) continue;
          const key = incident(run);
          if (!latest.current.some((entry) => incident(entry) === key)) continue;
          const item = attentionItem(run, current.current.workspaces);
          if (!item) continue;
          const summary =
            run.exitCode === undefined
              ? rexStatusLabels[run.status]
              : `Exited with code ${run.exitCode}`;
          if (item.attentionLevel >= settings.attentionThreshold) {
            setNotices((items) =>
              [{ key, item, summary }, ...items.filter((notice) => notice.key !== key)].slice(0, 4),
            );
          }
          if (
            current.current.desktopNotifications &&
            item.attentionLevel >= settings.notificationThreshold
          ) {
            void bridge
              .showAttentionNotification({
                title: `VINTAGE · Rex · ${item.workspaceName}`.slice(0, 120),
                body: `${item.paneTitle} · ${summary}`,
                dedupeKey: key,
                attentionLevel: item.attentionLevel,
                targetRex: { workspaceId: run.workspaceId, rexRunId: run.id },
              })
              .catch(() => {});
          }
        }
      });
    };

    const off = bridge.onRexUpdated((update) => {
      received = true;
      receive(update);
    });
    void bridge
      .listRex()
      .then((update) => {
        if (mounted && !received) receive(update);
      })
      .catch(() => {});
    const refreshSettings = () => {
      void getSettings().then((settings) => {
        if (mounted) setThreshold(settings.attentionThreshold);
      });
    };
    refreshSettings();
    window.addEventListener("focus", refreshSettings);
    return () => {
      mounted = false;
      off();
      window.removeEventListener("focus", refreshSettings);
    };
  }, []);

  const items = runs.flatMap((run) => {
    if (dismissed[run.id] === incident(run)) return [];
    const item = attentionItem(run, workspaces);
    return item && item.attentionLevel >= threshold ? [item] : [];
  });

  const closeNotice = (key: string) =>
    setNotices((items) => items.filter((notice) => notice.key !== key));
  const dismiss = (runId: string) => {
    const run = latest.current.find(({ id }) => id === runId);
    if (!run) return;
    const key = incident(run);
    setDismissed((items) => ({ ...items, [runId]: key }));
    closeNotice(key);
  };
  return { runs, items, notices, dismiss, closeNotice };
}
