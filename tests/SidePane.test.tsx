import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SidePane } from "../src/renderer/components/SidePane.js";
import { initialBrowserTabs, useUiStore } from "../src/renderer/store/uiStore.js";
import type { DesktopBridge } from "../src/shared/desktop.js";

afterEach(() => {
  delete window.desktop;
  useUiStore.setState({
    filesPanelEnabled: true,
    reviewPanelEnabled: true,
    browserPanelEnabled: true,
    monitorPanelEnabled: true,
    usagePanelEnabled: false,
    codexbarPath: "",
    activeSidePaneTabId: "files",
    browserTabs: [...initialBrowserTabs],
    browserWorkspaceId: null,
    browserSelections: {},
    expandedFileFolders: {},
    browserTabCounter: 2,
    browserNavigateRequest: null,
  });
});

describe("SidePane files", () => {
  it("keeps Files fixed and supports independent, closable Browser tabs", () => {
    render(<SidePane workspaceId={null} onOpenFile={() => {}} />);

    const filesTab = screen.getByRole("button", { name: "Files" });
    const browserTab = screen.getByRole("button", { name: "Open Browser" });
    expect(filesTab).toHaveAttribute("aria-pressed", "true");
    expect(browserTab).toHaveAttribute("aria-pressed", "false");
    expect(browserTab.closest("nav")).toHaveAccessibleName("Side pane tools");
    expect(screen.queryByRole("group", { name: "Browser tabs" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Files" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close Files tab" })).not.toBeInTheDocument();
    expect(screen.getByText("Open a workspace to browse its files.")).toBeInTheDocument();

    fireEvent.click(browserTab);
    expect(screen.getByRole("group", { name: "Browser tabs" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Browser" })).not.toBeInTheDocument();
    const firstAddress = screen.getByRole("textbox", { name: "Browser address" });
    expect(firstAddress).toHaveAttribute("placeholder", "Enter a URL and press Enter");
    expect(firstAddress).toHaveClass("h-7", "rounded-lg", "bg-input", "text-ui-base");
    expect(firstAddress.closest("form")).toHaveClass("h-12", "gap-2", "px-3");
    expect(screen.getByRole("button", { name: "Browser back" })).toHaveClass("size-7");
    expect(screen.getByRole("button", { name: "Bookmarks" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Toggle responsive preview" }),
    ).not.toBeInTheDocument();
    fireEvent.change(firstAddress, { target: { value: "https://first.example/" } });

    fireEvent.click(screen.getByRole("button", { name: "More browser actions" }));
    expect(screen.getByRole("dialog", { name: "Browser actions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Toggle responsive preview" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Pick element and copy selector" }),
    ).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Open in default browser" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Browser actions" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New browser tab" }));
    expect(screen.getByRole("button", { name: "Browser 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const secondAddress = screen.getByRole("textbox", { name: "Browser address" });
    expect(secondAddress).not.toHaveValue("https://first.example/");
    fireEvent.change(secondAddress, { target: { value: "https://second.example/" } });
    fireEvent.click(filesTab);
    expect(screen.queryByRole("group", { name: "Browser tabs" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Browser" }));
    expect(screen.getByRole("button", { name: "Browser 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("textbox", { name: "Browser address" })).toBe(secondAddress);
    expect(secondAddress).toHaveValue("https://second.example/");

    fireEvent.click(screen.getByRole("button", { name: "Browser" }));
    expect(screen.getByRole("textbox", { name: "Browser address" })).toHaveValue(
      "https://first.example/",
    );
    fireEvent.click(screen.getByRole("button", { name: "Browser 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Browser 2 tab" }));
    expect(screen.queryByRole("button", { name: "Browser 2" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Browser" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Close Browser tab" }));
    expect(screen.getByRole("button", { name: "Files" })).toHaveAttribute("aria-pressed", "true");
  });

  it("remembers Browser selection per project without replacing it with another project's Common tab", () => {
    useUiStore.setState({
      activeSidePaneTabId: "browser-common",
      browserWorkspaceId: "a",
      browserTabs: [
        { id: "browser-common", title: "Common page", initialUrl: null, mounted: false },
        {
          id: "browser-b",
          title: "Project B page",
          workspaceId: "b",
          initialUrl: null,
          mounted: false,
        },
      ],
    });
    const view = render(<SidePane workspaceId="a" onOpenFile={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    view.rerender(<SidePane workspaceId="b" onOpenFile={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Browser" }));
    fireEvent.click(screen.getByRole("button", { name: "Project B page" }));
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    view.rerender(<SidePane workspaceId="a" onOpenFile={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Browser" }));
    expect(useUiStore.getState().activeSidePaneTabId).toBe("browser-common");
    view.rerender(<SidePane workspaceId="b" onOpenFile={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Browser" }));
    expect(useUiStore.getState().activeSidePaneTabId).toBe("browser-b");
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    act(() => useUiStore.getState().closeBrowserTab("browser-b"));
    fireEvent.click(screen.getByRole("button", { name: "Open Browser" }));
    expect(useUiStore.getState().activeSidePaneTabId).toBe("browser-common");
  });

  it("opens Review, switches scope, expands a diff, and refreshes the review", async () => {
    const getWorkspaceGitReviewView = vi.fn().mockResolvedValue({
      status: "ready",
      currentBranch: "main",
      baseRef: "origin/main",
      baseBranches: ["origin/main", "main"],
      comparisonMessage: null,
      changes: [
        {
          path: "src/branch.ts",
          kind: "modified",
          added: 2,
          removed: null,
          source: "branch",
        },
        {
          path: "src/notes.ts",
          kind: "modified",
          added: 1,
          removed: 1,
          source: "unstaged",
        },
      ],
    });
    const getWorkspaceGitReviewDiff = vi.fn().mockResolvedValue({
      availability: "patch",
      patch: "@@ -1 +1 @@\n-before\n+after",
      summary: null,
    });
    window.desktop = {
      listWorkspaceFiles: vi.fn().mockResolvedValue([]),
      getWorkspaceGitReviewView,
      getWorkspaceGitReviewDiff,
    } as unknown as DesktopBridge;
    render(<SidePane workspaceId="workspace" onOpenFile={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    await waitFor(() =>
      expect(getWorkspaceGitReviewView).toHaveBeenCalledWith("workspace", { mode: "branch" }),
    );
    expect(await screen.findByRole("button", { name: /src\/branch\.ts/ })).toBeInTheDocument();

    const change = await screen.findByRole("button", { name: /src\/notes\.ts/ });
    fireEvent.click(change);
    expect(await screen.findByText("after")).toBeInTheDocument();
    expect(getWorkspaceGitReviewDiff).toHaveBeenCalledWith("workspace", {
      source: "unstaged",
      path: "src/notes.ts",
      kind: "modified",
    });

    fireEvent.click(screen.getByRole("button", { name: "Review scope" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Local Changes" }));
    await waitFor(() =>
      expect(getWorkspaceGitReviewView).toHaveBeenLastCalledWith("workspace", { mode: "working" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Refresh review" }));
    await waitFor(() => expect(getWorkspaceGitReviewView).toHaveBeenCalledTimes(3));
  });

  it("shows a clear message when the selected workspace is not a Git repository", async () => {
    window.desktop = {
      listWorkspaceFiles: vi.fn().mockResolvedValue([]),
      getWorkspaceGitReviewView: vi.fn().mockResolvedValue({
        status: "not-repository",
        currentBranch: null,
        baseRef: null,
        baseBranches: [],
        comparisonMessage: null,
        changes: [],
      }),
    } as unknown as DesktopBridge;
    render(<SidePane workspaceId="workspace" onOpenFile={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(await screen.findByText("This workspace is not a Git repository.")).toBeInTheDocument();
  });

  it("starts folders collapsed and styles their icons with the theme foreground", async () => {
    const listWorkspaceFiles = vi
      .fn()
      .mockImplementation((_workspaceId: string, directoryPath?: string) =>
        Promise.resolve(
          directoryPath === "src"
            ? [{ kind: "file", name: "main.ts", path: "src/main.ts" }]
            : [{ kind: "directory", name: "src", path: "src" }],
        ),
      );
    window.desktop = {
      listWorkspaceFiles,
    } as unknown as DesktopBridge;
    render(<SidePane workspaceId="workspace" onOpenFile={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Files" }));

    const folder = await screen.findByRole("button", { name: "src" });
    expect(folder).toHaveAttribute("aria-expanded", "false");
    expect(folder.querySelectorAll("svg")[1]).toHaveClass("text-foreground");
    expect(folder.querySelectorAll("svg")[1]).not.toHaveClass("text-brand");
    expect(screen.queryByRole("button", { name: "main.ts" })).not.toBeInTheDocument();

    fireEvent.click(folder);
    expect(folder).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
    expect(listWorkspaceFiles).toHaveBeenLastCalledWith("workspace", "src");
  });

  it("restores nested folders across workspace switches, remounts and refreshes", async () => {
    window.desktop = {
      listWorkspaceFiles: vi
        .fn()
        .mockImplementation((_id: string, path?: string) =>
          Promise.resolve(
            path === "src/lib"
              ? [{ kind: "file", name: "main.ts", path: "src/lib/main.ts" }]
              : path === "src"
                ? [{ kind: "directory", name: "lib", path: "src/lib" }]
                : [{ kind: "directory", name: "src", path: "src" }],
          ),
        ),
    } as unknown as DesktopBridge;
    const view = render(<SidePane workspaceId="a" onOpenFile={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "src" }));
    fireEvent.click(await screen.findByRole("button", { name: "lib" }));
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
    view.rerender(<SidePane workspaceId="b" onOpenFile={() => {}} />);
    expect(await screen.findByRole("button", { name: "src" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    view.rerender(<SidePane workspaceId="a" onOpenFile={() => {}} />);
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "lib" })).toHaveAttribute("aria-expanded", "true"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Browser" }));
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
    view.rerender(<SidePane workspaceId="a" visible={false} onOpenFile={() => {}} />);
    view.rerender(<SidePane workspaceId="a" visible onOpenFile={() => {}} />);
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
    view.unmount();
    render(<SidePane workspaceId="a" onOpenFile={() => {}} />);
    expect(await screen.findByRole("button", { name: "main.ts" })).toBeInTheDocument();
  });

  it("hides Home dotfiles by default and reveals them on request", async () => {
    const listWorkspaceFiles = vi
      .fn()
      .mockImplementation((_workspaceId: string, directoryPath?: string) =>
        Promise.resolve(
          directoryPath === ".config"
            ? [{ kind: "file", name: "settings.json", path: ".config/settings.json" }]
            : [
                { kind: "file", name: ".bashrc", path: ".bashrc" },
                { kind: "directory", name: ".config", path: ".config" },
                { kind: "file", name: "notes.md", path: "notes.md" },
              ],
        ),
      );
    window.desktop = { listWorkspaceFiles } as unknown as DesktopBridge;

    render(<SidePane workspaceId="home" workspaceName="Home" onOpenFile={() => {}} />);

    expect(await screen.findByRole("button", { name: "notes.md" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ".bashrc" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ".config" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show hidden files" }));
    const configFolder = await screen.findByRole("button", { name: ".config" });
    fireEvent.click(configFolder);

    expect(await screen.findByRole("button", { name: "settings.json" })).toBeInTheDocument();
    expect(listWorkspaceFiles).toHaveBeenLastCalledWith("home", ".config");
  });

  it("opens a file in the central pane on Enter or double click", async () => {
    const onOpenFile = vi.fn();
    window.desktop = {
      listWorkspaceFiles: vi
        .fn()
        .mockResolvedValue([{ kind: "file", name: "notes.md", path: "docs/notes.md" }]),
    } as unknown as DesktopBridge;
    render(<SidePane workspaceId="workspace" onOpenFile={onOpenFile} />);
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    const file = await screen.findByRole("button", { name: "notes.md" });
    fireEvent.click(file);
    expect(onOpenFile).not.toHaveBeenCalled();
    fireEvent.keyDown(file, { key: "Enter" });
    expect(onOpenFile).toHaveBeenCalledExactlyOnceWith("docs/notes.md");
    fireEvent.doubleClick(file);
    expect(onOpenFile).toHaveBeenCalledTimes(2);
  });

  it("hides the Usage tab unless the usage panel is enabled", () => {
    window.desktop = {
      listWorkspaceFiles: vi.fn().mockResolvedValue([]),
    } as unknown as DesktopBridge;
    render(<SidePane workspaceId={null} onOpenFile={() => {}} />);

    expect(screen.queryByRole("button", { name: "Usage" })).not.toBeInTheDocument();
  });

  it("renders Usage inside Monitor without a separate Usage tab", async () => {
    window.desktop = {
      listWorkspaceFiles: vi.fn().mockResolvedValue([]),
      getCodexbarUsage: vi.fn().mockResolvedValue({
        ok: true,
        snapshot: {
          schemaVersion: 1,
          generatedAt: new Date().toISOString(),
          host: { codexBarVersion: "0.157.0" },
          providers: [
            {
              id: "codex",
              name: "Codex",
              enabled: true,
              source: "oauth",
              windows: [
                { kind: "session", label: "Session", usedPercent: 28, remainingPercent: 72 },
              ],
            },
          ],
        },
      }),
    } as unknown as DesktopBridge;
    useUiStore.setState({ usagePanelEnabled: true });
    render(<SidePane workspaceId={null} onOpenFile={() => {}} />);

    expect(screen.queryByRole("button", { name: "Usage" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));
    expect(await screen.findByText("Codex")).toBeInTheDocument();
    expect(await screen.findByText("72% left")).toBeInTheDocument();
  });
});
