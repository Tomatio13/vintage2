// rex-attach's ANSI renderer emits resolved RGB colors, even for default cells.
// A full repaint prefixes its default foreground/background pair with this SGR
// immediately before Erase Display. Translate matching colors to xterm defaults.
// oxlint-disable-next-line no-control-regex -- ANSI SGR begins with ESC.
const style = /\x1b\[0;38;2;(\d{1,3};\d{1,3};\d{1,3});48;2;(\d{1,3};\d{1,3};\d{1,3})m/g;
const eraseDisplay = "\x1b[2J";

export function createRexTerminalColors() {
  let foreground: string | undefined;
  let background: string | undefined;
  let pending = "";

  return (data: string, final = false) => {
    const input = pending + data;
    pending = "";
    let position = 0;
    let output = "";
    for (const match of input.matchAll(style)) {
      const end = match.index + match[0].length;
      const after = input.slice(end, end + eraseDisplay.length);
      output += input.slice(position, match.index);
      if (!final && after.length < eraseDisplay.length && eraseDisplay.startsWith(after)) {
        pending = input.slice(match.index);
        return output;
      }
      const [, fg, bg] = match;
      if (after === eraseDisplay) {
        foreground = fg;
        background = bg;
      }
      const fgCode = fg === foreground ? "39" : `38;2;${fg}`;
      const bgCode = bg === background ? "49" : `48;2;${bg}`;
      output += `\x1b[0;${fgCode};${bgCode}m`;
      position = end;
    }

    const tail = input.slice(position);
    // oxlint-disable-next-line no-control-regex -- Preserve an incomplete ANSI sequence.
    const incomplete = !final && /\x1b(?:\[[\d;]{0,35})?$/.exec(tail);
    if (incomplete) {
      pending = incomplete[0];
      return output + tail.slice(0, incomplete.index);
    }
    return output + tail;
  };
}
