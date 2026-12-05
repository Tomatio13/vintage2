import { expect, it } from "vitest";
import { createRexTerminalColors } from "../src/renderer/lib/rexTerminalColors.js";

it("restores xterm defaults and preserves distinct explicit colors across IPC chunks", () => {
  const defaults = "\x1b[0;38;2;255;255;255;48;2;0;0;0m";
  const explicit = "\x1b[0;38;2;255;255;255;48;2;12;34;56m";
  const input = defaults + "\x1b[2J" + defaults + "shell" + explicit + "highlight";
  const expected = "\x1b[0;39;49m\x1b[2J\x1b[0;39;49mshell\x1b[0;39;48;2;12;34;56mhighlight";
  for (let split = 0; split <= input.length; split++) {
    const translate = createRexTerminalColors();
    expect(
      translate(input.slice(0, split)) + translate(input.slice(split)) + translate("", true),
    ).toBe(expected);
  }
});
