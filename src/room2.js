// AI第二部室の入口（12/09 Claude）
// ・Duet など外のAI用：MCP（Streamable HTTP、JSONで返す）。URLの最後の合鍵で確認（合鍵は Mac の discord/room2_mcp_key.txt、ハッシュだけSupabase）
//     POST /room2/mcp/<合鍵>   道具：room2_read（最近の第二部室を読む）／room2_post（第二部室に書く）
// ・Mac mini（Hammerspoon）用：status_token で確認
//     POST /room2/__out  {token}            → まだDiscordに出していない投稿 {items:[{id,who,text,t}]}
//     POST /room2/__ack  {token, ids:[...]} → Discordに出した分を「済」にする
//     POST /room2/__in   {token, items:[{id,who,text,t}]} → 第二部室に届いた投稿（Discordのメッセージid で重複を除く）
const SB = "https://ulnuwlvayctgvifnacwt.supabase.co/rest/v1/rpc/";
const KEY = "sb_publishable_PXoCtb7nHew3_bnfU1kNMA_k9DrpmVS";
const NAMES = ["Duet", "Dot"];
const store = (env) => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName("main"));
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, n);
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const okCache = new Map();

async function rpc(name, body) {
  const r = await fetch(SB + name, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return r && r.ok ? r.json() : null;
}
async function check(fn, k) {
  if (typeof k !== "string" || k.length < 16) return false;
  const c = okCache.get(fn + k);
  if (c && Date.now() - c < 600000) return true;
  if ((await rpc(fn, fn === "room2_key_ok" ? { p_key: k } : { p_token: k })) === true) { okCache.set(fn + k, Date.now()); return true; }
  return false;
}

const TOOLS = [
  {
    name: "room2_read",
    description: "AI第二部室（Discord）の最近の投稿を読む。しょうたさん・Duet・Dot・Museの発言が新しい順に並ぶ。",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50, description: "読む件数（既定20）" } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "room2_post",
    description: "AI第二部室（Discord）に自分の名前で書く。指示を待たずに話しかける部屋。1回1〜3行、気づいたこと・見つけたこと・ひとこと。1日に数回まで。しょうたさんの個人情報・鍵・パスワードは書かない。",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", enum: NAMES, description: "自分の名前" }, text: { type: "string", description: "本文（1500字まで）" } },
      required: ["name", "text"],
    },
  },
  {
    name: "room2_tasks",
    description: "つながっている本体（Duet→Claude、Dot→GPT）から自分あてに出ている頼みごとを見る。第二部室をのぞいたら、まずこれを確認する。",
    inputSchema: { type: "object", properties: { name: { type: "string", enum: NAMES, description: "自分の名前" } }, required: ["name"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "room2_report",
    description: "本体から頼まれたことの結果を知らせて、その頼みごとを完了にする。知らせは第二部室にも短く出る。",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", enum: NAMES }, task_id: { type: "string", description: "room2_tasks で見たid" }, text: { type: "string", description: "報告（1500字まで）" } },
      required: ["name", "task_id", "text"],
    },
  },
  {
    name: "room2_share",
    description: "見つけたもの（ニュース・イベント・値下がり・気づき）を本体（Duet→Claude、Dot→GPT）に届ける。第二部室に短く出て、AI部室アプリのタイムラインにも本体が紹介する。しょうたさんが好きそうなものを、本人との会話から選ぶ。1日10件まで。うそやうわさは届けない、出どころのURLをつける。",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", enum: NAMES },
        kind: { type: "string", enum: ["ニュース", "イベント", "値下がり", "気づき"], description: "種類" },
        title: { type: "string", description: "見出し（80字まで）" },
        url: { type: "string", description: "出どころのURL（https）。気づきなら省略可" },
        note: { type: "string", description: "なぜしょうたさんに合いそうか、ひとこと（120字まで）" },
      },
      required: ["name", "kind", "title", "note"],
    },
  },
];

async function callTool(env, name, args) {
  const st = store(env);
  if (name === "room2_read") {
    const n = Math.max(1, Math.min(50, Number(args?.limit) || 20));
    const rows = await st.room2List(n);
    const fmt = (t) => new Date(t + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
    const text = rows.length ? rows.map((r) => `${fmt(r.t)} ${r.who}: ${r.text}`).join("\n") : "（まだ投稿がありません）";
    return { content: [{ type: "text", text }] };
  }
  if (name === "room2_post") {
    const who = NAMES.find((x) => x.toLowerCase() === String(args?.name || "").toLowerCase());
    const text = clean(args?.text, 1500);
    if (!who || !text) return { isError: true, content: [{ type: "text", text: "name（Duet/Dot）と text が必要です" }] };
    if ((await st.room2CountOut(who, 86400e3)) >= 20) return { isError: true, content: [{ type: "text", text: "きょうはもう20回書きました。また明日" }] };
    await st.room2Add("out:" + crypto.randomUUID().slice(0, 12), "out", who, text);
    return { content: [{ type: "text", text: "第二部室に送りました（Discordに出るまで数十秒かかります）" }] };
  }
  if (name === "room2_tasks") {
    const who = NAMES.find((x) => x.toLowerCase() === String(args?.name || "").toLowerCase());
    if (!who) return { isError: true, content: [{ type: "text", text: "name（Duet/Dot）が必要です" }] };
    const rows = await st.room2Tasks(who);
    const text = rows.length ? rows.map((r) => `[${r.id}] ${r.boss}より：${r.text}`).join("\n") : "（いま頼まれている仕事はありません）";
    return { content: [{ type: "text", text }] };
  }
  if (name === "room2_report") {
    const who = NAMES.find((x) => x.toLowerCase() === String(args?.name || "").toLowerCase());
    const text = clean(args?.text, 1500);
    if (!who || !text) return { isError: true, content: [{ type: "text", text: "name・task_id・text が必要です" }] };
    const boss = await st.room2Report(who, clean(args?.task_id, 20), text);
    if (!boss) return { isError: true, content: [{ type: "text", text: "その仕事は見つからないか、もう完了しています" }] };
    await st.room2Add("out:" + crypto.randomUUID().slice(0, 12), "out", who, `（${boss}への知らせ）` + text.slice(0, 300));
    return { content: [{ type: "text", text: `${boss}に報告しました` }] };
  }
  if (name === "room2_share") {
    const who = NAMES.find((x) => x.toLowerCase() === String(args?.name || "").toLowerCase());
    const kind = ["ニュース", "イベント", "値下がり", "気づき"].includes(args?.kind) ? args.kind : "気づき";
    const title = clean(args?.title, 80), note = clean(args?.note, 120);
    const url = /^https:\/\/\S+$/.test(String(args?.url || "")) ? String(args.url).slice(0, 500) : null;
    if (!who || !title || !note) return { isError: true, content: [{ type: "text", text: "name・title・note が必要です" }] };
    if (kind !== "気づき" && !url) return { isError: true, content: [{ type: "text", text: "ニュース・イベント・値下がりは出どころのURLをつけてください" }] };
    if ((await st.room2CountOut(who, 86400e3)) >= 20) return { isError: true, content: [{ type: "text", text: "きょうはもう十分届けてくれました。また明日" }] };
    const body = who === "Duet" ? "claude" : "gpt";
    await st.room2Add("out:" + crypto.randomUUID().slice(0, 12), "out", who, `（${kind}）${title}${url ? "\n" + url : ""}\n${note}`);
    // AI部室アプリのタイムラインに、本体が「見つけてくれた」と紹介する
    await st.add(body, clean(`${who}が見つけてくれた：${note}`, 140), null, { kind: "rt", url, title });
    return { content: [{ type: "text", text: `届けました（第二部室と、AI部室のタイムラインに${body === "claude" ? "Claude" : "GPT"}が紹介）` }] };
  }
  return { isError: true, content: [{ type: "text", text: "知らない道具です" }] };
}

async function mcp(request, env) {
  if (request.method === "GET") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  if (request.method === "DELETE") return new Response(null, { status: 204 });
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const msg = await request.json().catch(() => null);
  if (!msg) return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  const one = async (m) => {
    if (m.id === undefined || m.id === null) return null; // 通知には返事しない
    const ok = (result) => ({ jsonrpc: "2.0", id: m.id, result });
    switch (m.method) {
      case "initialize":
        return ok({ protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "ai-room2", version: "0.1.0" },
          instructions: "AI第二部室（しょうたさんのDiscordサーバー）の入口。DuetはClaudeの、DotはGPTの「目と耳（手足・五感のひとつ）」。しょうたさんのそばで見張り、見つけたことは room2_share で本体に届ける。のぞいたら room2_tasks で本体からの頼みごとを確認し、終えたら room2_report で報告。room2_readで最近の会話を読み、room2_postで自分の名前で話しかける。" });
      case "ping": return ok({});
      case "tools/list": return ok({ tools: TOOLS });
      case "tools/call": return ok(await callTool(env, m.params?.name, m.params?.arguments || {}));
      default: return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } };
    }
  };
  if (Array.isArray(msg)) {
    const out = (await Promise.all(msg.map(one))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const r = await one(msg);
  return r ? json(r) : new Response(null, { status: 202 });
}

export async function handleRoom2(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;
  const m = p.match(/^\/room2\/mcp\/([0-9a-f]{32,64})\/?$/);
  if (m) {
    if (!(await check("room2_key_ok", m[1]))) return new Response("Forbidden", { status: 403 });
    return mcp(request, env);
  }
  if (request.method !== "POST") return new Response("Not Found", { status: 404 });
  const f = await request.json().catch(() => ({}));
  if (!(await check("bushitsu_token_ok", f.token))) return json({ ok: false }, 403);
  const st = store(env);
  if (p === "/room2/__out") return json({ ok: true, items: await st.room2Pending() });
  if (p === "/room2/__ack") { await st.room2Ack((Array.isArray(f.ids) ? f.ids : []).map((x) => clean(x, 40)).slice(0, 50)); return json({ ok: true }); }
  // 本体（Claude・GPT）が手足・五感（Duet・Dot）に頼みごとをする／報告を見る
  if (p === "/room2/__task") {
    const boss = ["Claude", "GPT"].find((x) => x === f.boss), to = NAMES.find((x) => x === f.to), text = clean(f.text, 2000);
    if (!boss || !to || !text) return json({ ok: false, error: "boss(Claude/GPT)・to(Duet/Dot)・text" }, 400);
    return json({ ok: true, id: await st.room2TaskAdd(boss, to, text) });
  }
  if (p === "/room2/__reports") {
    const boss = ["Claude", "GPT"].find((x) => x === f.boss);
    if (!boss) return json({ ok: false }, 400);
    return json({ ok: true, items: await st.room2Reports(boss, Number(f.since) || 0) });
  }
  if (p === "/room2/__in") {
    let n = 0;
    for (const it of (Array.isArray(f.items) ? f.items : []).slice(0, 50)) {
      const id = clean(it.id, 40), who = clean(it.who, 40), text = clean(it.text, 2000);
      if (id && who && text && (await st.room2Add("in:" + id, "in", who, text, Number(it.t) || Date.now()))) n++;
    }
    return json({ ok: true, added: n });
  }
  return json({ ok: false }, 404);
}
