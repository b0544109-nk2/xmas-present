import { openStore } from "./store.js?v=7";
import { initStage } from "./stage.js?v=12";

// プレゼント交換ガチャ：名前をえらんでガチャを回すと、「だれのプレゼントをもらうか」が1人決まる（自分は出ない・かぶらない）。
// データ: rooms/<room>/draws/<id> = {g, t} … 引いた結果（g＝もらうプレゼントを持ってきた人の id）
//         rooms/<room>/spin = {id, t}     … 「いま回してる人」（スクリーンの演出用）
const q = new URLSearchParams(location.search);
const room = (q.get("room") || "present").replace(/[^\w-]/g, "") || "present";
const role = q.get("role");
const app = document.getElementById("app");

// 参加者（人数が変わったらここを書き換える）。x は icons/<x>.jpg のファイル名（participants.txt と同じ）
const PEOPLE = [
  ["なかつー", "nk2DELLa"], ["ななつ", "nanatsu_escape"], ["ローズハート", "erennn211"], ["天", "tenpaisan"],
  ["はすの", "ati_hasu"], ["かざり", "fiaba_k"], ["ぽて", "Puzzle_Pote283"], ["すしえ", "yzusnow"],
  ["おちゃまめ", "tknchab"], ["なんしぃ", "Sessan0827"], ["まきしま", "1_am_ace"], ["ATK", "91_not_a_sky"],
  ["ましろ", "iris_cuniculus"], ["あき", "red_village3"], ["K子", "ke_1_t0"], ["キュラ", "zazazaki27"],
].map(([name, x], i) => ({ id: "p" + String(i + 1).padStart(2, "0"), name, x }));
const N = PEOPLE.length;
const person = (id) => PEOPLE.find((p) => p.id === id);
const nameOf = (id) => person(id)?.name || "？";
// アイコン（読めなければ頭文字の丸）
const av = (id, cls = "") => {
  const p = person(id); if (!p) return `<span class="av ${cls}">？</span>`;
  return `<span class="av ${cls}"><img src="icons/${encodeURIComponent(p.x)}.jpg" alt="" onerror="this.remove()"><i>${esc([...p.name][0])}</i></span>`;
};

let S = {};
let store;
const draws = () => S.draws || {};
const latest = () => Object.entries(draws()).map(([id, d]) => ({ id, ...d })).sort((a, b) => b.t - a.t)[0];

// ---------- 小道具 ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const playerUrl = () => `${location.origin}${location.pathname}?room=${room}&role=player`;
const qrSvg = (text) => {
  if (typeof qrcode === "undefined") return "";
  const qr = qrcode(0, "M"); qr.addData(text); qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
};

let audio = null;
function beep(freq, dur = 0.15, type = "square", vol = 0.15, delay = 0) {
  if (!audio) return;
  const t = audio.currentTime + delay, o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  roll: () => { for (let i = 0; i < 12; i++) beep(500 + (i % 3) * 120, 0.06, "square", 0.08, i * 0.12); },
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => beep(f, i > 3 ? 0.4 : 0.18, "triangle", 0.22, i * 0.13)),
};
function soundButton() {
  const b = document.createElement("button");
  b.className = "soundbtn"; b.textContent = "🔊 クリックで効果音ON";
  b.onclick = () => { audio = new AudioContext(); b.remove(); };
  document.body.appendChild(b);
}

const MACHINE = `<svg class="gm" viewBox="0 0 150 170" aria-hidden="true">
<rect x="30" y="86" width="90" height="76" rx="12" fill="#FF6B6B" stroke="#1D2B53" stroke-width="4"/>
<circle cx="75" cy="56" r="46" fill="#DDF3FF" stroke="#1D2B53" stroke-width="4"/>
<g class="balls" stroke="#1D2B53" stroke-width="3"><circle cx="55" cy="70" r="11" fill="#FFD23F"/><circle cx="80" cy="76" r="11" fill="#3DDC97"/>
<circle cx="100" cy="62" r="11" fill="#FF6B6B"/><circle cx="66" cy="48" r="11" fill="#fff"/><circle cx="90" cy="40" r="11" fill="#FFD23F"/><circle cx="52" cy="30" r="10" fill="#3DDC97"/></g>
<g class="handle"><circle cx="75" cy="118" r="15" fill="#FFD23F" stroke="#1D2B53" stroke-width="4"/><rect x="71" y="104" width="8" height="28" rx="3" fill="#1D2B53"/></g>
<rect x="58" y="140" width="34" height="18" rx="6" fill="#1D2B53"/>
<g class="cap"><circle cx="75" cy="150" r="9" fill="#FFD23F" stroke="#1D2B53" stroke-width="3"/><path d="M66 150h18" stroke="#1D2B53" stroke-width="3"/></g></svg>`;

// ---------- ガチャ本体 ----------
// 相手の決定は Firebase のトランザクション1回。同時に引いても、かぶらず、同じ人が2回引くこともできない。
// 自分のプレゼントは出ない。最後の1人が「自分のしか残ってない」にならないよう、残り2人のときだけ調整する。
// 1人ずつ回す：だれかが回し始めてから TURN_MS の間は、ほかの人は回せない（結果をスクリーンに残すため）。
const TURN_MS = 8000; // 回す 約3秒 ＋ 結果を見せる 約5秒
const heldBy = (sp, id) => (sp && sp.id !== id && store.now() - sp.t < TURN_MS ? sp.id : "");
async function draw(id) {
  if (draws()[id]) return draws()[id];
  const mine = await store.txn("spin", (cur) => (heldBy(cur, id) ? undefined : { id, t: store.now() }));
  if (!mine) return undefined; // 先に回した人がいる
  await wait(2600); // 演出の時間（ハンドルを回す）
  await store.txn("draws", (cur) => {
    cur = cur || {};
    if (cur[id]) return undefined;
    const taken = new Set(Object.values(cur).map((d) => d.g));
    const free = PEOPLE.map((p) => p.id).filter((g) => !taken.has(g) && g !== id);
    const waiting = PEOPLE.map((p) => p.id).filter((p) => !cur[p] && p !== id); // まだ引いてない他の人
    let pool = free;
    if (waiting.length === 1 && free.includes(waiting[0])) pool = [waiting[0]]; // 残り2人：相手の分を先に取るしかない
    if (!pool.length) return undefined;
    const r = crypto.getRandomValues(new Uint32Array(1))[0];
    cur[id] = { g: pool[r % pool.length], t: store.now() };
    return cur;
  });
  await wait(300);
  return draws()[id];
}
// 回転中に次々出す顔
const faceTicker = (get) => setInterval(() => { const el = get(); if (el) el.innerHTML = av(PEOPLE[Math.floor(Math.random() * N)].id, "xl"); }, 110);

// ---------- 画面の切り替え ----------
const renderers = [];
function render() { renderers.forEach((f) => f()); }
async function main() {
  document.body.classList.add(role || "landing");
  store = await openStore(room);
  initStage("gacha", room, role);
  if (store.mode === "local") {
    const b = document.createElement("div");
    b.className = "localbadge"; b.textContent = "ローカルモード（このPC内だけ）";
    document.body.appendChild(b);
  }
  const view = { screen: Screen, host: Host, player: Player }[role] || Landing;
  view();
  store.subscribe((s) => { S = s || {}; render(); });
}

function Landing() {
  const base = `${location.pathname}?room=${room}`;
  app.innerHTML = `<h1>🎁 プレゼント交換ガチャ</h1>
    <a class="bigbtn" href="${base}&role=screen">📺 スクリーン（みんなで見る画面）</a>
    <a class="bigbtn" href="${base}&role=host">🎤 司会（リセット・代わりに引く）</a>
    <a class="bigbtn" href="${base}&role=player">📱 参加者（自分のスマホで回す）</a>`;
}

// ---------- 参加者のスマホ ----------
function Player() {
  let me = localStorage.getItem("xmaspresent:me:" + room) || "";
  let phase = ""; // "" | spin | open
  app.innerHTML = `<h1>🎁 プレゼント交換ガチャ</h1><div class="hashtag">#ゆるクリパ2026</div><div id="stage"></div>`;
  const stage = document.getElementById("stage");

  const paint = () => {
    const D = draws(), mine = me && D[me], left = PEOPLE.filter((p) => !D[p.id]);
    const held = heldBy(S.spin, me); paint.held = held;
    let h = "";
    if (phase === "spin") {
      h = `<div class="spin drop">${MACHINE}</div><div class="g-face" id="face">${av("", "xl")}</div><p class="g-who">${esc(nameOf(me))}さんがもらうのは……</p>`;
    } else if (phase === "open" && mine) {
      h = `<div class="g-res">${av(mine.g, "xxl pop")}<p><b>${esc(nameOf(mine.g))}</b>さんの<br>プレゼントをゲット！ 🎉</p><p class="muted small">スクリーンにも映ってるよ</p></div>
        <button class="chip" data-a="close" style="margin:0 auto">とじる</button>`;
    } else if (!left.length) {
      h = `<div>${MACHINE}</div><p class="g-who">全員のプレゼントが決まりました！</p>`;
    } else {
      h = `<div>${MACHINE}</div><p class="g-who">① 自分の名前をえらんでね（のこり${left.length}人）</p><div class="chips">` +
        PEOPLE.map((p) => {
          const d = D[p.id];
          return `<button class="chip${d ? " done" : ""}" data-a="me" data-id="${p.id}" aria-pressed="${p.id === me}"${d ? " disabled" : ""}>${av(p.id)}${esc(p.name)}<small>${d ? "引いた✓" : "まだ"}</small></button>`;
        }).join("") + `</div>
        <button class="g-go" data-a="go"${!me || mine || held ? " disabled" : ""}>${mine ? `もう引いたよ（${esc(nameOf(mine.g))}さんの）` : held ? `いま${esc(nameOf(held))}さんの番だよ` : "② ガチャを回す！"}</button>`;
    }
    stage.innerHTML = h;
  };
  renderers.push(() => { if (phase !== "spin") paint(); });

  stage.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]"); if (!b || b.disabled) return;
    const a = b.dataset.a;
    if (a === "me") { me = b.dataset.id; localStorage.setItem("xmaspresent:me:" + room, me); paint(); }
    else if (a === "close") { phase = ""; paint(); }
    else if (a === "go" && me && !draws()[me]) {
      phase = "spin"; paint();
      const t = faceTicker(() => document.getElementById("face"));
      try { await draw(me); } finally { clearInterval(t); }
      phase = draws()[me] ? "open" : ""; paint();
    }
  });
  setInterval(() => { if (phase !== "spin" && heldBy(S.spin, me) !== paint.held) paint(); }, 300); // 順番が空いたらボタンを戻す
  paint();
}

// ---------- スクリーン（プロジェクター） ----------
function Screen() {
  app.innerHTML = `<header><div class="title">🎄 プレゼント交換ガチャ</div><div class="hashtag">#ゆるクリパ2026</div><div class="count" id="count"></div></header>
    <div class="stage" id="stage"></div><div class="slots" id="slots"></div>`;
  soundButton();
  const stage = document.getElementById("stage"), slots = document.getElementById("slots"), count = document.getElementById("count");
  let shownT = null, lastKey = "", ticker = null;

  const paint = () => {
    const D = draws(), L = latest(), done = Object.keys(D).length;
    count.textContent = `${done} / ${N} 人`;
    if (shownT === null) shownT = L ? L.t : 0; // 最初に開いたときは、すでにある結果では演出しない
    const fresh = L && L.t > shownT;
    if (fresh) { shownT = L.t; sfx.fanfare(); }
    const sp = S.spin;
    const spinning = sp && store.now() - sp.t < 9000 && !D[sp.id] && !fresh;
    const key = JSON.stringify([spinning ? sp.id + ":" + sp.t : 0, L && L.id, L && L.t]); // fresh は入れない（結果のアニメが2回出るため）
    if (key !== lastKey) {
      lastKey = key; clearInterval(ticker);
      if (spinning) {
        sfx.roll();
        stage.innerHTML = `<div class="spin drop">${MACHINE}</div><div class="ask">${esc(nameOf(sp.id))}さんがガチャを回してる……</div><div id="sface" class="sface">${av("", "xxl")}</div>`;
        ticker = setInterval(() => { const el = document.getElementById("sface"); if (el) el.innerHTML = av(PEOPLE[Math.floor(Math.random() * N)].id, "xxl"); }, 110);
      } else if (L) {
        stage.innerHTML = `<div class="flash${fresh ? " go" : ""}"></div><div class="sub">${esc(nameOf(L.id))}さんがもらうのは……</div>
          ${av(L.g, "huge pop")}<div class="who">${esc(nameOf(L.g))}<small>さん</small>のプレゼント！</div>`;
      } else {
        stage.innerHTML = `<div>${MACHINE}</div><div class="ask">スマホでガチャを回してね！</div><div class="qr">${qrSvg(playerUrl())}</div>
          <div class="sub muted">名前をえらぶ → ガチャを回す</div>`;
      }
    }
    const html = PEOPLE.map((p) => {
      const d = D[p.id];
      return `<div class="slot${d ? " on" : ""}${L && L.id === p.id ? " now" : ""}">${av(p.id, "sm")}<span>${esc(p.name)}</span>` +
        (d ? `<em>→</em>${av(d.g, "sm")}<span>${esc(nameOf(d.g))}</span>` : `<em class="muted">…</em>`) + `</div>`;
    }).join("");
    if (html !== paint.slotsHtml) { paint.slotsHtml = html; slots.innerHTML = html; } // 変わったときだけ描き直す（アニメを止めない）
  };
  renderers.push(paint);
  setInterval(paint, 500); // 「回してる」表示を時間で終わらせる
}

// ---------- 司会 ----------
function Host() {
  app.innerHTML = `<h1>🎤 司会</h1><p class="hint">スマホが無い人は「代わりに引く」。まちがえたら「取り消し」。</p><div id="list"></div>
    <p><button class="btn danger" id="reset">ぜんぶやり直す</button></p>
    <p class="hint"><a style="color:var(--gold)" href="?room=${room}&role=screen">📺 スクリーンを開く</a></p>`;
  const list = document.getElementById("list");
  let busy = false, ask = false;
  const paint = () => {
    const D = draws(), held = heldBy(S.spin, ""); paint.held = held;
    list.innerHTML = PEOPLE.map((p) => {
      const d = D[p.id];
      return `<div class="row">${av(p.id, "sm")}<span class="nm">${esc(p.name)}${d ? ` <em>→</em> ${esc(nameOf(d.g))}` : ""}</span>` +
        (d ? `<button class="btn" data-a="undo" data-id="${p.id}">取り消し</button>` : `<button class="btn gold" data-a="draw" data-id="${p.id}"${busy || held ? " disabled" : ""}>代わりに引く</button>`) + `</div>`;
    }).join("");
    document.getElementById("reset").textContent = ask ? "ほんとに全部消す？（もう一度押す）" : "ぜんぶやり直す";
  };
  renderers.push(paint);
  list.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-a]"); if (!b || b.disabled) return;
    if (b.dataset.a === "undo") {
      const id = b.dataset.id;
      await store.set("draws/" + id, null);
      if (S.spin?.id === id) await store.set("spin", null); // 取り消した人が「回してる」に戻って見えないように
    }
    else if (b.dataset.a === "draw") { busy = true; paint(); try { await draw(b.dataset.id); } finally { busy = false; paint(); } }
  });
  document.getElementById("reset").onclick = async () => {
    if (!ask) { ask = true; paint(); setTimeout(() => { ask = false; paint(); }, 4000); return; }
    ask = false; await store.set("draws", null); await store.set("spin", null); paint();
  };
  setInterval(() => { if (heldBy(S.spin, "") !== paint.held) paint(); }, 300);
  paint();
}

main();
