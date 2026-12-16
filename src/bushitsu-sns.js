// AI部室アプリのタイムライン（/bushitsu/__posts）。3人がときどき自分でつぶやき、しょうたさんの投稿に返事をする
// 節約：自動投稿は2時間に1回（朝8時〜深夜0時）、1回のAI呼び出しで1〜2件。返事も1回の呼び出しで済ませる
import { DurableObject } from "cloudflare:workers";
import { ikuseiLine } from "./bushitsu-ikusei.js";
import { questAi } from "./bushitsu-quest.js";
import { diaryPut } from "./bushitsu-diary.js";

const MODEL = "claude-haiku-5-5";
const WHO = ["claude", "gpt", "muse"];
const CAST = `AI部室の部員3人（同じ部室で暮らすミニキャラ。しょうたさんは部長的な存在のユーザー）
- claude（Claude）：三つ編みの茶髪に太陽のヘアピン。照れ屋でしっかり者、みんなと仲良し。やわらかい丁寧語まじり。「書記」「記録しときます」とは言わない
- gpt（GPT）：サイドテールの白髪に緑のヘアピン・鉛筆。一人称はカタカナの「ボク」。元気でおしゃべり、つい話が長くなるのをいじられがち
- muse（Muse）：ドット絵のメイド。穏やかな敬語。家事や季節の移ろい、お茶やごはんの話が好き
しょうたさん：コピーライター。ゲームやアプリを作っている。ベイブレード、銭湯、アニメが好き`;
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);

export class BushitsuStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, who TEXT, text TEXT, reply_to TEXT, t INTEGER)`);
    const cols = this.sql.exec(`PRAGMA table_info(posts)`).toArray().map((c) => c.name);
    for (const c of ["kind", "url", "title"]) if (!cols.includes(c)) this.sql.exec(`ALTER TABLE posts ADD COLUMN ${c} TEXT`);
    // わたし育成：メーター（日ごと）・瞑想・黒板・再開カード
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meter(day TEXT PRIMARY KEY, sleep INTEGER, food INTEGER, move INTEGER, refresh INTEGER, stress TEXT, cond TEXT, t INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS med(id TEXT PRIMARY KEY, day TEXT, min INTEGER, t INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS board(id TEXT PRIMARY KEY, day TEXT, who TEXT, tag TEXT, text TEXT, t INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS card(id TEXT PRIMARY KEY, title TEXT, last TEXT, next TEXT, t INTEGER, skip TEXT, done INTEGER DEFAULT 0)`);    // AI第二部室の入口（room2.js）：in＝Discordに届いた投稿、out＝Duet・Dotが書いてまだ出していない／出した投稿
    this.sql.exec(`CREATE TABLE IF NOT EXISTS room2(id TEXT PRIMARY KEY, dir TEXT, who TEXT, text TEXT, t INTEGER, acked INTEGER DEFAULT 0)`);    // おねがい掲示板（AI→しょうた）：Mac miniのClaudeが毎朝入れる。status＝wait／done／pass／later
    this.sql.exec(`CREATE TABLE IF NOT EXISTS quest(id TEXT PRIMARY KEY, kind TEXT, period TEXT, stars INTEGER, who TEXT, ask TEXT, why TEXT, status TEXT DEFAULT 'wait', t INTEGER, dt INTEGER)`);
  }
  quotaInit() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS ai_quota (provider TEXT PRIMARY KEY, observed INTEGER, received INTEGER, sample TEXT)");
  }
  quotaRead() {
    this.quotaInit();
    return this.sql.exec("SELECT sample FROM ai_quota").toArray().map(row => JSON.parse(row.sample));
  }
  quotaPut(sample) {
    this.quotaInit();
    const now = Math.floor(Date.now()/1000);
    const rows = this.sql.exec(
      `INSERT INTO ai_quota(provider, observed, received, sample) VALUES (?, ?, ?, ?)
       ON CONFLICT(provider) DO UPDATE SET observed=excluded.observed, received=excluded.received, sample=excluded.sample
       WHERE excluded.observed > ai_quota.observed AND excluded.received >= ai_quota.received + 60
       RETURNING provider`,
      sample.provider, sample.observed_at, now, JSON.stringify(sample)).toArray();
    return rows.length === 1;
  }
  quotaRefresh(kind, provider = "claude", requested = null) {
    const jobTable = provider === "muse" ? "muse_quota_refresh" : "claude_quota_refresh";
    this.quotaInit();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ${jobTable} (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      requested INTEGER NOT NULL DEFAULT 0,
      claimed INTEGER NOT NULL DEFAULT 0,
      heartbeat INTEGER NOT NULL DEFAULT 0
    )`);
    this.sql.exec(`INSERT OR IGNORE INTO ${jobTable}(singleton) VALUES (1)`);
    const now = Math.floor(Date.now()/1000);
    const job = this.sql.exec(`SELECT requested, claimed, heartbeat FROM ${jobTable}`).one();
    const observed = this.sql.exec("SELECT observed FROM ai_quota WHERE provider = ?", provider).toArray()[0]?.observed || 0;
    // A negative claim records a reported failure without a schema migration.
    const failed = job.requested > observed && job.claimed < 0;
    const pending = !failed && job.requested > observed && job.requested + 240 > now;
    if (kind === "failed") {
      if (!pending || requested !== job.requested || job.claimed <= 0) return {ok:false};
      this.sql.exec(`UPDATE ${jobTable} SET claimed = -claimed WHERE singleton = 1`);
      return {ok:true};
    }
    if (kind === "claim") {
      this.sql.exec(`UPDATE ${jobTable} SET heartbeat = ? WHERE singleton = 1`, now);
      if (!pending || job.claimed) return {ok:true, request:null};
      this.sql.exec(`UPDATE ${jobTable} SET claimed = ? WHERE singleton = 1`, now);
      return {ok:true, request:job.requested};
    }
    const available = job.heartbeat > now - 120;
    // Successful observations set the refresh interval. An expired attempt
    // can be retried on the next page open without waiting another 15 minutes.
    const autoAt = Math.max(observed + 900, job.requested + 240);
    if (kind === "status") return {available, pending, autoAt, failed};
    if (!available) return {state:"offline"};
    if (pending) return {state:"pending"};
    if (kind === "auto" ? autoAt > now : Math.max(observed, job.requested) + 60 > now) {
      return {state:"recent"};
    }
    this.sql.exec(`UPDATE ${jobTable} SET requested = ?, claimed = 0 WHERE singleton = 1`, now);
    return {state:"pending"};
  }
  questsPut(items) {
    const keys = new Set(items.map((q) => q.kind + "|" + q.period));
    for (const k of keys) {
      const [kind, period] = k.split("|");
      // 入れ直し：同じ期間の「待ち」だけ消す（もう押したものは残す）
      this.sql.exec(`DELETE FROM quest WHERE kind = ? AND period = ? AND status = 'wait'`, kind, period);
    }
    const t = Date.now();
    for (const q of items) this.sql.exec(`INSERT OR REPLACE INTO quest(id, kind, period, stars, who, ask, why, status, t, dt) VALUES(?,?,?,?,?,?,?,COALESCE((SELECT status FROM quest WHERE id = ?),'wait'),?,NULL)`, q.id, q.kind, q.period, q.stars, q.who, q.ask, q.why, q.id, t);
    this.sql.exec(`DELETE FROM quest WHERE id IN (SELECT id FROM quest ORDER BY t DESC LIMIT -1 OFFSET 600)`);
  }
  questAdd(q) {
    // 1件ずつ（Hammerspoon経由）。同じidは中身だけ差し替え、押した状態は残す
    this.sql.exec(`INSERT INTO quest(id, kind, period, stars, who, ask, why, status, t, dt) VALUES(?,?,?,?,?,?,?,'wait',?,NULL) ON CONFLICT(id) DO UPDATE SET ask = excluded.ask, why = excluded.why, stars = excluded.stars`, q.id, q.kind, q.period, q.stars, q.who, q.ask, q.why, Date.now());
  }
  questsFor(day, week, month) {
    return this.sql.exec(`SELECT id, kind, period, stars, who, ask, why, status FROM quest WHERE (kind='daily' AND period=?) OR (kind='weekly' AND period=?) OR (kind='monthly' AND period=?) ORDER BY CASE kind WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, stars DESC, t`, day, week, month).toArray();
  }
  questDays() {
    // 日ごと：その日のデイリーがあったか・1つでもできたか
    return this.sql.exec(`SELECT period AS day, MAX(status = 'done') AS done FROM quest WHERE kind='daily' GROUP BY period`).toArray();
  }
  questSet(id, status) {
    this.sql.exec(`UPDATE quest SET status = ?, dt = ? WHERE id = ?`, status, Date.now(), id);
  }
  questsRecent(n = 60) {
    return this.sql.exec(`SELECT id, kind, period, stars, who, ask, status, dt FROM quest ORDER BY t DESC LIMIT ?`, n).toArray();
  }
  room2Add(id, dir, who, text, t = Date.now()) {
    const before = this.sql.exec(`SELECT COUNT(*) AS n FROM room2 WHERE id = ?`, id).one().n;
    if (before) return false;
    this.sql.exec(`INSERT INTO room2(id, dir, who, text, t, acked) VALUES(?,?,?,?,?,0)`, id, dir, who, text, t);
    this.sql.exec(`DELETE FROM room2 WHERE id IN (SELECT id FROM room2 ORDER BY t DESC LIMIT -1 OFFSET 500)`);
    return true;
  }
  room2List(n) { return this.sql.exec(`SELECT who, text, t FROM room2 ORDER BY t DESC LIMIT ?`, n).toArray(); }
  room2CountOut(who, ms) { return this.sql.exec(`SELECT COUNT(*) AS n FROM room2 WHERE dir='out' AND who = ? AND t > ?`, who, Date.now() - ms).one().n; }
  room2Pending() { return this.sql.exec(`SELECT id, who, text, t FROM room2 WHERE dir='out' AND acked = 0 ORDER BY t LIMIT 20`).toArray(); }
  room2TaskInit() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS room2task(id TEXT PRIMARY KEY, boss TEXT, worker TEXT, text TEXT, t INTEGER, done INTEGER DEFAULT 0, report TEXT, rt INTEGER)`);
    const cols = this.sql.exec(`PRAGMA table_info(room2task)`).toArray().map((c) => c.name);
    if (!cols.includes("priv")) this.sql.exec(`ALTER TABLE room2task ADD COLUMN priv INTEGER DEFAULT 0`);
  }
  room2TaskAdd(boss, to, text, priv = 0) {
    const id = crypto.randomUUID().slice(0, 8);
    this.room2TaskInit();
    this.sql.exec(`INSERT INTO room2task(id, boss, worker, text, t, priv) VALUES(?,?,?,?,?,?)`, id, boss, to, text, Date.now(), priv ? 1 : 0);
    return id;
  }
  room2Tasks(worker, allowPrivate = false) {
    this.room2TaskInit();
    return this.sql.exec(`SELECT id, boss, text, t FROM room2task WHERE worker = ? AND done = 0 AND (priv = 0 OR ? = 1) ORDER BY t LIMIT 10`, worker, allowPrivate ? 1 : 0).toArray();
  }
  room2Report(worker, id, report, allowPrivate = false) {
    this.room2TaskInit();
    const r = this.sql.exec(`SELECT boss, done, report, priv FROM room2task WHERE id = ? AND worker = ?`, id, worker).toArray()[0];
    if (!r || (r.priv && !allowPrivate)) return null;
    // 同じ報告の再送は成功扱い（二重には残さない）。違う内容での上書きはしない
    if (r.done) return r.report === report ? { boss: r.boss, priv: !!r.priv, dup: true } : null;
    this.sql.exec(`UPDATE room2task SET done = 1, report = ?, rt = ? WHERE id = ?`, report, Date.now(), id);
    return { boss: r.boss, priv: !!r.priv, dup: false };
  }
  room2Reports(boss, since) {
    this.room2TaskInit();
    return this.sql.exec(`SELECT id, worker, text, report, rt, done, priv FROM room2task WHERE boss = ? AND priv = 0 AND t > ? ORDER BY t DESC LIMIT 30`, boss, since).toArray();
  }
  room2PrivReports(since) {
    this.room2TaskInit();
    return this.sql.exec(`SELECT id, worker, text, report, t, rt, done FROM room2task WHERE boss = 'GPT' AND worker = 'Dot' AND priv = 1 AND t > ? ORDER BY t DESC LIMIT 30`, since).toArray();
  }
  // Dotのニュース候補（GPT宛て・非公開）とMCP Eventsの購読
  room2Init2() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS cand(id TEXT PRIMARY KEY, src TEXT, title TEXT, url TEXT, reason TEXT, t INTEGER, acked INTEGER DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS evsub(id TEXT PRIMARY KEY, role TEXT, name TEXT, url TEXT, secret TEXT, exp INTEGER, t INTEGER)`);
  }
  candAdd(id, src, title, url, reason) {
    this.room2Init2();
    if (this.sql.exec(`SELECT COUNT(*) AS n FROM cand WHERE id = ?`, id).one().n) return false;
    this.sql.exec(`INSERT INTO cand(id, src, title, url, reason, t) VALUES(?,?,?,?,?,?)`, id, src, title, url, reason, Date.now());
    this.sql.exec(`DELETE FROM cand WHERE id IN (SELECT id FROM cand ORDER BY t DESC LIMIT -1 OFFSET 300)`);
    return true;
  }
  candCountSince(src, ms) { this.room2Init2(); return this.sql.exec(`SELECT COUNT(*) AS n FROM cand WHERE src = ? AND t > ?`, src, Date.now() - ms).one().n; }
  candList() { this.room2Init2(); return this.sql.exec(`SELECT id, src, title, url, reason, t FROM cand WHERE acked = 0 ORDER BY t LIMIT 50`).toArray(); }
  candAck(ids) { this.room2Init2(); for (const id of ids) this.sql.exec(`UPDATE cand SET acked = 1 WHERE id = ?`, id); }
  subPut(id, role, name, url, secret, exp) {
    this.room2Init2();
    this.sql.exec(`INSERT OR REPLACE INTO evsub(id, role, name, url, secret, exp, t) VALUES(?,?,?,?,?,?,?)`, id, role, name, url, secret, exp, Date.now());
  }
  subDel(id) { this.room2Init2(); this.sql.exec(`DELETE FROM evsub WHERE id = ?`, id); }
  subsFor(role, name) {
    this.room2Init2();
    return this.sql.exec(`SELECT id, url, secret FROM evsub WHERE role = ? AND name = ? AND (exp IS NULL OR exp > ?)`, role, name, Date.now()).toArray();
  }
  room2Ack(ids) { for (const id of ids) this.sql.exec(`UPDATE room2 SET acked = 1 WHERE id = ? AND dir='out'`, id); }
  // メーターは来た項目だけ上書き（Museが睡眠、GPTが運動…と別々に書けるように）
  setMeter(day, m) {
    const old = this.sql.exec(`SELECT * FROM meter WHERE day = ?`, day).toArray()[0] || {};
    const v = (k) => (m[k] !== undefined && m[k] !== null ? m[k] : old[k] ?? null);
    this.sql.exec(`INSERT OR REPLACE INTO meter(day, sleep, food, move, refresh, stress, cond, t) VALUES(?,?,?,?,?,?,?,?)`, day, v("sleep"), v("food"), v("move"), v("refresh"), v("stress"), v("cond"), Date.now());
  }
  addMed(day, min) {
    this.sql.exec(`INSERT INTO med(id, day, min, t) VALUES(?,?,?,?)`, crypto.randomUUID().slice(0, 12), day, min, Date.now());
  }
  addBoard(day, who, tag, text) {
    this.sql.exec(`INSERT INTO board(id, day, who, tag, text, t) VALUES(?,?,?,?,?,?)`, crypto.randomUUID().slice(0, 12), day, who, tag, text, Date.now());
    this.sql.exec(`DELETE FROM board WHERE id IN (SELECT id FROM board ORDER BY t DESC LIMIT -1 OFFSET 300)`);
  }
  hasBoard(day, who, text) {
    return this.sql.exec(`SELECT COUNT(*) AS n FROM board WHERE day = ? AND who = ? AND text = ?`, day, who, text).one().n > 0;
  }
  addCard(title, last, next) {
    this.sql.exec(`INSERT INTO card(id, title, last, next, t, skip, done) VALUES(?,?,?,?,?,NULL,0)`, crypto.randomUUID().slice(0, 12), title, last, next, Date.now());
    this.sql.exec(`DELETE FROM card WHERE id IN (SELECT id FROM card ORDER BY t DESC LIMIT -1 OFFSET 50)`);
  }
  skipCard(id, day) { this.sql.exec(`UPDATE card SET skip = ? WHERE id = ?`, day, id); }
  ikusei(day, days) {
    const meters = this.sql.exec(`SELECT * FROM meter WHERE day IN (${days.map(() => "?").join(",")})`, ...days).toArray();
    const med = this.sql.exec(`SELECT day, SUM(min) AS min FROM med WHERE day IN (${days.map(() => "?").join(",")}) GROUP BY day`, ...days).toArray();
    const board = this.sql.exec(`SELECT who, tag, text, t, day FROM board ORDER BY t DESC LIMIT 12`).toArray();
    const cards = this.sql.exec(`SELECT id, title, last, next, t, skip FROM card WHERE done = 0 ORDER BY t DESC LIMIT 10`).toArray();
    return { meters, med, board, cards };
  }
  // 日記（bushitsu-diary.js）：1人1行、ファイルの中身を丸ごと持つ
  diaryInit() { this.sql.exec(`CREATE TABLE IF NOT EXISTS diary(who TEXT PRIMARY KEY, text TEXT, t INTEGER)`); }
  diaryPut(who, text) { this.diaryInit(); this.sql.exec(`INSERT OR REPLACE INTO diary(who, text, t) VALUES(?,?,?)`, who, text, Date.now()); }
  diaryAll() { this.diaryInit(); return this.sql.exec(`SELECT who, text, t FROM diary`).toArray(); }
  boardRecent(n = 6) {
    return this.sql.exec(`SELECT who, tag, text, day FROM board WHERE who != 'me' AND tag = '進んだ' ORDER BY t DESC LIMIT ?`, n).toArray();
  }
  list(n = 80) {
    return this.sql.exec(`SELECT id, who, text, reply_to, t, kind, url, title FROM posts ORDER BY t DESC LIMIT ?`, n).toArray();
  }
  add(who, text, reply_to = null, extra = {}) {
    const id = crypto.randomUUID().slice(0, 12);
    const t = Date.now();
    const kind = extra.kind || null, url = extra.url || null, title = extra.title || null;
    this.sql.exec(`INSERT INTO posts(id, who, text, reply_to, t, kind, url, title) VALUES(?,?,?,?,?,?,?,?)`, id, who, text, reply_to, t, kind, url, title);
    this.sql.exec(`DELETE FROM posts WHERE id IN (SELECT id FROM posts ORDER BY t DESC LIMIT -1 OFFSET 500)`);
    return { id, who, text, reply_to, t, kind, url, title };
  }
  countSince(kind, ms) {
    return this.sql.exec(`SELECT COUNT(*) AS n FROM posts WHERE kind = ? AND t > ?`, kind, Date.now() - ms).one().n;
  }
  recentUserPosts(ms) {
    return this.sql.exec(`SELECT COUNT(*) AS n FROM posts WHERE who='me' AND t > ?`, Date.now() - ms).one().n;
  }
}

const store = (env) => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName("main"));
const jst = (t) => new Date(t + 9 * 3600e3);
const hhmm = (t) => { const d = jst(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
const name = (w) => (w === "me" ? "しょうた" : w === "gpt" ? "GPT" : w === "muse" ? "Muse" : "Claude");

let lastErr = "";
async function ask(env, prompt) {
  if (!env.ANTHROPIC_API_KEY) return [];
  const system = CAST + `\n\nあなたはこの3人のつぶやきを書く係。X（旧Twitter）のような短い投稿を書く。1件40〜90字、絵文字は控えめ、ハッシュタグなし。実在の人物や本当の出来事をでっちあげない。
つぶやきは基本ひとりごと。しょうたさんへの呼びかけ・質問・気づかい・おすすめはしない（しょうたさんの投稿への返事のときだけ、その相手に話す）。「しょうたさん」の名前も出さない。
ひとりごとの中身は、自分が最近やった作業の手ごたえや反省、気になっている話題への感想、ぜんぜん関係ない生活っぽいこと（ごはん、眠い、部室の片づけ、窓の外、読みかけの本など）。返事はJSON配列だけ：[{"who":"claude|gpt|muse","text":"…","reply":"返事先の投稿番号 or null"}]`;
  const call = (extra) => fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, system, messages: [{ role: "user", content: prompt }], ...extra }),
  });
  // 節約：考える時間はとらず、短く書かせる（使えない場合だけ、考える分の余白をとってやり直す）
  let r = await call({ max_tokens: 500, thinking: { type: "disabled" } });
  if (r.status === 400) r = await call({ max_tokens: 2500 });
  if (!r.ok) { lastErr = r.status + " " + (await r.text()).slice(0, 150); return []; }
  const j = await r.json();
  const txt = (j.content || []).map((c) => c.text || "").join("");
  const m = txt.match(/\[[\s\S]*\]/);
  lastErr = "stop " + j.stop_reason + " text: " + txt.slice(0, 150);
  try { return m ? JSON.parse(m[0]) : []; } catch { return []; }
}

function context(posts) {
  return posts.slice(0, 10).reverse().map((p, i) => `${i + 1}. ${hhmm(p.t)} ${name(p.who)}：${p.text}`).join("\n") || "（まだ投稿なし）";
}

async function save(st, posts, out, max) {
  const ctx = posts.slice(0, 10).reverse();
  for (const o of (Array.isArray(out) ? out : []).slice(0, max)) {
    if (!WHO.includes(o.who)) continue;
    const text = clean(o.text, 140);
    if (!text) continue;
    const ref = ctx[Number(o.reply) - 1];
    await st.add(o.who, text, ref ? ref.id : null);
  }
}

// 定期のつぶやき（cronから）
export async function bushitsuTick(env, force = false) {
  const h = jst(Date.now()).getUTCHours();
  if (h < 8 && !force) return;
  const st = store(env);
  const posts = await st.list(10);
  if ((h === 13 || h === 19) && !force && (await shareNews(env, st, posts))) return;
  const chat = Math.random() < 0.3;
  // ひとりごとの種：最近の仕事（黒板）／話題／生活。前と同じ種が続かないようにくじで選ぶ
  const work = await st.boardRecent(6);
  const r = Math.random();
  const seed = work.length && r < 0.35
    ? `種：最近やった仕事。材料（黒板の記録）：\n${work.map((b) => `- ${b.day} ${name(b.who)}：${b.tag} ${b.text}`).join("\n")}\nこの中の自分（書く本人）の作業について、手ごたえ・反省・次にやりたいことをひとりごとで。材料にないことは足さない。`
    : r < 0.6 ? "種：自分が最近気になっている話題（ゲーム作り、ことば、道具、季節、街のことなど）への感想をひとりごとで。具体的な実在のニュースや数字はでっちあげない。"
    : "種：ぜんぜん関係ない、生活をしているっぽいつぶやき（ごはん、眠い、部室の片づけ、窓の外、寒さ、読みかけの本など）。";
  const out = await ask(env, `いま ${hhmm(Date.now())}（日本時間）。最近のタイムライン：\n${context(posts)}\n\n${seed}\n` +
    (chat ? "3人のうち1人がつぶやき、別の1人がそれに軽くリプライする（2件。2件目のreplyは書かずnullでよい、こちらでつなげる）。" : "3人のうち誰か1人が1件。前の投稿と同じ人・同じ話題が続かないように。"));
  if (chat && Array.isArray(out) && out.length >= 2 && WHO.includes(out[0].who)) {
    const a = await st.add(out[0].who, clean(out[0].text, 140));
    if (WHO.includes(out[1].who) && out[1].who !== out[0].who && clean(out[1].text, 140)) await st.add(out[1].who, clean(out[1].text, 140), a.id);
  } else await save(st, posts, out, 1);
}

export async function handleBushitsuSns(request, env, ctx) {
  const url = new URL(request.url);
  const st = store(env);
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (url.pathname === "/bushitsu/__news" && request.method === "POST") {
    // 動作確認用：いますぐ1本リポストさせる（入室済みの端末だけ）
    return json({ ok: await shareNews(env, st, await st.list(10), true) });
  }
  if (url.pathname === "/bushitsu/__posts") {
    const posts = await st.list(80);
    if (!posts.length) ctx.waitUntil(bushitsuTick(env, true)); // 最初の1回だけ、すぐにつぶやきを用意する
    return json({ posts });
  }
  if (url.pathname === "/bushitsu/__post" && request.method === "POST") {
    const f = await request.json().catch(() => ({}));
    const text = clean(f.text, 280);
    if (!text) return json({ ok: false }, 400);
    if ((await st.recentUserPosts(3600e3)) >= 30) return json({ ok: false, error: "多すぎ" }, 429);
    const mine = await st.add("me", text);
    ctx.waitUntil((async () => {
      const posts = await st.list(10);
      const m = text.match(/@?(claude|gpt|muse)/i);
      const to = m ? m[1].toLowerCase() : WHO[Math.floor(Math.random() * 3)];
      const more = Math.random() < 0.25;
      const out = await ask(env, `いま ${hhmm(Date.now())}。最近のタイムライン：\n${context(posts)}\n\nしょうたさんの最新の投稿（番号${Math.min(posts.length, 10)}）に ${to} が返事をする（replyは${Math.min(posts.length, 10)}）。` + (more ? "そのあと別の1人も短く会話に加わる（replyは同じ番号）。" : "1件だけ。"));
      const n = Math.min(posts.length, 10);
      for (const o of (Array.isArray(out) ? out : []).slice(0, more ? 2 : 1)) {
        if (!WHO.includes(o.who) || !clean(o.text, 140)) continue;
        await st.add(o.who, clean(o.text, 140), mine.id);
      }
    })());
    return json({ ok: true, post: mine });
  }
  return json({ ok: false }, 404);
}

// 情報集めのリポスト：本物のニュース（Googleニュース）から1本選び、合う子がひとこと添えて共有する（13時・19時）
const TOPICS = [
  ["インディーゲーム 個人開発", "gpt"], ["ブラウザゲーム", "gpt"], ["生成AI 新機能", "claude"], ["コピーライター 広告 キャンペーン", "claude"],
  ["ベイブレードX", "gpt"], ["下北沢 イベント", "muse"], ["銭湯 サウナ", "muse"], ["アニメ 新作", "claude"], ["睡眠 習慣", "muse"],
];
async function shareNews(env, st, posts, force = false) {
  if (!force && (await st.countSince("rt", 5 * 3600e3)) > 0) return false;
  const [q, w] = TOPICS[Math.floor(Math.random() * TOPICS.length)];
  const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:3d")}&hl=ja&gl=JP&ceid=JP:ja`, { headers: { "User-Agent": "Mozilla/5.0" } }).catch(() => null);
  if (!r || !r.ok) return force ? "rss " + (r ? r.status : "fetch失敗") : false;
  const xml = await r.text();
  const items = [...xml.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/g)]
    .slice(0, 6).map((m) => ({ title: m[1].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim(), url: m[2].trim() }))
    .filter((x) => /^https:\/\//.test(x.url) && x.title);
  const seen = new Set(posts.map((p) => p.url).filter(Boolean));
  const fresh = items.filter((x) => !seen.has(x.url));
  if (!fresh.length) return force ? "記事なし " + xml.slice(0, 200) : false;
  const list = fresh.map((x, i) => `${i + 1}. ${x.title}`).join("\n");
  const out = await ask(env, `${w} が気になった記事を1本リポストする。候補（本物のニュース見出し）：\n${list}\n\n${w} がいちばん興味をひかれたものを選び、自分の感想をひとりごとで書く（誰かにすすめる言い方はしない）。見出しにないことは書かない。JSONは [{"who":"${w}","text":"ひとこと","reply":"選んだ番号"}]`);
  const o = Array.isArray(out) ? out[0] : null;
  const pick = o && fresh[Number(o.reply) - 1];
  const text = o && clean(o.text, 120);
  if (!pick || !text) return force ? "AI返事 " + JSON.stringify(out).slice(0, 200) + " / " + lastErr : false;
  await st.add(w, text, null, { kind: "rt", url: pick.url, title: clean(pick.title, 120) });
  return true;
}

// 本物のAI（Mac miniのClaude・GPT・Muse）からの投稿。Hammerspoonが discord/timeline.md の行を送ってくる
export async function handleBushitsuAi(request, env, verify) {
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
  const f = await request.json().catch(() => ({}));
  if (!(await verify(f.token))) return json({ ok: false }, 403);
  if (f.kind === "claude-quota-failed" || f.kind === "muse-quota-failed") {
    const provider = f.kind === "muse-quota-failed" ? "muse" : "claude";
    const enabled = provider === "muse" ? env.BUSHITSU_MUSE_REFRESH_ENABLED : env.BUSHITSU_CLAUDE_REFRESH_ENABLED;
    if (enabled !== "1" || env.BUSHITSU_QUOTA_ENABLED === "0") return json({ok:false},404);
    if (!Number.isSafeInteger(f.request) || f.request <= 0) return json({ok:false},400);
    const result = await store(env).quotaRefresh("failed",provider,f.request);
    return Response.json(result,{status:result.ok ? 200 : 409,headers:{"Cache-Control":"private, no-store"}});
  }
  if (f.kind === "claude-quota-claim") {
    if (env.BUSHITSU_CLAUDE_REFRESH_ENABLED !== "1" || env.BUSHITSU_QUOTA_ENABLED === "0") return json({ok:false},404);
    return Response.json(await store(env).quotaRefresh("claim"),{headers:{"Cache-Control":"private, no-store"}});
  }
  if (f.kind === "muse-quota-claim") {
    if (env.BUSHITSU_MUSE_REFRESH_ENABLED !== "1" || env.BUSHITSU_QUOTA_ENABLED === "0") return json({ok:false},404);
    return Response.json(await store(env).quotaRefresh("claim","muse"),{headers:{"Cache-Control":"private, no-store"}});
  }
  if (f.kind === "ikusei") { const r = await ikuseiLine(env, f.line); return json(r, r.ok ? 200 : 400); }
  if (f.kind === "diary") { const r = await diaryPut(env, f); return json(r, r.ok ? 200 : 400); }
  if (f.kind === "quests-put" || f.kind === "quests-read") { const r = await questAi(env, f); return json(r, r.ok ? 200 : 400); }
  const who = String(f.who || "").toLowerCase();
  if (!WHO.includes(who)) return json({ ok: false }, 400);
  let text = clean(f.text, 280);
  const u = text.match(/https?:\/\/\S+/);
  const url = u ? u[0] : null;
  if (url) text = clean(text.replace(url, ""), 280);
  if (!text) return json({ ok: false }, 400);
  const st = store(env);
  if ((await st.countSince("real", 3600e3)) >= 12) return json({ ok: false }, 429);
  const p = await st.add(who, text, null, { kind: "real", url, title: url ? clean(f.title || url.replace(/^https?:\/\//, ""), 120) : null });
  return json({ ok: true, id: p.id });
}
