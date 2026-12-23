// 司会がクイズ ⇄ ガチャを切り替える仕組み（xmas-quiz と xmas-present で同じファイルを使う）。
// 「いま映すのはどっち」を Firebase の rooms/stage-<クイズの部屋>/mode に置き、
// スクリーン・参加者・司会の全画面がそれを見て、違うほうにいたら自動で移動する。
import { openStore } from "./store.js?v=7";

const APPS = {
  quiz: { path: "/xmas-quiz/", label: "❓ あらすじクイズ" },
  gacha: { path: "/xmas-present/", label: "🎁 プレゼント交換ガチャ" },
};

// クイズの部屋 xmas ⇔ ガチャの部屋 present。練習用は test ⇔ test-present のように対になる
function rooms(app, room) {
  const quiz = app === "quiz" ? room : room === "present" ? "xmas" : room.replace(/-present$/, "");
  return { quiz, gacha: quiz === "xmas" ? "present" : quiz + "-present" };
}

export async function initStage(app, room, role) {
  const q = new URLSearchParams(location.search);
  if (!role || q.get("bus") === "parent") return; // トップページとデモの中では何もしない
  const pair = rooms(app, room);
  const st = await openStore("stage-" + pair.quiz);

  const go = (mode) => {
    const u = new URL(location.origin + APPS[mode].path);
    u.searchParams.set("room", pair[mode]);
    u.searchParams.set("role", role);
    if (q.get("as")) u.searchParams.set("as", q.get("as"));
    location.replace(u.href);
  };

  let bar;
  if (role === "host") {
    const css = document.createElement("style");
    css.textContent = `
      .stagespace { height: calc(130px + env(safe-area-inset-bottom, 0px)); }
      .stagebar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
        padding: 10px max(12px, env(safe-area-inset-left, 0px)) calc(10px + env(safe-area-inset-bottom, 0px)); background: #081a10ee; border-top: 1px solid #ffffff22; }
      .stagebar button { font: inherit; font-weight: 800; font-size: 13px; padding: 14px 4px; border-radius: 12px; border: 2px solid #ffffff33; background: #ffffff14; color: #fff; cursor: pointer; }
      .stagebar button.on { background: #f2c14e; color: #1d1d1d; border-color: #f2c14e; cursor: default; }
      .stagebar button.armed { background: #d7263d; border-color: #d7263d; }
      .stagebar .lbl { grid-column: 1 / -1; font-size: 11px; color: #9fbfae; text-align: center; margin-bottom: -4px; }`;
    document.head.appendChild(css);
    bar = document.createElement("div");
    bar.className = "stagebar";
    bar.innerHTML = `<div class="lbl">みんなの画面を切り替え（スクリーン・全員のスマホ）</div>` +
      Object.entries(APPS).map(([k, a]) => `<button data-mode="${k}" class="${k === app ? "on" : ""}">${a.label}</button>`).join("");
    // 固定バーの分の空きを中身の最後に入れる（body の padding だと高さ100%のページで効かず、下のボタンが隠れる）
    const space = document.createElement("div");
    space.className = "stagespace";
    document.body.append(space, bar);
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]");
      if (!b || b.dataset.mode === app) return;
      // 誤タップよけ：2回タップで切り替え
      if (!b.classList.contains("armed")) {
        b.classList.add("armed"); const t = b.textContent; b.textContent = "もう一度タップで切り替え";
        setTimeout(() => { b.classList.remove("armed"); b.textContent = t; }, 3000);
        return;
      }
      st.set("mode", b.dataset.mode).then(() => go(b.dataset.mode));
    });
  }

  st.subscribe((s) => {
    if (s && s.mode && s.mode !== app && APPS[s.mode]) go(s.mode);
  });
}
