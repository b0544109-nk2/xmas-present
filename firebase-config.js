// Firebase（プロジェクト xmas-quiz-7f2f9）。
// Realtime Database はログインを使わないので、DB の URL だけで接続できる（APIキー不要）。
// 読み書きできるのは rooms/ の下だけ、2027-01-01 09:00 JST まで（Firebase コンソールのルールで設定済み）。
// null にするとローカルモード（同じPCのタブ同士だけ）になる。
export const firebaseConfig = {
  projectId: "xmas-quiz-7f2f9",
  databaseURL: "https://xmas-quiz-7f2f9-default-rtdb.asia-southeast1.firebasedatabase.app",
};
