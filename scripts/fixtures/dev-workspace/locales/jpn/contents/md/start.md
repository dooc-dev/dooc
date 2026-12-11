# dooc playground

書き手は資料に合う道具を選び、必要なところで原本を参照します。人も AI も、同じ資料を自分の問いに沿ってたどれます。このプレイグラウンドでは、保存した変更をエディターとリーダーの両方で確かめられます。

## ドキュメントの各章

- [README.md](contents/md/README.md) — dooc のインストール、起動、公開の手順を確認する。
- [Getting Started](contents/md/index.md#getting-started) — dooc をインストールしてエディターを起動する。
- [Concept](contents/md/concept.md) — 書き手と読み手が同じ原本を使うという考え方を知る。
- [Usage](contents/md/usage.md) — 執筆、編集、公開の手順を調べる。
- [Specification](contents/md/reference.md) — 構文、設定、動作仕様を確認する。
- [UseCases](contents/md/samples.md) — 障害対応や設計判断をサンプルでたどる。
- [AGENTS.md](contents/md/AGENTS.md) — コーディングエージェント向けのリポジトリの作業ルールを読む。

## プレイグラウンドの実例

- [Features](contents/md/features.md) — 機能の実例と、実装済み・計画中・未実装の全機能レコード。
- [Project delivery](contents/md/atlas.md) — JSON・YAML・TOML の関連レコードを持つ架空のプロジェクト。
- [Formats](contents/md/collections.md) — 画像・動画・コード・図・表・文書のコレクション。
- [Library](contents/md/library.md) — URL 参照、リンクプレビュー、プロジェクト skill、ローカル連携。

## 各ページで試せること

| 開くページ | 試す機能 |
| --- | --- |
| [Features](contents/md/features.md#feature-status) | 全機能レコードの検索、状態・分類での絞り込み、残っている課題の確認 |
| [編集用ページ](contents/md/playground.md) | Markdown の編集・保存・取り消し、見出しの折りたたみ、リンク移動 |
| [ブロックの実例](contents/md/blocks.md) | Mermaid、graphth、schemath、コールアウト、用語、CSV・TSV |
| [ファイル埋め込み](contents/md/embeds.md) | 共通ファイルの編集、行範囲の指定、表の並べ替え |
| [メディアギャラリー](contents/md/media.md) | 画像・動画・HTML・PDF・CAD の拡大、移動、再生、ダウンロード |
| [draw.io の図](contents/svg/hosting.drawio.svg) | 元の図データを保持する SVG の確認 |
| [フォーム](contents/md/form-controls.md) | 日付、選択肢、数値、真偽値、配列、入れ子、入力検証、スキーマ編集 |
| [レコード埋め込み](contents/md/form-controls.md#embedded-records) | カード・リスト・表の切り替え、条件による絞り込み、表示フィールドの選択 |
| [Formats](contents/md/collections.md) | グリッドの縦横数、フォルダ絞り込み、並べ替え、ページ切り替え、プレビュー |
| [テーマと言語](contents/md/variants.md) | 明暗テーマの比較、このページの英語・日本語・中国語切り替え |
| [フォントと構文](contents/md/playground.md#custom-highlighting) | 同梱フォントと taskplan の構文強調 |
| [整形と検証](contents/md/playground.md#format-and-validate) | Shift+Alt+F による JSON 整形、警告とエラーの確認 |
| [Library](contents/md/library.md) | マウス・キーボードでのリンクプレビュー、参照元とサンプル skill の確認 |
| [ローカル連携](contents/md/integrations.md) | チケット編集、レビュー、返信、リアクション、デモのサインイン |
| [履歴](contents/md/history.md) | main と example の比較、変更の確認、文書バージョンの切り替え |
| [エディター](contents/md/editor.md) | 検索、アップロード、ファイル名変更、移動、参照の確認 |
| [設定](contents/md/manifest-editor.md) | ページ追加・並べ替え、Format・Library 設定、YAML との比較 |
| [ワークスペース](contents/md/workspaces.md) | ペイン追加、ブランチ作成、別クライアントの接続 |
| [LLM](contents/md/llm.md) | 選択範囲・ファイル・`$review-playground` の添付と、送信前の内容確認 |
| [MCP と公開](contents/md/integrations.md#mcp-and-export) | 選んだアシスタントの接続、ソース出力、reader のビルド |

開発サーバーの起動中は **Features → Iframe test page** で埋め込みサイトを試せます。明暗テーマを比較し、**Features → dooc.dev** では外部サイトの表示も確認できます。

## プロジェクトの各ページ

- [概要](contents/md/atlas.md) — チーム・プロジェクト・関連レコード。
- [ロードマップ](contents/md/roadmap.md) — 日付・優先度・進捗・マイルストーン。
- [作業と受け入れ条件](contents/md/workflow.md) — 課題・状態変更・受け入れ条件。
- [判断とレビュー](contents/md/decisions.md) — 決定事項と関連する作業。
- [レコードモデル](contents/md/atlas-records.md) — JSON・YAML・TOML をまたぐスキーマの関係。

## ガイドと使い方

[Markdown](contents/md/markdown.md)、[レコード](contents/md/records.md)、[公開](contents/md/publishing.md)、[設定仕様](contents/md/manifest.md)、[コマンド](contents/md/cli.md)、[開発](contents/md/development.md) の各ガイドを参照してください。翻訳のないページは英語で表示されます。

[最初のタスク](contents/task/first.task) を編集して保存し、**Features → Form controls → Tasks** で結果を確認してみてください。Git と Version の操作も試せます。

`mise run editor` または `mise run reader` を起動し直すと、そのアプリのサンプルは初期状態に戻ります。起動中のホットリロードでは編集内容が維持されます。既定のポートは editor が 2000、reader が 2001 です。`--port 4900` で起動するアプリのポートを変更できます。

レコードとサービスの利用者は架空のものです。ローカルのプラグイン実例に外部アカウントは不要です。LLM の応答、外部 Git、MCP クライアントには自分で選んだ接続を使います。未実装の機能は Features の状態で確認できます。
