// おねがい掲示板（AIからのおつかい）：12/14 しょうたさんの決定（受け渡しのルール13章）
// Mac miniのClaudeが毎朝、3人の研究ノートから選んで入れる（/bushitsu/__ai kind:"quests-put"、合言葉つき）
// アプリは /bushitsu/__quests で読み、/bushitsu/__quest で「できた・パス・あとで」を押す。AIは kind:"quests-read" で結果を読む
const store = (env) => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName("main"));
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const jst = (t = Date.now()) => new Date(t + 9 * 3600e3);
const dayOf = (t) => jst(t).toISOString().slice(0, 10);
const weekOf = (t = Date.now()) => { const d = jst(t); const w = (d.getUTCDay() + 6) % 7; return new Date(d.getTime() - w * 86400e3).toISOString().slice(0, 10); }; // 月曜はじまり
const monthOf = (t) => dayOf(t).slice(0, 7);
const KINDS = ["daily", "weekly", "monthly"];
const WHO = ["claude", "gpt", "muse"];
const ACTS = ["done", "pass", "later", "wait"];

// 連続記録：デイリーを1つでもやった日を数える。やらなかった日はお休み券（週2枚、月曜に戻る）で埋める。今日はまだ途中なので切らない
function streakOf(days) {
  const M = Object.fromEntries(days.map((d) => [d.day, !!d.done]));
  let streak = 0, used = 0, wk = weekOf();
  for (let i = 0; i < 200; i++) {
    const t = Date.now() - i * 86400e3, d = dayOf(t), w = weekOf(t);
    if (w !== wk) { wk = w; used = 0; }
    if (M[d]) { streak++; continue; }
    if (i === 0) continue;
    if (!(d in M)) break; // おつかいが始まる前
    if (used < 2) { used++; continue; }
    break;
  }
  const thisWeekUsed = (() => { let u = 0; for (let i = 1; i < 7; i++) { const t = Date.now() - i * 86400e3; if (weekOf(t) !== weekOf()) break; const d = dayOf(t); if (d in M && !M[d]) u++; } return Math.min(2, u); })();
  return { streak, tickets: 2 - thisWeekUsed };
}

export async function handleQuest(request, env) {
  const url = new URL(request.url);
  const st = store(env);
  if (url.pathname === "/bushitsu/__quests") {
    const quests = await st.questsFor(dayOf(), weekOf(), monthOf());
    return json({ today: dayOf(), ...streakOf(await st.questDays()), quests });
  }
  if (url.pathname === "/bushitsu/__quest" && request.method === "POST") {
    const f = await request.json().catch(() => ({}));
    const id = clean(f.id, 40);
    if (!id || !ACTS.includes(f.act)) return json({ ok: false }, 400);
    await st.questSet(id, f.act);
    return json({ ok: true });
  }
  return json({ ok: false }, 404);
}

export async function questAi(env, f) {
  const st = store(env);
  if (f.kind === "quests-read") return { ok: true, today: dayOf(), ...streakOf(await st.questDays()), quests: await st.questsRecent(60) };
  const items = (Array.isArray(f.items) ? f.items : []).slice(0, 12).map((q, i) => {
    const kind = KINDS.includes(q.kind) ? q.kind : null;
    const who = WHO.includes(String(q.who || "").toLowerCase()) ? String(q.who).toLowerCase() : null;
    const ask = clean(q.ask, 160);
    if (!kind || !who || !ask) return null;
    const period = kind === "daily" ? dayOf() : kind === "weekly" ? weekOf() : monthOf();
    return { id: clean(q.id, 40) || `${kind}-${period}-${who}-${Number(q.stars) || 1}`, kind, period, stars: Math.max(1, Math.min(3, Number(q.stars) || 1)), who, ask, why: clean(q.why, 120) };
  }).filter(Boolean);
  if (!items.length) return { ok: false, error: "items" };
  if (f.kind === "quests-add") { for (const q of items) await st.questAdd(q); } else await st.questsPut(items);
  return { ok: true, n: items.length };
}
