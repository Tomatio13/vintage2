# Features and screens

English | [日本語](FEATURES_JP.md) | [README](../README.md)

This guide describes VINTAGE’s main screens and behavior in more detail. The [README](../README.md) has a short overview and setup instructions.

Screenshots show the current Electron development build using a sample workspace, files, terminal output, notes, and cards.

## Main window

The VINTAGE window is organized into three work areas:

- **Sidebar**: Workspace and Space navigation, with Attention counts on workspace rows and Attention history below Projects.
- **Center**: Space tabs and terminal panes. Split a Space horizontally or vertically to work in multiple shells at once.
- **Right pane**: Switch between Files, Review, Notes, Board, Monitor, Sessions, and Browser without replacing the active terminal layout.

![Earlier VINTAGE layout showing an Attention notification, terminal panes, and the Files pane](../assets/readme/vintage-background-attention.png)

_Sample workspace with an Attention notification from another Space and the Files pane._

### Return to a background terminal

Select **Open terminal** on an Attention toast to open its workspace, Space, and terminal. The Review pane can stay open while you inspect the change that prompted the notification.

![Returning to the Checks terminal from an Attention notification](../assets/readme/vintage-attention-routing.png)

_The Checks terminal after selecting Open terminal in the Attention notification._

## Workspaces, Spaces, and terminals

- VINTAGE starts in your home directory with `Space 1` and `Terminal 1` ready to use.
- Add a project with **Open folder**. The selected folder becomes the working directory for new terminals in that workspace.
- Create multiple Spaces per workspace and switch between them using tabs or keyboard shortcuts. A new Space starts with `Terminal 1`.
- When Space tabs overflow, left/right buttons scroll the tab row without showing a scrollbar. The New space button sits beside the last tab when there is room and stays outside the scrolling area when tabs overflow, and selecting a Space or narrowing the window keeps the active tab in view.
- Split the active terminal to the right or below. Close Spaces and panes with their close controls. Double-click a Space or terminal title to rename it; press `Enter` or move focus to save, or `Escape` to cancel.
- Choose zsh, bash, fish, or the operating system’s default shell. Selecting terminal output with the mouse copies it to the clipboard.
- Press the find shortcut (`Ctrl+F` by default, `⌘F` on macOS) to search terminal scrollback; `Enter` and `Shift+Enter` move between matches. The shortcut can be reassigned in **Settings → Shortcuts → Terminal** and only triggers while a terminal has focus.
- Terminal output draws on the GPU (WebGL) when available and falls back to the DOM renderer otherwise. URLs in terminal output open in the system browser (`http`, `https`, and `mailto` only), and sixel/iTerm2 inline images render in place.
- Local terminal sessions survive a window reload or renderer crash: the pane reconnects to the still-running session with its recent output restored, and the terminal header notes `reconnected`. Sessions are not restored after the app itself closes. Workspace and pane layout information is saved separately.

## Rex terminals (Linux)

**New Rex** opens a persistent terminal in the selected Project. Choose **Shell**, **Claude Code**, **Codex**, **Grok** (`grok`), **Antigravity** (`agy`), or **OpenCode** (`opencode2`). Install the agent CLI you want to use on the Linux host so the shell started by Rex can find it.

### Set up the local server

1. Install [Superlogical Rex for Linux](https://www.superlogical.com/rex/docs/linux/installation#install) and run `rex server install` as the same user who runs VINTAGE. Check the connection with `rex --autostart=false api call server.version`. VINTAGE requires server API revision 31 or later.
2. Download the Linux archive and its checksum from [rex-attach releases](https://github.com/nivox/rex-attach/releases), verify it with `sha256sum -c`, and put the extracted executable in `~/.local/bin` or on VINTAGE’s PATH. The interaction was verified with Rex 1.0.1 and rex-attach 0.1.7. The VINTAGE `.deb` declares Electron’s system libraries, and Rex and rex-attach are installed separately.

### Launch and reconnect

- Select a Project, then choose **New Rex → Launch in Rex**. VINTAGE checks the helper before starting the process. To return to an existing terminal, choose **New Rex → Open terminal** for that entry.
- When closing a Space or pane, **Keep in background** leaves its processes running, and **Stop terminal** ends them. Quitting VINTAGE leaves Rex running. Reopening a saved Space reconnects to the same terminal when the server and block are available.
- To continue on an iPhone or iPad, add the Linux host to the Rex app over SSH, for example `ssh://user@host`. If you use Tailscale, connect both devices to the same tailnet and use the host’s Tailscale address. SSH requires a key that the server accepts. [Rex remote access](https://www.superlogical.com/rex/docs/linux/remote-access#ssh)
- VINTAGE displays Attention for approval, input, or sign-in waits reported by Rex. What gets reported depends on the CLI. Session continuity applies while the Rex server and the process are running. Recovery after restarting the Linux host depends on Rex and the program. [Rex session restore](https://www.superlogical.com/rex/docs/features/session-restore)

## ACP Agents (Agent Client Protocol)

Open a native **ACP** chat pane beside your terminals from **New ACP** in the sidebar, the command palette, or **Sessions → ACP** to resume a past conversation in an ACP pane.

- **Built-in providers and bundled adapters**:
  - **Codex (`CD`)** and **Claude Code (`CC`)** bundle the official `@agentclientprotocol/codex-acp` and `@agentclientprotocol/claude-agent-acp` adapters so they work out of the box without separate global installs. Claude Code automatically reflects custom provider/model settings from `~/.claude/settings.json` as well as live adapter `configOptions`.
  - **Antigravity / Gemini (`AG`)** auto-detects `agy` / `gemini` (`acp`).
  - **OpenCode (`OC`)** runs via `opencode2` / `opencode` (`acp`) and filters its model catalog to **OpenCode Go** (`https://opencode.ai/zen/go/v1/models` with local cache fallback).
  - **Z.ai (`ZA`)** runs via OpenCode `zai-coding-plan/*` (or `zai/*`) models.
  - **Muse Code (`MC`)** uses `muse-code-acp`. [Muse Code setup](#muse-code)
  - Add custom ACP executables and verify connections via **Settings → ACP Agents → Test ACP Handshake**.
- **Mixed-provider conversations & cached runtimes**: Switch providers, models, and reasoning levels anytime from the 3-column selector in the composer. Each assistant message preserves the provider badge and model name that generated it, and active provider processes stay warm per pane so switching back does not re-run the ACP handshake.
  When you send a message after switching providers, VINTAGE automatically supplies earlier messages from the same pane. Returning to a connected provider sends the messages it has missed. The history budget is 16 KiB of serialized messages and prioritizes the first request and recent messages when starting a provider session. The handoff includes chat text, roles, and the status and available exit codes of finished commands. The handoff runs without confirmation. Command text and output can be reviewed in the conversation. Internal reasoning, tool state, and past attachments stay in the source pane.
- **Relay to a new Space**: Enter `/relay` in the ACP composer after a turn finishes to open a new Space in the same workspace with the current conversation. Both panes can continue independently. The first prompt in the fork uses the same bounded history as a provider switch. The copied transcript is held with the ACP pane during the current app run.
- **Queued prompts**: Send while a turn runs to queue the next prompt. Entries run in order after successful turns and can be edited or removed. After a stop or failure, use **Resume queue**. The queue is kept while the pane is open.
- **Composer productivity**:
  - Type **`$`** for local/project Agent Skills (`SKILL.md`), **`/`** for built-in (`/model`, `/clear`, `/relay`, `/settings`) and agent slash commands, and **`@`** for workspace file mentions.
  - Paste (`Ctrl+V`) or drop images to send them as ACP `image` blocks alongside text.
  - Switch agent modes (`Build` / `Plan` / `Auto`, etc.) from the mode pill or `Shift+Tab`.
- **Compact activity & rich output**:
  - Tool calls collapse into a compact WorkLog summary line (expanding on click or failure), and agent Plans appear in a collapsible Plan card above the composer.
  - The header shows live turn elapsed time and context usage (`used / size`) when reported by the agent.
  - Local/agent-generated Markdown images and ACP image blocks render inline with a click-to-zoom lightbox; fenced `html` and `svg` blocks render with a **Preview / Code** toggle inside a sandboxed `<iframe>`.

### Muse Code

1. Install the Muse CLI and authenticate with `muse login`. With Node.js 22 or later, run `npm install -g @bex-co/muse-code-acp`. [Adapter setup](https://github.com/bex-co/muse-code-acp#quickstart--about-60-seconds)
2. Open **Settings → Integrations → ACP Agents → Muse Code**. Leave **Executable path** blank for PATH discovery, or enter the absolute path to `muse-code-acp`. Leave **Arguments** blank when launching the adapter directly. If the adapter needs a specific Muse binary, set `MUSE_CODE_EXECUTABLE` to its absolute path in VINTAGE's launch environment.
3. Run **Test ACP Handshake**. In a new ACP pane, open **Muse Code** in the model picker and choose **Use Muse Code**. VINTAGE fetches the model catalog on connection. Send `/models` in the ACP composer to refresh it manually.

To use 1Password, set **Executable path** to the absolute path of the wrapper and enter `muse` in **Arguments**. The wrapper can supply `META_API_KEY` and `MUSE_CODE_EXECUTABLE` through the file specified by `VINTAGE_ACP_ENV_FILE` (defaults to `~/.env`). [acp-with-1password.sh](../scripts/acp-with-1password.sh)

These **Executable path** examples use an adapter installed inside the VINTAGE checkout. On another machine, use the path to your own installation. On Linux and macOS, `command -v muse-code-acp` shows the path for a global install available on PATH.

| Launch method | Executable path                                                                                   | Arguments   |
| ------------- | ------------------------------------------------------------------------------------------------- | ----------- |
| Direct        | `/home/masato/Agentic/new_vintage/node_modules/.vintage-muse-acp/node_modules/.bin/muse-code-acp` | Leave blank |
| 1Password     | `/home/masato/Agentic/new_vintage/scripts/acp-with-1password.sh`                                  | `muse`      |

Filter **Sessions** by Muse Code to read saved conversations. Open the conversation's working folder in VINTAGE, then choose **Resume** to open the same session in the Muse CLI or **ACP** to open it with the configured adapter. [Local history sources](#sessions)

### Command permissions in Codex and Claude Code

Set **Settings → ACP Agents → Permission policy** to **Ask** to review approval requests from agents in VINTAGE. Each agent's runtime mode and sandbox govern command execution.

- **Codex**. If a Skill command starts and reports `Temporary failure in name resolution`, check the turn's effective network permissions. To share settings between the Codex CLI and ACP, select a custom profile with `default_permissions` in `~/.codex/config.toml`. Use `extends = ":workspace"` to inherit workspace file permissions and set `enabled = true` in `[permissions.<name>.network]` to grant command network access. To restrict destinations with `domains`, also set `network_proxy = true` in `[features]`. With a named profile selected, changing the legacy `[sandbox_workspace_write]` setting alone may have no effect. Open a fresh ACP pane and check that the configured profile appears as its mode. [Codex network policy](https://github.com/openai/codex/blob/main/codex-rs/core/src/config/mcp_network_policy_tests.rs)
- **Claude Code**. New ACP sessions use `permissions.defaultMode` from Claude Code settings when configured. A gateway such as Z.ai may fail to return the safety verdict required by **Auto** mode, which can block Bash before it starts. With the ACP composer focused, press `Shift+Tab` to select **Manual** (`default`) and review any approval request. Set `permissions.defaultMode` to `"default"` in the shared Claude settings to start new CLI and ACP sessions in Manual. Resumed sessions may retain their saved mode. [Claude Code server-side review](https://code.claude.com/docs/en/permission-modes#server-side-classifier-review)

The [1Password ACP wrapper](../scripts/acp-with-1password.sh) supplies environment variables when launching the standard adapters. Configure permissions and execution modes in the respective agent settings.

## Agent status at a glance

Space tabs and sidebar Workspace/Tab rows show a dot for the most urgent recognized terminal state across their panes. When a Space contains multiple panes, the dot summarizes the highest-priority state. Teal marks `Thinking` or `Running`, green marks `Completed`, yellow marks `Waiting` or `Input needed`, and red-orange marks `Warning` or `Failed`. Hollow dots indicate `Waiting` and `Warning`; pulsing dots indicate `Thinking`, `Running`, and `Input needed`. `Idle` and unclassified `Unknown` states have no dot.

## Command palette and quick switcher

Press `Ctrl+Shift+P` to open the palette. Search one input for actions, workspaces, Spaces, and terminal panes. The **All**, **Actions**, and **Locations** scopes narrow the results; use the arrow keys to move through the list (including each section's `Show N more` row, which `Enter` expands), `Tab` / `Shift+Tab` to switch scopes, `Enter` to select, and `Escape` to close.

The shortcut can be reassigned in **Settings → Shortcuts**. The palette is intended as a single entry point for navigation and app actions, so you do not need to memorize a separate shortcut for every destination.

## Default keyboard shortcuts

Shortcuts can be reassigned in **Settings → Shortcuts**. Changes save automatically.

| Action               | Shortcut       |
| :------------------- | :------------- |
| Open command palette | `Ctrl+Shift+P` |
| Previous Space       | `Ctrl+Shift+←` |
| Next Space           | `Ctrl+Shift+→` |
| Previous pane        | `Ctrl+Shift+↑` |
| Next pane            | `Ctrl+Shift+↓` |
| Previous workspace   | `Alt+←`        |
| Next workspace       | `Alt+→`        |
| New Space            | `Ctrl+Shift+N` |
| Split right          | `Ctrl+Shift+D` |
| Split below          | `Ctrl+Shift+T` |
| Toggle sidebar       | `Ctrl+B`       |
| Toggle side pane     | `Ctrl+Shift+S` |
| Open Files pane      | `Ctrl+Shift+E` |
| Toggle Files tab     | `Ctrl+Alt+E`   |
| Open Review pane     | `Ctrl+Shift+G` |
| Toggle Review tab    | `Ctrl+Alt+G`   |
| Open Notes pane      | `Ctrl+Shift+M` |
| Toggle Notes tab     | `Ctrl+Alt+M`   |
| Open Board pane      | `Ctrl+Shift+K` |
| Toggle Board tab     | `Ctrl+Alt+K`   |
| Open Monitor         | `Ctrl+Shift+U` |
| Toggle Monitor       | `Ctrl+Alt+U`   |
| Toggle Sessions tab  | `Ctrl+Alt+Y`   |
| Open Browser pane    | `Ctrl+Shift+B` |
| Toggle Browser tab   | `Ctrl+Alt+B`   |
| Find in terminal     | `Ctrl+F`       |
| Close selected pane  | `Ctrl+Shift+W` |

When focus is inside a terminal pane, `Ctrl+W` also closes that pane. This key is consumed by VINTAGE rather than sent to the shell. Closing the last pane also closes its Space.

![Shortcut settings for Board and the Notes and Board toggles](../assets/readme/vintage-shortcuts.png)

_Open Board pane, Toggle Notes tab, and Toggle Board tab can all be reassigned in Settings → Shortcuts._

## Right pane

The right pane has a fixed vertical toolbar on its right edge for Files, Review, Notes, Board, Monitor, Sessions, and Browser. Hover over an icon to see its name and available shortcut. The selected tool is marked with a background and edge indicator; its name appears above the content. Browser page tabs appear only inside Browser, and returning through the toolbar restores the last selected page for the current project during the app session. Show or hide any tab in Settings → Panels. Disabling the active tab selects another enabled tab; disabling every tab shows an empty-state message. Browser tabs and pages are retained while hidden. Press `Ctrl+Shift+S` to show or hide the entire pane. Each tab is also a command palette action, and shortcuts can be reassigned in **Settings → Shortcuts**.

Drag the divider between the terminals and the right pane to adjust its width. The pane can expand with the window, including when maximized, while leaving room for terminals. Your preferred width is saved; shrinking the window temporarily reduces the displayed width. Resizing retains running terminal sessions.

### Files and previews

Open **Files** to browse the selected workspace. Double-click a file to open its preview beside the terminal area.

The file tree renders visible rows and loads folders with bounded concurrency, keeping large projects responsive. Folder expansion is saved per project across workspace switches and app restarts.

Right-click in Files to create a file or folder, copy, rename, delete, or copy an entry’s name, relative path, or full path. New entries are created inside the selected folder, alongside a selected file, or at the workspace root when right-clicking empty space. Delete asks for confirmation and moves the entry (including folder contents) to the system Trash; if Trash is unavailable, the operation fails without permanently deleting it. Paste into a folder or right-click empty space to paste into the workspace root. Copy/paste is internal to VINTAGE, supports folders and other workspaces, and rejects existing names and symbolic links.

![Files context menu with copy, rename, and path actions](../assets/readme/vintage-file-actions.png)

_The Files context menu. Paste becomes available after copying an entry within Files._

- **Markdown** supports workspace images and tables, with **Preview** and **Edit** views. Links work in the preview: relative paths open another workspace file in the viewer, `#heading` anchors scroll within the document, and HTTP(S) links open in the built-in Browser (`Ctrl+Click` / `⌘+Click` opens a new Browser tab). `mailto:` links open the system email app.
- **JSON** supports formatted preview and raw source. **CSV/TSV** supports a searchable table and source view.
- **HTML** is shown in an isolated preview that blocks scripts and external resources; source view is also available.
- **Images** have zoom controls. **PDF** uses a built-in viewer, and audio and video have playback controls.
- Common source and text files use syntax highlighting. Search, line wrapping, copy, and reload controls depend on the file type and view.
- Unsupported formats, including Office documents and ZIP archives, can be opened in the system app.

Text previews are limited to 1 MB and the first 10,000 lines. Image previews are limited to 10 MB. HTML previews and their CSS resources are limited to 5 MB. Text and code views, and the Source/Raw views for HTML, JSON, and CSV/TSV, support replacement in complete UTF-8 files up to 1 MB. Replace and Replace all save immediately and reject files changed externally. Other preview formats are read-only.

Files and Review automatically refresh every three seconds after the previous load finishes while their tab is visible in the side pane. Expanded folders and the selected diff are preserved. Periodic refresh stops when the side pane is closed or another tab is selected. Manual refresh remains available.

Press Enter on a focused file in the Files list to open it. After opening a Markdown preview, source file, JSON file, or CSV file, press `Ctrl+F` (`⌘F` on macOS) to search immediately. The viewer scrolls the active match into view.

Documents opened from Files also check for file changes every three seconds while their pane is visible and reload when changed. Markdown updates automatically only in Preview mode. Changes made while hidden are loaded when the pane is shown again. Manual Reload remains available.

Document zoom buttons or Ctrl + mouse wheel over text/source previews and Markdown preview/edit adjust the display from 50% to 300%; click the percentage to reset to 100%. Images retain their existing fit and zoom controls. In searchable text views, use Find in file or `Ctrl+F` (`⌘F` on macOS); matches are highlighted, the counter shows your position, and buttons or `Enter` / `Shift+Enter` move between matches. `Escape` closes search. Search is literal and case-insensitive, within the displayed preview limits. Markdown Preview supports search only; Edit also offers Replace and Replace all, which update the draft until you Save.

Source and raw previews scroll continuously while rendering up to 600 lines at once. Find searches the full loaded text within the file preview limits, moves to matches outside the current viewport, and preserves the reading position when closed. Very long lines may be shortened on screen; Copy source retains the loaded text.

#### Markdown editing

Fenced `mermaid` code blocks render as diagrams in Markdown and Notes previews, including offline. Diagrams follow the light/dark appearance and document zoom. Invalid diagrams show an error and their original source.

Markdown files opened from Files support Preview and Edit. Edit shows line numbers (including blank lines) and highlights headings, lists, emphasis, links, inline code, and fenced code in supported languages. The status bar shows the current line and column and the total line count. Click Go to line, click the cursor position, or press `Ctrl+G` (`⌘G` on macOS) to jump to a line; `Enter` confirms and `Escape` cancels. These editing controls are also available in Scratchpad. Line numbers follow wrapped lines, scrolling, resizing, and zoom. Save explicitly with Save or `Ctrl+S` (`⌘S` on macOS). Saving rejects files changed externally; Reload reads the current file and asks before discarding a dirty draft. Files over 1 MB cannot be edited. Automatic preview refresh runs only for clean previews, never while editing or with unsaved changes.

![Editing a Markdown file with unsaved changes](../assets/readme/vintage-markdown-editing.png)

_Markdown in Edit view, showing unsaved changes and the Save and Reload controls._

### Git Review

**Review** is a read-only view of the selected workspace's Git changes. Use **Review scope** to switch between **Branch Diff** and **Local Changes**. Branch Diff compares the current branch's committed changes from its merge base with the selected **Base branch**, alongside separate **Staged** and **Unstaged** sections. Local Changes shows staged and unstaged changes, including untracked files. Review does not stage, unstage, commit, or modify files.

With an ACP pane selected, click a Review line number and Shift-click another to select a range. Add a comment and choose **Add to ACP** to append the diff excerpt to the draft.

Select a file to inspect added and removed lines. Large sections use Previous / Next with up to 100 files per page; large diffs use pages of up to 200 rows. Oversized diffs offer a file-preview fallback. Hunk preview controls open the file at the changed line. Automatic refresh preserves the selected file and expanded context where possible; if the comparison changes, Review shows a context notice rather than silently carrying over incompatible context. The refresh control also reloads Git status manually.

![A TypeScript Git diff expanded in VINTAGE’s Review tab](../assets/readme/vintage-git-review.png)

_Sample repository diff. File names have language-specific icons, and added and removed lines are highlighted._

### Notes (scratchpad)

Open the workspace Scratchpad from the Notes tab, Open Notes pane in the command palette, or `Ctrl+Shift+M`, configurable in Settings. Notes autosave as you type. Save as .md exports to a new Markdown file inside the workspace; existing files are not overwritten. Notes and unfinished Markdown drafts are stored as plain text in the app’s local storage and restored after closing panes or restarting the app.

Use Settings → Panels → Show Notes tab or `Ctrl+Alt+M` to turn Notes on or off (On by default). While Off, Open Notes pane does not open it. Turning off an active Notes tab selects another enabled tab. Saved notes are retained, and the preference persists across restarts. Reassign the shortcut in Settings → Shortcuts.

![Workspace notes in the Scratchpad editor](../assets/readme/vintage-notes.png)

_Workspace Scratchpad with autosave, card creation, and Markdown export controls._

### Board (Kanban)

Open the workspace Kanban board from the Board tab, Open Board pane in the command palette, or `Ctrl+Shift+K`. It has To do, Doing, and Done columns. Cards show labels, a title, a shortened task ID, priority, due date, and subtask progress. Notes are shown in details. Columns follow their own content height; long columns scroll vertically. Collapse a column or scroll horizontally in narrow panes.

Click a title or Edit to expand Board over the workspace content, keeping the card list beside a detail drawer. Terminal sessions remain mounted. Edit Title, Status, Priority, Due date, Labels, and Description / Notes, then **Save changes**. Enter or Add creates a label; pending label text is included when saving. Closing or switching cards asks before discarding edits. Restore Board to return it to the side pane. Column Add card opens a title-only composer for consecutive entries; the top Add card opens details.

Below Description / Notes, type a Subtask and press Enter or click +. Edit titles inline, check completed items, or delete rows. **Save changes** includes text still in Add subtask. Progress appears in details and on cards; completing all subtasks does not change the parent Status. Each card supports up to 100 subtasks, with titles up to 200 characters.

Search matches Title and Notes, Filter selects priority, Sort offers Manual/Priority/Due date, and Show done toggles the Done column. Sorting and filtering leave the saved manual order intact. Drag to move or reorder cards; More actions provides Move to and Up/Down. Drag and Up/Down require Manual sorting and no search or priority filter. Undo can restore a deleted card immediately afterward.

In Notes editing mode, select text and use Create card from note to open card details; without a selection, it uses the current line. The original memo stays intact.

Cards are saved as JSON in VINTAGE's app data directory, keyed by the canonical workspace path, and restore after restarting. Unsaved card drafts and Board search/view settings are not restored after restarting. Existing version 1 boards remain readable; metadata saves upgrade to version 2, and subtask saves upgrade to version 3. Each upgrade backs up the exact previous file before replacing it. Older apps cannot read the new format; see [storage and migration](KANBAN.md#storage-and-version-migration).

Use Settings → Panels → Show Board tab or `Ctrl+Alt+K` to turn Board on or off (On by default). While Off, Open Board pane does not open it. Turning off an active Board tab selects another enabled tab. Cards are retained, and the preference persists across restarts. Reassign the shortcut in Settings → Shortcuts.

The AI icons copy five lines containing the workspace, Board JSON and Agent Skill paths, task scope, and work instructions. The board-wide icon targets **all To do cards**, including cards hidden by search, filters, or collapsed columns; a card's icon targets that saved card. Paste the instructions into your CLI agent. Copying does not start an agent. Python command examples live in the Skill.

The portable [vintage-board Agent Skill](../skills/vintage-board/SKILL.md) includes its Python 3 helper. Distribute the entire `skills/vintage-board` folder to the agent's skill directory, or have it read SKILL.md directly. Copying instructions exports the same Skill to `<VINTAGE userData>/kanban/skills/vintage-board`; its location is included in the copied text. The helper reads cards and updates Status/Notes or adds, renames, completes, reopens, and deletes subtasks by full ID. It preserves unrelated data and uses the app's shared lock and atomic writes. Skill distribution alone does not share local Board data with remote agents.

No files or environment variables are added to the project. Visible, active boards check for external edits every three seconds; an open draft is retained and outdated saves are rejected. Legacy local cards migrate on first use, with the original local data retained as a backup. See [AI integration, storage format, and Skill distribution](KANBAN.md).

![Kanban Board with To do, Doing, Done, and AI instruction controls](../assets/readme/vintage-board.png)

_To do, Doing, and Done columns, with AI instruction copy controls for the board and individual cards._

### Browser

**Translate with Google to Japanese** opens the current HTTP/HTTPS URL through Google’s website translation service in a new Browser tab, keeping the original tab. This route sends the URL to Google and does not use the Analysis CLI or require a Cloud Translation API key. Login sessions on the original site are not transferred to the translated site; local/private pages and some websites may not work.

Right-click a page for a native context menu. Selected text offers Copy; editable fields offer Undo, Redo, Cut, Copy, Paste, Paste as plain text, and Select all. Links offer Open link in new tab and Copy link address; images offer Open image in new tab, Copy image, and Copy image address. Empty page areas offer Back, Forward, and Reload. Inspect element is available in every context. New tabs retain the source tab’s Project or Common scope.

The built-in Browser opens web pages beside your terminals in multiple tabs. Enter an HTTP/HTTPS URL, `about:blank`, or a local `file:///` URL in the address bar. Configure the start page in **Settings → Browser**.

#### Tabs and restart restoration

Tabs display page titles and save their latest URL, tab order, and zoom level. After restarting VINTAGE, the selected Browser tab is restored; restored background tabs load when selected. Restoration opens the saved URLs again rather than restoring the page’s form inputs or navigation history.

Tabs belong to either **Common** or a workspace:

| Scope           | Where it appears    | Typical use                                          |
| :-------------- | :------------------ | :--------------------------------------------------- |
| Common          | Every workspace     | Shared documentation and reference pages             |
| Current project | Only that workspace | Local development servers and project-specific pages |

New tabs belong to the current workspace. Switching workspaces shows its project tabs alongside Common tabs and restores its selected view. To change a tab’s scope, right-click its tab or open the Browser actions menu, then choose **Common** or the current project from **Tab scope** under **Tab belongs to**. The page stays open when its scope changes. Tabs and bookmarks saved before this feature are retained as Common.

Scopes organize tabs and bookmarks. Cookies and login sessions are shared across all Browser tabs; each project does not have a separate browser profile.

#### Toolbar and bookmarks

After the address bar, the toolbar offers the bookmark star, **Bookmarks**, and **Open in default browser**, followed by the Browser actions menu. The external-browser button is available for HTTP/HTTPS pages.

Use the star to add or remove the current page’s bookmark. In the actions menu, **Bookmark scope** under **Save bookmarks in** selects Common or the current project for new bookmarks. **Bookmarks** displays both Common and current-project entries with their scope labels. Edit an entry’s name directly, open it in the current tab or a new tab, or delete it. Bookmarks persist across restarts, and the same URL can be saved separately in both scopes.

Use **Filter bookmarks** to narrow the bookmark list and **Previous / Next** to move through pages of 50 entries. **More browser actions → Suspend background tabs** releases inactive Browser pages. Their saved URLs reload when selected again; unsaved form input and page navigation history are cleared. Browser tabs continue horizontally, with scrolling in the panel header when needed.

Within Browser pages and controls, `Ctrl+L` selects the address, `Ctrl+W` closes the tab, and `Ctrl+Shift+T` reopens a closed tab. `Ctrl+Tab` / `Ctrl+Shift+Tab` cycle through the current project's and Common Browser tabs. On macOS, `⌘` also works for L / W / Shift+T and zoom. After closing the final tab, reopening still works while the right pane has focus. The last 20 closed tabs are kept during the app session with their URL, scope, and zoom; form input and page navigation history are not restored. Middle-click a link to open it in a background tab of the same scope, or middle-click a tab to close it. Mouse back/forward buttons navigate history while using Browser on Windows/Linux.

#### Search, zoom, and development tools

- **Find in page**: Press `Ctrl+F` (`⌘F` on macOS) while the Browser has focus, or select it from the actions menu. The search bar shows the current match and total count; use its controls, `Enter`, or `Shift+Enter` to move between matches. Press `Escape` to close it.
- **Zoom**: Use Ctrl + mouse wheel over the page, Ctrl + + / −, or the actions menu to zoom from 50% to 300% in 10% steps. Press Ctrl+0 or click the percentage to reset to 100%. Each tab retains its own zoom across tab switches and restarts.
- **Responsive preview**: Toggle a narrower viewport from the actions menu to inspect a page’s layout.
- **Pick element and copy selector**: Select this menu action, then click a page element to copy its CSS selector.
- **Developer tools**: Open the page’s developer tools from the actions menu. Responsive preview and the element picker appear immediately above this action.

#### Local files and limits

For example, enter `file:///home/user/docs/index.html` to open a local HTML page. Its CSS, images, scripts, and relative links can load, and local URLs support bookmarks, the start-page setting, and restart restoration. VINTAGE displays and saves the original `file:///` URL but internally converts it to a temporary `vintage-local:` URL that serves only the initially opened HTML file's parent folder. Only files on this computer are supported; remote file hosts such as `file://server/share/page.html`, paths outside that parent folder, and out-of-scope symlink targets are rejected.

Browser pages run with sandboxing and isolation, without Node.js integration or access to VINTAGE’s desktop API. Local HTML uses a separate non-persistent partition and cannot make HTTP(S) requests. HTTP(S) links on a local page open in a new regular Browser tab. Web pages cannot automatically navigate into local files. Browser file pages differ from the isolated HTML preview in **Files**, which blocks scripts.

Downloads, extensions, and saved login credentials are not supported.

## Sessions

**Sessions** is a library of saved Codex, Claude Code, OpenCode (opencode2), Grok, Antigravity, Muse Code, and Dexter conversations, separate from the running processes shown in Monitor. It is enabled by default. Toggle the tab in **Settings → Panels**, with **Ctrl+Alt+Y** (**⌘+Option+Y** on macOS), or with **Toggle Sessions tab** in the command palette. Reassign the shortcut in **Settings → Shortcuts → Side pane**.

With an ACP pane selected, open a saved conversation and choose **Add to ACP draft**. The transcript excerpt can be reviewed and edited before sending.

- **Find a conversation:** Start with **Current project**, switch to **All projects**, filter by agent, or search saved titles and request previews. Sessions are grouped by last-updated date; pinned sessions appear first. Pins are saved locally.
- **Read:** Select a session to see its summary card and chat. User messages appear in right-aligned bubbles; agent replies support Markdown, code blocks, lists, and tables. Copy individual messages with the copy action. Remote images and embedded HTML are not loaded. HTTP/HTTPS links open in the system browser when clicked.
- **Expand:** Use **Expand sessions** for an app-wide view. Wider views show the list and conversation side by side; narrow views use **Back** to return to the list. Scrollbars are hidden, while scrolling remains available.
- **Resume:** **Resume in new Space** creates a new terminal in an already open workspace for that session's working directory, keeping existing terminals intact. When Monitor recognizes the session in a VINTAGE terminal, **Open terminal** returns to it instead. A recognized session running outside VINTAGE cannot be resumed again from this panel. Resume requires the corresponding CLI installed on that OS.
- **Monitor link:** **Open in Sessions** in Monitor details opens the matching saved conversation, when it is present in the bounded history list.

| Agent                | Local history source                                                          | Resume command               |
| :------------------- | :---------------------------------------------------------------------------- | :--------------------------- |
| Codex                | `$CODEX_HOME/sessions`, or `~/.codex/sessions`                                | `codex resume <id>`          |
| Claude Code          | `$CLAUDE_CONFIG_DIR/projects`, or `~/.claude/projects`                        | `claude --resume <id>`       |
| OpenCode (opencode2) | `$XDG_DATA_HOME/opencode/opencode.db` (`~/.local/share/opencode/opencode.db`) | `opencode2 --session <id>`   |
| Grok                 | `~/.grok/sessions` summaries and update logs                                  | `grok --resume <id>`         |
| Antigravity CLI      | `~/.gemini/antigravity-cli` summaries DB and brain transcripts                | `agy --conversation <id>`    |
| Antigravity IDE      | `~/.gemini/antigravity` and `~/.gemini/antigravity-ide`                       | Browse only                  |
| Muse Code            | `$XDG_DATA_HOME/muse/sessions` (default `~/.local/share/muse/sessions`)       | `muse resume <id>` / **ACP** |
| Dexter               | `$DEXTER_HOME/acp-sessions`, or `~/.dexter/acp-sessions`                      | **ACP** resume               |

OpenCode 2 uses the `session_v2` / `session_message` tables; legacy `session` / `message` / `part` tables are used only when v2 is absent.

History reads are local and read-only. The list is limited to 500 recently updated log files/conversations, with a bounded directory scan; warnings identify scan limits or unreadable sources. Large conversations show labeled excerpts (bounded beginning/end reads and at most 100 displayed messages), and search covers titles and request previews rather than the entire transcript. Sessions with missing transcripts can still show Grok/Antigravity metadata. Internal reasoning and tool outputs are excluded. Normal Claude launches preserve an unset `CLAUDE_CONFIG_DIR`, so resuming does not switch to a different initial-setup file.

Linux, macOS, and Windows resume paths are implemented. Windows supports native executables and npm `.cmd` / `.bat` launchers; path comparisons accept case and separator differences. CLI discovery also checks common user, npm, nvm, and Homebrew install locations when a GUI app inherits a limited PATH. **Windows/macOS Sessions support is experimental and physical-device testing remains pending.** CLI availability and installed-app updater behavior are separate checks.

## Monitor

![Expanded Monitor showing system resources, AI usage, and agent sessions](../assets/readme/vintage-monitor.png)

_Expanded Monitor with example session and usage data._

**Platform status: Linux is supported. Windows Monitor is an experimental pre-release; physical-device testing is pending. A macOS implementation exists but has not been verified.**

Windows uses a bundled Rust helper for process discovery and CPU/RAM metrics. Claude Code, Codex and OpenCode are the initial targets; other agents remain unverified on Windows. Missing process information or ambiguous session ownership stays Unknown. Codex log association is inferred, and terminal detection is unavailable, so terminal-only logs may remain unmatched. Windows load average is unavailable. AI Usage depends separately on CodexBar availability. Building or developing on Windows requires the Rust toolchain (`cargo`); users of the installer do not need Rust or abtop.

Monitor always displays sessions across the PC. The dashboard is arranged as CPU/Memory, optional AI Usage, sessions, and session details. There is no workspace scope switch, separate Usage tab, host-name display, or background-services section. Provider cards use equal widths and heights. Use **Expand monitor** to enlarge the dashboard without replacing terminal panes or changing the selected session.

- **Supported agents**: Claude Code, Codex, Antigravity, OpenCode, ZCode and Grok on Linux. Antigravity includes its CLI and identifiable language-server processes; Codex app-server/MCP processes are excluded.
- **Local refresh**: About every two seconds while VINTAGE is running, including when Monitor is closed or the window is hidden. A process absent from the next process snapshot is removed immediately. ZCode sessions are additionally hidden after one hour without recorded activity and return when activity resumes.
- **Session details**: Status, current tool, model, context tokens/capacity, recorded input/output/cache tokens, input + output per second, process CPU/RAM and child processes. **Open terminal** navigates to an existing VINTAGE terminal when ownership is known.
- **Sources**: Claude/Codex local logs; OpenCode/ZCode read-only session databases; Antigravity conversation metadata and bounded transcripts; Grok `~/.grok/sessions` summaries and update events. Grok's turn-level aggregate token counts are not presented as current context usage.
- **Matching**: Open-file ownership is preferred where available. Codex can also match log origin, process start time, working directory and recent activity, including idle terminal recovery when its unique start match is also the latest thread. Directory-based associations are labelled inferred; competing candidates remain **Unknown**. Remote Codex services are hidden; local agents with ambiguous or unreadable session data remain visible as **Unknown**. Shared ZCode worker resources are counted as a group, and session selection uses message/tool activity regardless of worker count.
- **Limits**: Unreadable or ambiguous activity is **Unknown**; unavailable metrics show **—**. Claude context capacity can be a model-based estimate; other unknown capacities are not guessed. Process CPU can exceed 100% across cores, and recorded token deltas can arrive in bursts. Monitor does not display prompts, command bodies or tool results, make summary-model calls, or provide process-kill controls. Local monitoring needs no abtop or external collector; macOS discovery uses the system `lsof` command.

The quota section below uses the optional CodexBar CLI, independently of local session monitoring. **Settings → Panels** controls Monitor visibility; **Settings → Usage** controls quota visibility and refresh settings.

### Session activity and wait notifications

Monitor session activity also contributes to Space and sidebar status dots when Monitor is closed. Local session monitoring continues approximately every two seconds while VINTAGE is running, including when its window is hidden; CodexBar usage refresh remains limited to the visible Monitor view.

**Settings → Attention → Session wait notifications** is enabled by default. A session changing from Thinking or Executing to Waiting can show an Attention toast and a desktop notification, including sessions outside VINTAGE terminals. A session first discovered in Waiting does not trigger a notification. Waiting can mean a completed response or a request for input; it is not proof that the agent asked a question.

Use **Open Space** for a session linked to a terminal; sessions without a linked terminal open in Monitor. Attention thresholds and the terminal's monitoring mode still apply. Mute suppresses desktop notifications; Errors Only and Ignore do not generate session-wait notices. Desktop notifications also require the app-level notification setting and normally appear when VINTAGE is not focused; Always Notify bypasses focus and severity thresholds. Session wait notifications can be disabled independently.

### Usage limits (CodexBar)

The **AI Usage** section in Monitor shows each AI provider's quota at a glance: usage windows with a remaining percentage, the reset time in local `YYYY/MM/DD HH:MM` format, plan and account, credits, and recent cost when a provider reports them. Bars stay neutral and only take the warning or danger color once the remaining quota drops to 40% or 10%. Hovering a reset time shows the countdown.

The section is hidden until it is enabled in **Settings → Usage**. It requires the [CodexBar CLI](https://github.com/steipete/codexbar):

1. Install the CodexBar CLI and complete its provider setup so that the `codexbar` command runs in a terminal.
2. In **Settings → Usage**, turn on **Show Usage in Monitor** and configure CodexBar. Leave **codexbar path** empty to auto-detect the binary on `PATH` and in common install locations, or pick it with **Browse…**. The detected binary and version are shown under the field.
3. Which providers appear follows the enabled flags in `~/.config/codexbar/config.json` — VINTAGE displays whatever `codexbar dashboard` reports. To add Claude Code, run `codexbar config enable --provider claude`.

While Monitor and the app window are visible, VINTAGE re-runs `codexbar dashboard` at the configured interval (60–600 seconds, adjusted in 10-second steps in Settings). A refresh control is always available. A provider that fails to report shows its error in place of its usage, and windows that CodexBar marks as idle (model families without usage) are hidden. Quota data comes from the local CodexBar installation; VINTAGE does not talk to provider APIs itself.

## Attention monitoring

Choose a monitoring mode from the menu at the top of each terminal. Workspace rows show how many terminals need attention. Expand **Attention history** below Projects to see resolved or dismissed alerts. Open the terminal from a toast, history entry, or desktop notification.

| Mode            | Behavior                                                                                                                                                                                                                                                                                                                                                                               |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Monitor`       | Typically evaluates after output settles and when a command exits; it is not a continuous polling mode.                                                                                                                                                                                                                                                                                |
| `Mute`          | Monitors like `Monitor` and keeps Attention indicators and suppresses desktop notifications.                                                                                                                                                                                                                                                                                           |
| `Always Notify` | Sends desktop notifications regardless of severity thresholds or app activity. App-level notifications must still be enabled.                                                                                                                                                                                                                                                          |
| `Agent Monitor` | With Jev configured, evaluates active agent work (10-second base interval by default; configurable from 5 to 300 seconds). If output stays unchanged, the interval doubles up to six times the configured value and resets when output resumes. Shows `Thinking` while output streams and detects completed turns and input requests. The `Thinking` indicator also works without Jev. |
| `Errors Only`   | Does not call Jev. Detects non-zero command exits and clear error output; ordinary completion and warnings do not trigger Attention.                                                                                                                                                                                                                                                   |
| `Ignore`        | Stops monitoring and Attention notifications for this terminal.                                                                                                                                                                                                                                                                                                                        |

In `Monitor`, `Mute`, and `Always Notify`, output is evaluated after it settles (default debounce: 800 ms) and when a command exits. While output continues, Jev reevaluations are rate-limited to at least five seconds apart. Thresholds for Attention items and desktop notifications can be adjusted in **Settings → Attention**.

## Jev semantic analysis

Jev is an optional integration with the [TypeSafe JavaScript SDK](https://docs.typesafe.ai/sdk/javascript). It classifies recent terminal output when local rules cannot confidently determine what a command is doing. VINTAGE can report:

- `Completed`, `Failed`, `Waiting input`, and `Waiting external`
- `Warning`, `Thinking / Busy`, and `Running / Unknown`

Jev also estimates severity from 0–4 and whether action is needed. If the result is ambiguous, VINTAGE prefers a reliable local result. If the service is unavailable, terminal interaction remains unblocked and local classification is used.

### Data and privacy

Jev requests include a command name with values that appear secret masked, the workspace name, exit code, elapsed time, and the last 40 lines of terminal output (up to 4,000 characters). Full paths, environment variables, and the full terminal scrollback are not sent. Requests are limited to 2 per second and 30 per minute across the app, with a 10-second timeout.

### Configure Jev

1. Open **Settings → Integrations**.
2. Enter and save a Jev API key.

The key is encrypted using the operating system’s secure credential store, such as Keychain or Secret Service, and is not passed to the Renderer process. If secure storage is unavailable, set `TYPESAFE_API_KEY`; a saved key takes precedence. Changes take effect in running terminals without restarting the app.

For classification logs, fully quit VINTAGE and run `VINTAGE_JEV_DEBUG=1 pnpm dev`. Logs show whether the integration is enabled, classification reasons, and skipped evaluations; they do not include the request body or API key.

## Settings and saved data

Panels independently enables Files, Review, Notes, Board, Monitor, Sessions, and Browser. Disabled tabs cannot be opened through shortcuts or the command palette. Tab toggles can be reassigned in Settings → Shortcuts: Files defaults to `Ctrl+Alt+E`, Review to `Ctrl+Alt+G`, Monitor to `Ctrl+Alt+U`, Sessions to `Ctrl+Alt+Y`, and Browser to `Ctrl+Alt+B`.

Settings changes are saved automatically. Invalid URLs are not saved. Jev API keys still require the dedicated Save API key or Clear saved key action.

Settings cover appearance and UI size, terminal font and scrollback, shell, browser, Attention, shortcuts, Jev integration, the usage panel (CodexBar), and updates.

On Linux, VINTAGE applies AppImage updates directly. For `.deb` installs, installing a downloaded update asks for system authorization once (`pkexec`) and applies it, then VINTAGE offers to restart; if authorization is unavailable or fails, it opens the downloaded package with the system package installer — complete the installation there and restart VINTAGE. If no package installer is available, Settings shows a `sudo apt install` command for the downloaded package.

Attention thresholds, monitoring intervals, and per-terminal modes are stored in `attention-settings.json` in the operating system’s user data directory. A terminal’s monitoring mode is matched using a hash derived from its workspace path, Space title, and terminal title; project paths and logs are not stored there as plain text. Other interface preferences are stored separately.

Workspace and Space details, pane layouts, and open file paths are stored separately in `workspace-state.json`. It contains project paths and relative file paths needed for restoration. If a project folder is missing, its Space information is retained so you can locate the folder again or remove the project. Terminal processes and output are not saved.

### Appearance and custom themes

Open **Settings → Appearance**. **Color scheme** selects System (follows OS appearance changes), Light, or Dark independently of the palette. **Themes** includes Vintage, Graphite, Ocean, Grove, Iris, and Ember. Select the round sun or moon preview to assign a palette to light or dark appearance; the ring marks each selected palette. Light and dark can use different themes. Selecting a palette keeps the current appearance mode.

The theme actions are icon buttons with descriptions on hover:

- **Create theme** (palette icon) creates an editable copy of the selected dark palette.
- **Import theme** (upload icon) reads a VINTAGE theme JSON file and adds an editable copy.
- **Duplicate** (copy icon on each card) creates an editable copy of that theme.

Custom cards provide **Edit**, **Export**, and **Delete**. Edit the name, light background, dark background, and accent color. Text and borders are generated automatically. Color changes save immediately; the name saves when its field loses focus. Select the custom palette's sun/moon preview to apply it. Theme changes update existing terminals without recreating their sessions. Deleting a selected custom theme restores Vintage for the affected appearance.

**Export** downloads `vintage-theme.json`. Import accepts VINTAGE JSON with a non-empty `name` (up to 60 characters) and six-digit hex `light`, `dark`, and `accent` colors, as in the example below. Up to 100 custom themes can be saved; import files must be at most 64 KiB. Themes and appearance preferences are stored locally with the interface settings and restored on restart. Existing Graphite settings retain their dark palette.

Import also accepts T3 Code v1 theme JSON, including files from T3 Skins. Supported colors include the background, text, sidebar, and terminal. HEX and OKLCH colors are supported, and translucent colors are composited over the theme background. Supported colors include chat bubbles, code, the send button, and the toolbar. Supported background gradients from T3 CSS appear in the workspace and chat with their layer positions, sizes, and repeat settings. Images, animations, and other CSS rules are excluded.

Use **Workspace background** to set a PNG, JPEG, or WebP image up to 16 MiB and adjust panel opacity and background blur. The image is stored on this device and shared across workspaces. Opacity and blur affect chat and terminal panes, including the terminal text viewport. The file viewer uses its regular background.

```json
{
  "name": "Nightfall",
  "light": "#f7f3fc",
  "dark": "#211b30",
  "accent": "#a180dc"
}
```
