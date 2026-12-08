# VINTAGE Rex ターミナル連携 設計書

Linux 環境において [Superlogical Rex](https://www.superlogical.com/rex/) の永続ターミナルを VINTAGE 内の Space / Pane として起動・再接続・監視するための実装アーキテクチャをまとめます。ユーザー向けの導入手順と操作方法は [機能と画面のガイド（Rex terminals）](FEATURES_JP.md#rex-terminals-linux) を参照してください。

---

## 1. 概要と設計方針

VINTAGE の標準ターミナル（`TerminalPanel` + `terminalManager.ts`）は Electron Main プロセスが `node-pty` で直接シェルを所有するため、アプリ終了時にプロセスも終了します。一方、**Rex ターミナル**はプロセスの所有権をローカルの **Rex 個人サーバー**へ委譲し、VINTAGE は以下の 2 系統のインターフェースで連携します。

1. **制御・監視プレーン（`rexManager.ts` → `rex` CLI）**
   - `rex api call` / `rex events` / `rex capture` / `rex server status` を使い、セッション・ブロックの生成、状態監視、出力スナップショット取得、終了を行う。
2. **対話入出力プレーン（`rexTerminal.ts` → `node-pty` → `rex-attach`）**
   - ローカルの `rex-attach` ヘルパーを `node-pty` 配下で起動し、Rex サーバーの Unix ドメインソケット上の対象ブロックへアタッチする。xterm.js との入出力・リサイズを IPC 経由で中継する。

この分離により、以下を実現しています。

- VINTAGE の Space / Pane を「Keep in background」で閉じても、あるいは VINTAGE 自体を終了しても、Rex 上のシェルや AI エージェントは稼働し続ける。
- 保存された Space を開き直すと、同じ `runId` に対応する Rex ブロックへ自動再接続する。
- iPhone / iPad 版 Rex アプリから SSH（または Tailscale 経由 SSH）で同一セッションへ接続し、作業を引き継げる。

---

## 2. 全体アーキテクチャ

```mermaid
flowchart LR
  subgraph Renderer[Renderer: React]
    App[App.tsx<br/>Space/Pane管理・状態統合]
    Dialog[RexDialog / RexCloseDialog]
    Panel[RexTerminalPanel<br/>xterm.js + 色変換]
    Hook[useRexAttention<br/>一覧・トースト・OS通知]
    App --> Dialog
    App --> Panel
    Hook --> App
  end

  subgraph Preload[Preload]
    Bridge[DesktopBridge<br/>rex:* IPC]
  end

  subgraph Main[Electron Main]
    Manager[RexManager<br/>セッション管理・イベント購読]
    Term[rexTerminal<br/>アタッチ管理・出力バッチ]
    Store[(userData/<br/>rex-sessions.json)]
    Manager <--> Store
  end

  subgraph LocalHost[Linux Host]
    RexCli[rex CLI<br/>api call / events / capture]
    Attach[rex-attach<br/>node-pty 配下]
    Server[(Rex 個人サーバー<br/>Unix Socket)]
    RexCli <--> Server
    Attach <--> Server
  end

  Mobile[iPhone / iPad<br/>Rex App] -. SSH / Tailscale .-> Server

  Dialog <--> Bridge
  Hook <--> Bridge
  Panel <--> Bridge
  Bridge <--> Manager
  Bridge <--> Term
  Manager --> RexCli
  Term --> Attach
```

---

## 3. ファイル構成と責務

| ファイル | レイヤー | 主な責務 |
| :-- | :-- | :-- |
| [`src/shared/rex.ts`](../src/shared/rex.ts) | Shared | 起動種別（`RexLaunchKind`）、状態（`RexStatus`）、`RexRun`、`RexUpdate` 型と表示ラベル |
| [`src/shared/desktop.ts`](../src/shared/desktop.ts) | Shared | `rex:*` IPC チャンネル、`DesktopBridge` メソッド、`WorkspacePaneSnapshot`（`kind: "rex"`）、`AttentionNotificationTarget`（`targetRex`） |
| [`src/preload/index.ts`](../src/preload/index.ts) | Preload | Rex 用の invoke / イベント購読 API の公開 |
| [`src/main/rexManager.ts`](../src/main/rexManager.ts) | Main | Rex サーバー検証、セッション／ブロック管理、永続化、`rex events` 監視、状態集約、キャプチャ、停止 |
| [`src/main/rexTerminal.ts`](../src/main/rexTerminal.ts) | Main | `rex-attach` ヘルパー検出・検証、`node-pty` によるアタッチ管理、出力バッチ送信、自動クリーンアップ |
| [`src/main/index.ts`](../src/main/index.ts) | Main | `registerRexIpc` 登録、`before-quit` 時の dispose、`targetRex` 通知ペイロードの検証とクリック転送 |
| [`src/main/workspaceState.ts`](../src/main/workspaceState.ts) | Main | `kind: "rex"` ペイン（`runId`）の保存・復元バリデーション |
| [`src/renderer/components/RexTerminalPanel.tsx`](../src/renderer/components/RexTerminalPanel.tsx) | Renderer | xterm.js 端末表示、遅延アタッチ、再接続 UI、テーマ・壁紙連動 |
| [`src/renderer/lib/rexTerminalColors.ts`](../src/renderer/lib/rexTerminalColors.ts) | Renderer | `rex-attach` の解決済み RGB SGR を xterm デフォルト前景色／背景色（`39`/`49`）へ変換 |
| [`src/renderer/components/RexDialog.tsx`](../src/renderer/components/RexDialog.tsx) | Renderer | プログラム選択・新規起動、既存ラン一覧、出力プレビュー、停止確認 |
| [`src/renderer/components/RexCloseDialog.tsx`](../src/renderer/components/RexCloseDialog.tsx) | Renderer | Space / Pane 閉鎖時の「Keep in background」／「Stop terminal」選択ダイアログ |
| [`src/renderer/hooks/useRexAttention.ts`](../src/renderer/hooks/useRexAttention.ts) | Renderer | `RexUpdate` 購読、Attention 項目生成、トースト（最大 4 件）、OS デスクトップ通知、dismiss 管理 |
| [`src/renderer/lib/agentStatus.ts`](../src/renderer/lib/agentStatus.ts) | Renderer | `RexStatus` からサイドバー用 `AgentNavigationState` へのマッピング（`rexAgentStatus`） |
| [`src/renderer/App.tsx`](../src/renderer/App.tsx) | Renderer | Rex Space の開閉、Monitor セッションとの状態補完・重複通知抑止、通知クリック遷移 |
| [`src/renderer/components/Sidebar.tsx`](../src/renderer/components/Sidebar.tsx) | Renderer | 単一 Rex ペインの Space を `Rex` ラベルで表示、Attention ソース `rex` 対応 |

---

## 4. データモデルと永続化

### 4.1. 共有型（`src/shared/rex.ts`）

- **起動種別（`RexLaunchKind`）**: `shell`, `claude`, `codex`, `grok`, `agy`, `opencode2`
  - `shell` 以外は `command: [kind], interactive: true` で起動する。
- **状態（`RexStatus`）**:
  - 待機・実行系: `pending`, `running`
  - 要確認（アラート対象）: `waiting_permission`, `waiting_answer`, `waiting_auth`, `waiting`, `failed`
  - 終了・異常系: `completed`, `stopped`, `missing`, `disconnected`
- **ラン表現（`RexRun`）**:
  - `id`（UUID）, `workspaceId`, `kind`, `status`, `changedAt`
  - 任意フィールド: `exitCode`, `processPids`（`child.pid` / `foreground.pid`）, `reportingPids`（Rex の `program_status` レコードが 1 件以上ある場合の PID 一覧）

### 4.2. 永続化ファイル

| データ | 保存先 | 所有者 | 内容・仕組み |
| :-- | :-- | :-- | :-- |
| Rex ラン一覧 | `userData/rex-sessions.json` | `RexManager`（Main） | `{ version: 1, endpoint, runs: StoredRun[] }`。一時ファイル（`.tmp`）へ `0600` で書き込み後 `renameSync` で原子的に置換。起動時の `endpoint` が一致しないファイルは別サーバー向けとして読み込まない。 |
| Pane 配置 | `userData/workspace-state.json` | `workspaceState`（Main） | `WorkspacePaneSnapshot` として `{ id, title, kind: "rex", runId }` を保存。再起動後に同じ `runId` で再アタッチする。 |

---

## 5. セッション管理と状態監視（`RexManager`）

### 5.1. 前提チェックと環境分離

- **対象プラットフォーム**: Linux のみ（非 Linux では IPC がエラーまたは空一覧を返す）。
- **対象 Workspace**: `kind === "project"` の登録済み Project のみ（Home では不可）。
- **環境変数サニタイズ（`rexSettings()`）**:
  - 起動時の `REX_SERVER` が `unix:///` で始まる場合のみエンドポイントとして `-S <endpoint>` に明示引き継ぎする。
  - 子プロセス環境から `REX_SERVER`, `REX_BLOCK`, `REX_SESSION`, `REX_CLIENT` を削除し、ネスト実行時の意図しないセッション混線を防ぐ。
- **共通 CLI フラグ**: すべての `rex` 呼び出しに `--autostart=false --timeout 4s` を付与し、VINTAGE が勝手にサーバーを起動しない設計としている。
- **ヘルスチェック（`check()`）**:
  - `rex api call server.version` を実行し、`api_revision >= 31` を要求する。
  - 起動時（`launch()`）には追加で `checkRexTerminalHelper()`（`rex-attach --version`）と `localSocket()`（`rex server status --json` の `endpoint` が `unix:///` であること）を事前検証する。

### 5.2. プロジェクト単位のセッション紐づけと冪等起動

Rex 側のセッションは **VINTAGE の Project 単位**で 1 つ作成・再利用します。

- **セッションラベル**: `VINTAGE · ${workspace.name.slice(0, 48)} · ${sha256(workspaceId).slice(0, 16)}`
- **ブロックラベル**: `${rexLaunchLabels[run.kind]} · ${run.id}`
- **起動フロー（`launch()`）**:
  1. 同一 `workspaceId` に対する同時起動を `launching` Set で排他制御する。
  2. 未確定ラン（同一 `workspaceId`・`kind` で `blockId` 未取得かつ未停止の `StoredRun`）があれば再利用し、なければ新規 UUID で `StoredRun` を作成して先に永続化する。
  3. 既存セッション内に同一 `blockLabel` のブロックが既に存在する場合はそれを紐づけて即返却する（タイムアウト等で確認漏れになった起動の **reconcile**）。
  4. セッションが無ければ `session.create`（`idempotency_key: label`）で作成する。
  5. `session.new_window`（`idempotency_key: run.id`, `flavor: "com.superlogical.terminal.shell"`, `options.exit.on_completion: false`）でブロックを作成し、`blockId` を保存する。

### 5.3. イベント駆動 + ポーリングの状態同期

```text
rex events --all --json (常駐子プロセス)
  ├─ session_destroyed / block_closed / program_status_changed / program_status_removed / child_exited
  └─> schedule(live, 100ms デバウンス)
        └─> refresh()
              ├─ session.list / session.list_blocks
              ├─ com.superlogical.terminal.program_status & .process を並列取得
              ├─ 状態判定 → visible 更新・通知対象 runId 抽出
              └─ 完了後、10 秒タイマーで次回フォールバック refresh を予約
```

- **状態判定の優先順位**:
  1. `process.last_exit.exit_code` が存在する場合は `0` → `completed`、非 0 → `failed`。
  2. 実行中は `program_status.records` を評価する：
     - `state === "blocked"`: `kind` に応じて `waiting_permission` / `waiting_answer` / `waiting_auth` / `waiting`
     - `state === "error"` → `failed`
     - `state === "working"` → `running`
     - `state === "done"` → `completed`
     - レコード無し → `running`
  3. セッションまたはブロックが消失している場合、`blockId` 確定済みなら `missing`、未確定なら `pending`。
  4. Rex サーバーとの通信に失敗した場合は `blockId` 確定済みの稼働中ランを `disconnected` へ遷移させ、イベントプロセス終了時は 1.5 秒後に再接続を試みる。
- **通知トリガー**:
  - 初回同期や `disconnected` からの復帰直後の誤通知を避けるため、`(live || healthy)` かつ前回状態が `disconnected` 以外で、非アラート → アラート（または `waiting*` ↔ `failed` 間の遷移）になったときのみ `notify` に `run.id` を含める。

### 5.4. 出力キャプチャと停止

- **出力キャプチャ（`capture()`）**: `rex capture -s <sessionId> -b <blockId> --trim` を実行し、末尾 **48 KiB** までを返す。
- **停止（`stop()`）**: `block.close` を呼び出す。既に存在しない（`not_found` / `session_not_found`）場合も正常終了として扱い、`stopped = true` を永続化する。

---

## 6. 対話ターミナルのアタッチと描画（`rexTerminal.ts` / `RexTerminalPanel.tsx`）

### 6.1. `rex-attach` ヘルパーの解決と PTY ブリッジ

`rexTerminal.ts` は以下の順序で実行可能な `rex-attach` を探索します。

1. 未パッケージ開発ビルド時のみ `node_modules/.bin/rex-attach`
2. `~/.local/bin/rex-attach`
3. `PATH` に含まれる絶対パス配下の `rex-attach`

アタッチ時は `node-pty` で以下を起動します：

```text
rex-attach --socket <unix-socket> --session <sessionId> --block <blockId> --no-inherit-theme --images off
```

- **所有者バインド**: 内部マップのキーを `${event.sender.id}:${attachmentId}` とし、`attachmentId` は UUID 形式を検証する。
- **出力バッチング**: `pty.onData` の出力を **8 ms** または **32 KiB** 単位でまとめて `rex:output` へ送信する。
- **入力・サイズ検証**: リサイズは `cols`/`rows` ともに整数 `1..500`、書き込みは最大 **1 MiB** に制限する。
- **自動解放**: `WebContents` の `destroyed`、`render-process-gone`、メインフレームの `did-start-navigation` で `pty.kill()` とマップ削除を自動実行する。

### 6.2. 遅延アタッチ・テーマ適用・色変換

- **遅延アタッチ**: `RexTerminalPanel` はペインが初めて `visible` になるまでアタッチを遅延（`opened` state）し、非表示 Space による不要な `rex-attach` プロセス生成を防ぐ。
- **テーマと壁紙の適用（`rexTerminalColors.ts`）**:
  - `rex-attach` は `--no-inherit-theme` 指定時でも、セルのデフォルト前景色・背景色を 24bit RGB SGR（`ESC[0;38;2;R;G;B;48;2;R;G;Bm`）として出力する。
  - そのまま xterm.js へ流すと VINTAGE のテーマ色や半透明壁紙が塗り潰されるため、`createRexTerminalColors()` がフルリペイント直前（`ESC[2J` の直前）の SGR ペアをデフォルト前景色・背景色として記憶し、一致する色指定を `39`（デフォルト前景）/ `49`（デフォルト背景）へ書き換える。
  - チャンク境界で分断された ANSI シーケンスは `pending` バッファへ持ち越し、欠損を防ぐ。
- **再接続**: `rex-attach` が終了すると `disableStdin = true` にしてステータスを `Detached` に切り替え、ヘッダーの **Reconnect** ボタンで新しい `attachmentId` を発行して再アタッチできる。

---

## 7. Attention・通知・サイドバー状態統合

### 7.1. Attention と OS 通知（`useRexAttention.ts`）

- アラート状態（`waiting*` または `failed`）のランを `attentionLevel: 3`、`source: "rex"` の `SidebarAttentionItem` に変換し、通常の端末 Attention と合流させて優先度・更新時刻順に表示する。
- 各イベントは `rex:${run.id}:${run.status}:${run.changedAt}` のインシデントキーで識別し、dismiss やトーストの消去（状態変化時の自動クローズ含む）を管理する。
- トーストは最大 4 件まで保持し、OS デスクトップ通知は `targetRex: { workspaceId, rexRunId }` を付けて Main へ依頼する。通知または Attention 項目をクリックすると該当 Project の Rex ターミナル（または `RexDialog`）へ遷移する。

### 7.2. サイドバー表示と Monitor 連携（`App.tsx` / `Sidebar.tsx`）

- **Space ラベル**: ペインが 1 つだけで `kind === "rex"` の Space は、サイドバー上で **Rex** と表示する。
- **エージェントバッジとステータス**:
  - `kind !== "shell"` の Rex ランは、`agy` → `antigravity`、`opencode2` → `opencode`、その他は同名としてエージェントバッジを表示する。
  - 基本状態は `rexAgentStatus(run)` で `TerminalAttentionStatus` へ変換する。
  - Rex 自身が `program_status` を報告していない（`reportingPids` が空）かつ `status === "running"` の場合は、`run.processPids` と `monitorSnapshot.sessions` の PID を突き合わせて Monitor 側の状態検出で補完する。
- **重複通知の抑止**:
  - `program_status` を報告しているプロセスの `reportingPids` を `useMonitorSessionNotifications` へ渡し、Rex と Monitor の両方から二重に待機通知が出ることを防いでいる。

---

## 8. IPC 契約とセキュリティ境界

### 8.1. IPC チャンネル一覧

| チャンネル | 方向 | 用途 |
| :-- | :-- | :-- |
| `rex:list` | Renderer → Main | 現在の `RexUpdate` 取得と購読登録 |
| `rex:check` | Renderer → Main | Rex CLI・サーバー接続・API revision 検証 |
| `rex:launch` | Renderer → Main | セッション／ブロック作成と `runId` 返却 |
| `rex:capture` | Renderer → Main | 出力スナップショット取得（最大 48 KiB） |
| `rex:stop` | Renderer → Main | `block.close` によるプロセス終了 |
| `rex:updated` | Main → Renderer | ラン一覧と通知対象 `runId[]` のプッシュ配信 |
| `rex:attach` | Renderer → Main | `rex-attach` 起動と PTY アタッチ |
| `rex:detach` | Renderer → Main | アタッチ終了（`rex-attach` のみ終了、本体は継続） |
| `rex:write` | Renderer → Main | 端末入力送信 |
| `rex:resize` | Renderer → Main | 端末リサイズ |
| `rex:output` | Main → Renderer | 端末出力バッチおよび終了コード配信 |

### 8.2. セキュリティ境界

- すべてのハンドラーで `assertTrustedSender`（送信元ウィンドウ検証）と Linux プラットフォームチェックを実施する。
- 外部コマンド（`rex` / `rex-attach`）はすべて `execFile` または `spawn` に引数配列で渡し、シェル解釈を経由しない。
- `localSocket()` によりアタッチ先は `unix:///` のローカル Unix ソケットのみに限定する。
- `rex-sessions.json` は `0600` パーミッションで保存する。

---

## 9. UI 操作フロー

1. **起動・再表示（`RexDialog`）**:
   - 左サイドバーの **New Rex** から開き、マウント時に `checkRex` を実行する。
   - **Launch in Rex** で `launchRex` → `openRexTerminal` を実行し、Space として開く（既に同一 `runId` のペインがあればそこへフォーカス移動）。
   - 既存ラン一覧からは **Open terminal**、**Preview output**（`captureRex`）、**Stop terminal**（2 段階確認付き `stopRex`）を実行できる。
2. **閉じる操作（`RexCloseDialog`）**:
   - 停止済み（`stopped`）または消失済み（`missing`）以外の Rex ペインを含む Space / Pane を閉じようとすると確認ダイアログを表示する。
   - **Keep in background**: ビューだけ閉じて `detachRex` を実行（Rex サーバー上のプロセスは継続）。
   - **Stop terminal**: 対象の全 `runId` に `stopRex` を実行してからビューを閉じる。

---

## 10. テストとパッケージ構成

- **単体テスト**: [`tests/RexTerminalColors.test.ts`](../tests/RexTerminalColors.test.ts)（SGR 色変換とチャンク境界の検証）、[`tests/App.test.tsx`](../tests/App.test.tsx)、[`tests/AttentionUi.test.tsx`](../tests/AttentionUi.test.tsx)
- **E2E スモークテスト**: [`tests/e2e/rex-smoke.mjs`](../tests/e2e/rex-smoke.mjs)（モック／実環境での Rex 起動・アタッチ・状態遷移の検証）
- **Linux `.deb` パッケージ**: [`electron-builder.config.mjs`](../electron-builder.config.mjs) では Electron のシステムライブラリ依存のみを宣言し、`rex` と `rex-attach` は利用者が別途導入する前提としている。
