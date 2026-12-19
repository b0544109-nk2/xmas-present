// データ置き場の抽象化。Firebase Realtime Database か、ローカル（localStorage）のどちらか。
// API: subscribe(cb) / set(path, val) / update({ "a/b": v, ... }) / txn(path, fn) / now()
import { firebaseConfig } from "./firebase-config.js?v=7";

function setPath(obj, path, val) {
  const keys = path.split("/").filter(Boolean);
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof o[keys[i]] !== "object" || o[keys[i]] === null) o[keys[i]] = {};
    o = o[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (val === null || val === undefined) delete o[last];
  else o[last] = val;
}
function getPath(obj, path) {
  return path.split("/").filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function localStore(room) {
  const KEY = "xmaspresent:" + room;
  const subs = new Set();
  const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  };
  const write = (s) => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
    subs.forEach((cb) => cb(s));
  };
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) { const s = read(); subs.forEach((cb) => cb(s)); }
  });
  return {
    mode: "local",
    subscribe(cb) { subs.add(cb); cb(read()); },
    async set(path, val) { const s = read(); setPath(s, path, val); write(s); },
    async update(map) { const s = read(); for (const [p, v] of Object.entries(map)) setPath(s, p, v); write(s); },
    async txn(path, fn) {
      const s = read();
      const cur = getPath(s, path);
      const next = fn(cur == null ? null : JSON.parse(JSON.stringify(cur)));
      if (next === undefined) return false;
      setPath(s, path, next); write(s); return true;
    },
    now: () => Date.now(),
  };
}

// デモ用：データは親ページ（demo の外枠）が持ち、小窓同士は postMessage でやりとりする。
// iPhone などで小窓ごとに保存場所が分かれても同期できる。
function parentStore() {
  let S = {};
  const subs = new Set();
  window.addEventListener("message", (e) => {
    if (e.source === window.parent && e.data?.xq === "state") { S = e.data.state || {}; subs.forEach((cb) => cb(S)); }
  });
  const send = (ops) => {
    for (const [p, v] of ops) setPath(S, p, v);
    window.parent.postMessage({ xq: "ops", ops }, "*");
    subs.forEach((cb) => cb(S));
  };
  window.parent.postMessage({ xq: "hello" }, "*");
  return {
    mode: "local",
    subscribe(cb) { subs.add(cb); },
    async set(path, val) { send([[path, val ?? null]]); },
    async update(map) { send(Object.entries(map).map(([p, v]) => [p, v ?? null])); },
    async txn(path, fn) {
      const cur = getPath(S, path);
      const next = fn(cur == null ? null : JSON.parse(JSON.stringify(cur)));
      if (next === undefined) return false;
      send([[path, next]]); return true;
    },
    now: () => Date.now(),
  };
}

async function firebaseStore(room) {
  const V = "10.12.2";
  const { initializeApp, getApps, getApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const db_ = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-database.js`);
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const db = db_.getDatabase(app);
  const root = "rooms/" + room;
  let offset = 0;
  db_.onValue(db_.ref(db, ".info/serverTimeOffset"), (s) => { offset = s.val() || 0; });
  return {
    mode: "firebase",
    subscribe(cb) { db_.onValue(db_.ref(db, root), (s) => cb(s.val() || {})); },
    set: (path, val) => db_.set(db_.ref(db, root + "/" + path), val ?? null),
    update(map) {
      const m = {};
      for (const [p, v] of Object.entries(map)) m[p] = v ?? null;
      return db_.update(db_.ref(db, root), m);
    },
    async txn(path, fn) {
      const r = await db_.runTransaction(db_.ref(db, root + "/" + path), (cur) => fn(cur));
      return r.committed;
    },
    now: () => Date.now() + offset,
  };
}

export async function openStore(room) {
  if (new URLSearchParams(location.search).get("bus") === "parent" && window.parent !== window) return parentStore();
  if (firebaseConfig) {
    try { return await firebaseStore(room); }
    catch (e) { console.error("Firebase 接続失敗。ローカルモードで動かします", e); }
  }
  return localStore(room);
}
