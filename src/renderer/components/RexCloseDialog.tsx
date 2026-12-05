import { useEffect, useRef, useState } from "react";
import { Button } from "./Button.js";

interface RexCloseDialogProps {
  count: number;
  onCancel(): void;
  onCloseView(): void;
  onStop(): Promise<void>;
}

export function RexCloseDialog({ count, onCancel, onCloseView, onStop }: RexCloseDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const terminals = count === 1 ? "terminal" : `${count} terminals`;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function stopAndClose() {
    setBusy(true);
    setError("");
    try {
      await onStop();
      onCloseView();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Rex could not stop the terminal.");
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="rex-close-title"
      aria-describedby="rex-close-description"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-border bg-panel p-5 text-foreground shadow-lg backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <h2 id="rex-close-title" className="text-ui-xl font-semibold">
        {count === 1 ? "Close Rex terminal?" : `Close ${count} Rex terminals?`}
      </h2>
      <p id="rex-close-description" className="mt-2 text-ui-sm text-foreground-subtle">
        Keep running in the background to reconnect later. Stopping ends the running programs and
        closes the Rex {terminals}.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-ui-sm text-destructive">
          {error}
        </p>
      )}
      <footer className="mt-5 flex flex-wrap justify-end gap-2">
        <Button autoFocus variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={busy} onClick={onCloseView}>
          Keep in background
        </Button>
        <Button variant="destructive" disabled={busy} onClick={() => void stopAndClose()}>
          {busy ? "Stopping…" : count === 1 ? "Stop terminal" : "Stop terminals"}
        </Button>
      </footer>
    </dialog>
  );
}
