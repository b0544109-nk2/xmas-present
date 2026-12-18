# クリスマス会 プレゼント交換ガチャ

名前をえらんでガチャを回すと、「だれのプレゼントをもらうか」が決まります（自分は出ない・かぶらない）。

- `index.html?role=screen` … プロジェクター用（最初に「🔊 効果音ON」をクリック）
- `index.html?role=player` … 参加者のスマホ（スクリーンにQRが出ます）
- `index.html?role=host` … 司会用（代わりに引く・取り消し・やり直し）
- 部屋を分けたいときは `&room=好きな名前` を付ける（初期値は `present`）

データは xmas-quiz と同じ Firebase（`rooms/` 配下）を使います。2027-01-01 に自動で閉じます。
参加者は `app.js` の `PEOPLE`、アイコンは `icons/<Xアカウント名>.jpg`。
