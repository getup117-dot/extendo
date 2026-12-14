import { questAi } from "./bushitsu-quest.js";
// わたし育成（日課ページ）：HP/MP・瞑想・黒板・再開カード。入室チェックの内側だけで読み書きする
// 3人（Mac miniのClaude・GPT・Muse）は discord/ikusei.md に1行書く → Hammerspoon が /bushitsu/__ai に送る（kind: "ikusei"）
//   黒板 Claude 進んだ: 見出しを3案出した        （進んだ／休んだ）
//   メーター 睡眠72 食事80 運動40 リフレッシュ50 ストレス中 調子軽   （書いた項目だけ上書き。0〜100、ストレスは低中高、調子は軽中）
//   カード タイトル｜前回やったこと｜次の一手
//   おつかい デイリー ★★★ claude｜おねがい｜なぜ   （ウィークリー・マンスリーも。おねがい掲示板＝ルール13章）
const store = (env) => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName("main"));
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const dayOf = (t = Date.now()) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10); // 日本時間の日付
const lastDays = (n) => Array.from({ length: n }, (_, i) => dayOf(Date.now() - (n - 1 - i) * 86400e3));
const WHO = { claude: "claude", gpt: "gpt", muse: "muse", しょうた: "me" };

// 12/10 しょうたさん「瞑想だけで、そんなにMPは上がらない」→ 瞑想はMPの中身ではなく、上乗せの小さなボーナスにする
// 瞑想の分数 → ボーナス（最大+15。1分+3・7分+7・15分+11・30分+15）
const medBonus = (min) => (min > 0 ? Math.min(15, Math.round(15 * Math.sqrt(Math.min(min, 30) / 30))) : 0);
const STRESS = { 低: 100, 中: 60, 高: 25 };
const avg = (a) => { const v = a.filter((x) => typeof x === "number"); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null; };

// MP＝リフレッシュとストレスの平均（材料がなければ瞑想した日だけ50を土台にする）＋瞑想ボーナス
function hpmp(m, min) {
  m = m || {};
  let mp = avg([m.refresh, STRESS[m.stress]]);
  const b = medBonus(min || 0);
  if (b) mp = Math.min(100, (mp ?? 50) + b);
  return { hp: avg([m.sleep, m.food, m.move]), mp };
}

export async function handleIkusei(request, env) {
  const url = new URL(request.url);
  const st = store(env);
  const today = dayOf();
  if (url.pathname === "/bushitsu/__ikusei") {
    const days = lastDays(7);
    const { meters, med, board, cards } = await st.ikusei(today, days);
    const M = Object.fromEntries(meters.map((m) => [m.day, m]));
    const D = Object.fromEntries(med.map((m) => [m.day, m.min]));
    const week = days.map((d) => ({ day: d, ...hpmp(M[d], D[d]), med: D[d] || 0 }));
    const m = M[today] || {};
    const card = cards.find((c) => c.skip !== today) || null;
    const now = hpmp(m, D[today]);
    // きょうの天気：HPとMPの平均で5段階（85以上 快晴／70〜84 晴れ／40〜69 くもり／25〜39 小雨／25未満 雨）。材料がない日は3人の「調子」を参考に、それもなければ null
    const v = avg([now.hp, now.mp]);
    const wx = v == null ? (m.cond === "中" ? "くもり" : m.cond === "軽" ? "小雨" : null) : v >= 85 ? "快晴" : v >= 70 ? "晴れ" : v >= 40 ? "くもり" : v >= 25 ? "小雨" : "雨";
    return json({
      today, wx, cond: ["快晴", "晴れ", "くもり"].includes(wx) ? "中" : "軽", // cond は古い画面向けに残す
      meter: { sleep: m.sleep ?? null, food: m.food ?? null, move: m.move ?? null, refresh: m.refresh ?? null, stress: m.stress ?? null, med: medBonus(D[today] || 0), medMin: D[today] || 0 },
      ...now, week, board, card, more: cards.filter((c) => c.skip !== today).length > 1,
    });
  }
  if (url.pathname === "/bushitsu/__med" && request.method === "POST") {
    const f = await request.json().catch(() => ({}));
    const min = Math.round(Number(f.min));
    if (!(min >= 1 && min <= 60)) return json({ ok: false }, 400);
    await st.addMed(today, min);
    return json({ ok: true });
  }
  if (url.pathname === "/bushitsu/__card" && request.method === "POST") {
    const f = await request.json().catch(() => ({}));
    const id = clean(f.id, 20);
    if (f.act === "next" && id) await st.skipCard(id, today);
    else if (f.act === "rest") {
      const text = "今日は続きを休むと決めた";
      if (!(await st.hasBoard(today, "me", text))) await st.addBoard(today, "me", "休んだ", text);
      if (id) await st.skipCard(id, today);
    } else return json({ ok: false }, 400);
    return json({ ok: true });
  }
  return json({ ok: false }, 404);
}

// 3人からの1行（トークン確認済み）
export async function ikuseiLine(env, line) {
  const st = store(env);
  const today = dayOf();
  line = clean(line, 400);
  let m;
  if ((m = line.match(/^黒板\s+(\S+)\s+(進んだ|休んだ)[:：]\s*(.+)$/))) {
    const who = WHO[m[1].toLowerCase()] || WHO[m[1]];
    if (!who) return { ok: false, error: "名前" };
    await st.addBoard(today, who, m[2], clean(m[3], 80));
    return { ok: true };
  }
  if ((m = line.match(/^メーター\s+(.+)$/))) {
    const o = {};
    const num = (k, re) => { const x = m[1].match(re); if (x) o[k] = Math.max(0, Math.min(100, Number(x[1]))); };
    num("sleep", /睡眠\s*(\d+)/); num("food", /食事\s*(\d+)/); num("move", /運動\s*(\d+)/); num("refresh", /リフレッシュ\s*(\d+)/);
    const s = m[1].match(/ストレス\s*(低|中|高)/); if (s) o.stress = s[1];
    const c = m[1].match(/調子\s*(軽|中)/); if (c) o.cond = c[1];
    if (!Object.keys(o).length) return { ok: false, error: "項目なし" };
    await st.setMeter(today, o);
    return { ok: true };
  }
  if ((m = line.match(/^カード\s+(.+)$/))) {
    const [title, last, next] = m[1].split(/[｜|]/).map((x) => clean(x, 120));
    if (!title || !next) return { ok: false, error: "タイトル｜前回｜次の一手" };
    await st.addCard(title, last || "", next);
    return { ok: true };
  }
  if ((m = line.match(/^おつかい\s+(デイリー|ウィークリー|マンスリー)\s+(★{1,3})\s+(claude|gpt|muse)\s*[｜|](.+)$/i))) {
    const [ask, why] = m[4].split(/[｜|]/).map((x) => clean(x, 160));
    const kind = { デイリー: "daily", ウィークリー: "weekly", マンスリー: "monthly" }[m[1]];
    const r = await questAi(env, { kind: "quests-add", items: [{ kind, stars: m[2].length, who: m[3].toLowerCase(), ask, why }] });
    return r;
  }
  return { ok: false, error: "形がちがう" };
}
