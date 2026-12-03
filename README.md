# gliiint

毎日のルーティンを、ステップごとに進めて記録する Web アプリ（PWA）です。

- ステップごとの開始・完了ボタンとタイマー、フォーカスモード
- カレンダーと週ごとの予定（曜日指定）
- リマインダー（Google カレンダー連携・.ics 書き出し）
- 日本語 / English 切り替え
- 背景画像とガラス表現のカスタマイズ
- ToDo ボード（Trello 風のリスト・カード・チェックリスト・期限・ラベル）
- 週間・月間の達成率と推移
- Firebase（メール / パスワード）でログインすると端末間で同期
- Scriptable 用ホーム画面ウィジェット（`widget/RoutineWidget.js`）

## 使い方

GitHub Pages で公開した URL を iPhone の Safari で開き、共有ボタン →「ホーム画面に追加」。

## 構成

| ファイル | 役割 |
|---|---|
| `index.html` | アプリ本体 |
| `fb.js` | Firebase SDK（app / auth / firestore）を 1 ファイルにまとめたもの |
| `sw.js` | オフライン用のサービスワーカー |
| `tools/notion-weekly.mjs` | 週次記録を Notion に書き込むスクリプト（GitHub Actions から実行） |
| `widget/RoutineWidget.js` | Scriptable 用ウィジェット（Parameter: `today` / `todo` / `todo:リスト名` / `next`） |
| `manifest.webmanifest`, `*.png` | ホーム画面アプリ用の設定とアイコン |

`fb.js` は `firebase@10.14.1` を esbuild でまとめたものです。

## Notion 週次記録

`.github/workflows/notion-weekly.yml` が毎週日曜 6:00（日本時間）に先週（日〜土）の記録を Notion のデータベースへ追加します。
必要な GitHub Secrets：`GLIIINT_EMAIL`、`GLIIINT_PASSWORD`、`NOTION_TOKEN`。
ログには件数だけを出し、ルーティン名や ToDo の内容は出しません（公開リポジトリのため）。
