export function resolveTerminalTheme(transparent = false) {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const brand = read("--color-brand", "#c6a66b");
  return {
    background: transparent ? "#00000000" : read("--color-terminal", "#191816"),
    foreground: read("--color-terminal-foreground", read("--color-foreground", "#e6e1d8")),
    cursor: read("--color-terminal-cursor", brand),
    selectionBackground: read(
      "--color-terminal-selection",
      brand.length === 7 ? brand + "66" : brand,
    ),
  };
}
