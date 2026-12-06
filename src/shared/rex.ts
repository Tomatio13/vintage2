export const rexLaunchKinds = ["shell", "claude", "codex", "grok", "agy", "opencode2"] as const;
export type RexLaunchKind = (typeof rexLaunchKinds)[number];

export const rexLaunchLabels: Record<RexLaunchKind, string> = {
  shell: "Shell",
  claude: "Claude Code",
  codex: "Codex",
  grok: "Grok",
  agy: "Antigravity (agy)",
  opencode2: "OpenCode (opencode2)",
};

export type RexStatus =
  | "pending"
  | "running"
  | "waiting_permission"
  | "waiting_answer"
  | "waiting_auth"
  | "waiting"
  | "completed"
  | "failed"
  | "stopped"
  | "missing"
  | "disconnected";

export interface RexRun {
  id: string;
  workspaceId: string;
  kind: RexLaunchKind;
  status: RexStatus;
  exitCode?: number;
  processPids?: number[];
  reportingPids?: number[];
  changedAt: number;
}

export interface RexUpdate {
  runs: RexRun[];
  notify: string[];
}
