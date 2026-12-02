# Routine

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
| `widget/RoutineWidget.js` | Scriptable 用ウィジェット（Parameter: `today` / `todo` / `todo:リスト名` / `next`） |
| `manifest.webmanifest`, `*.png` | ホーム画面アプリ用の設定とアイコン |

`fb.js` は `firebase@10.14.1` を esbuild でまとめたものです。
