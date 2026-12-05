import type { DesktopBridge } from "../../shared/desktop.js";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  rexLaunchKinds,
  rexLaunchLabels,
  type RexLaunchKind,
  type RexRun,
} from "../../shared/rex.js";
import { rexStatusLabels } from "../hooks/useRexAttention.js";
import { Button } from "./Button.js";

interface RexDialogProps {
  bridge: DesktopBridge;
  workspaceId: string;
  workspaceName: string;
  runs: RexRun[];
  canLaunch: boolean;
  initialRunId?: string | undefined;
  onOpenTerminal(runId: string, kind: RexLaunchKind): void;
  onClose(): void;
}

export function RexDialog({
  bridge,
  workspaceId,
  workspaceName,
  runs,
  canLaunch,
  initialRunId,
  onOpenTerminal,
  onClose,
}: RexDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const targetedRun = useRef<HTMLLIElement>(null);
  const [kind, setKind] = useState<RexLaunchKind>("shell");
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [output, setOutput] = useState<{ id: string; text: string }>();
  const [confirmStop, setConfirmStop] = useState<string>();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const hasTarget = runs.some(({ id }) => id === initialRunId);
  useEffect(() => {
    if (hasTarget) targetedRun.current?.focus();
  }, [hasTarget, initialRunId]);

  useEffect(() => {
    let current = true;
    setBusy(true);
    void bridge
      .checkRex(workspaceId)
      .then(() => {
        if (current) setAvailable(true);
      })
      .catch((error: Error) => {
        if (current) setError(error.message);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [bridge, workspaceId]);

  async function perform(action: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Rex request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="rex-dialog-title"
      className="m-auto max-h-[80vh] w-[min(46rem,calc(100vw-2rem))] overflow-auto rounded-lg border border-border bg-panel p-5 text-foreground shadow-lg backdrop:bg-black/40"
      onClose={onClose}
    >
      <header className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 id="rex-dialog-title" className="text-ui-xl font-semibold">
            Rex terminals
          </h2>
          <p className="text-ui-sm text-foreground-subtle">{workspaceName}</p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Close Rex terminals"
          onClick={() => dialog.current?.close()}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-ui-sm" htmlFor="rex-launch-kind">
          Program
        </label>
        <select
          id="rex-launch-kind"
          className="rounded border border-input-border bg-input px-2 py-1 text-ui-sm"
          value={kind}
          onChange={(event) => setKind(event.target.value as RexLaunchKind)}
        >
          {rexLaunchKinds.map((kind) => (
            <option key={kind} value={kind}>
              {rexLaunchLabels[kind]}
            </option>
          ))}
        </select>
        <Button
          variant="primary"
          disabled={busy || !available || !canLaunch}
          onClick={() =>
            void perform(async () =>
              onOpenTerminal(await bridge.launchRex(workspaceId, kind), kind),
            )
          }
        >
          Launch in Rex
        </Button>
        {!available && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await bridge.checkRex(workspaceId);
                setAvailable(true);
              })
            }
          >
            Retry connection
          </Button>
        )}
      </div>
      {!canLaunch && (
        <p className="mt-2 text-ui-sm text-foreground-subtle">
          Close a Space before starting another Rex terminal.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 break-words text-ui-sm text-destructive">
          {error}
        </p>
      )}
      {!available && error && (
        <p className="mt-2 text-ui-sm text-foreground-subtle">
          Install Superlogical Rex and set up its personal server on this machine.
        </p>
      )}
      <ul className="mt-2 divide-y divide-border">
        {runs.map((run) => {
          const canAccess = !["pending", "stopped", "missing", "disconnected"].includes(run.status);
          return (
            <li
              key={run.id}
              className="py-3"
              tabIndex={-1}
              ref={initialRunId === run.id ? targetedRun : undefined}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-ui-sm font-medium">
                    {rexLaunchLabels[run.kind]}{" "}
                    <span className="font-mono text-ui-xs text-foreground-subtle">
                      {run.id.slice(0, 8)}
                    </span>
                  </p>
                  <p className="text-ui-sm text-foreground-subtle">
                    {rexStatusLabels[run.status]}
                    {run.exitCode === undefined ? "" : ` · exit ${run.exitCode}`}
                  </p>
                </div>
                {canAccess && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => onOpenTerminal(run.id, run.kind)}
                    >
                      Open terminal
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void perform(async () => {
                          setOutput({
                            id: run.id,
                            text: await bridge.captureRex(workspaceId, run.id),
                          });
                        })
                      }
                    >
                      Preview output
                    </Button>
                    {confirmStop === run.id ? (
                      <>
                        <Button
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setConfirmStop(undefined)}
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            void perform(async () => {
                              await bridge.stopRex(workspaceId, run.id);
                              setConfirmStop(undefined);
                            })
                          }
                        >
                          Confirm stop
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirmStop(run.id)}
                      >
                        Stop terminal
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {output?.id === run.id && (
                <pre
                  aria-label="Rex output"
                  className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background p-2 font-mono text-ui-xs"
                >
                  {output.text || "No output"}
                </pre>
              )}
            </li>
          );
        })}
      </ul>
    </dialog>
  );
}
