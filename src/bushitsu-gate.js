import { handleQuota, requestClaudeRefresh } from "./bushitsu-quota.js";
// AI部室アプリ（/bushitsu/）の入室チェック。しょうたさんだけが見られるようにする
// 合言葉はここには書かない（Supabaseに暗号化して保存し、照合もSupabase側でする）
const SB = "https://ulnuwlvayctgvifnacwt.supabase.co/rest/v1/rpc/";
const KEY = "sb_publishable_PXoCtb7nHew3_bnfU1kNMA_k9DrpmVS";
const ok = new Map(); // 確認済みの合鍵（10分覚える）

async function rpc(name, body) {
  const r = await fetch(SB + name, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) return null;
  return r.json();
}
function getCookie(req) {
  const m = (req.headers.get("Cookie") || "").match(/(?:^|;\s*)bs_tok=([0-9a-f]{64})/);
  return m ? m[1] : null;
}
const setCookie = (tok) => `bs_tok=${tok}; Path=/bushitsu; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
async function valid(tok) {
  if (!tok) return false;
  const t = ok.get(tok);
  if (t && Date.now() - t < 3600000) return true;
  const r = await rpc("bushitsu_check", { p_token: tok });
  if (r === true) { ok.set(tok, Date.now()); return true; }
  return false;
}
const json = (o, h = {}) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...h } });

import { handleBushitsuSns, handleBushitsuAi } from "./bushitsu-sns.js";
import { handleIkusei } from "./bushitsu-ikusei.js";
import { handleQuest } from "./bushitsu-quest.js";
import { handleDiary } from "./bushitsu-diary.js";

export async function handleBushitsu(request, env, ctx) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p === "/bushitsu/__quota" || p === "/bushitsu/__quota-refresh") {
    const handler = p === "/bushitsu/__quota" ? handleQuota : requestClaudeRefresh;
    return handler(request, env, async () => {
      const token = getCookie(request);
      return !!token && (await rpc("bushitsu_check", { p_token: token })) === true;
    });
  }
  const ua = request.headers.get("User-Agent") || "";
  if (p === "/bushitsu/__login" && request.method === "POST") {
    const f = await request.json().catch(() => ({}));
    const tok = await rpc("bushitsu_login", { p_pass: String(f.pass || ""), p_ua: ua });
    return tok ? json({ ok: true }, { "Set-Cookie": setCookie(tok) }) : json({ ok: false });
  }
  if (p === "/bushitsu/__ai" && request.method === "POST") {
    return handleBushitsuAi(request, env, async (t) => typeof t === "string" && t.length >= 16 && (await rpc("bushitsu_token_ok", { p_token: t })) === true);
  }
  if (p === "/bushitsu/__request" && request.method === "POST") {
    const r = await rpc("bushitsu_request", { p_ua: ua });
    return json(r || { error: "busy" });
  }
  if (p === "/bushitsu/__poll") {
    const id = url.searchParams.get("id") || "";
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ ok: false });
    const tok = await rpc("bushitsu_poll", { p_id: id });
    return tok ? json({ ok: true }, { "Set-Cookie": setCookie(tok) }) : json({ ok: false });
  }
  if (await valid(getCookie(request))) {
    // 3人の状態表示（考え中／ひと段落）。外からは読めないようにSupabase側で合鍵を確かめる
    if (p === "/bushitsu/__status") return json((await rpc("bushitsu_status_read", { p_token: getCookie(request) })) || []);
    if (p === "/bushitsu/__ikusei" || p === "/bushitsu/__med" || p === "/bushitsu/__card") return handleIkusei(request, env);
    if (p === "/bushitsu/__quests" || p === "/bushitsu/__quest") return handleQuest(request, env);
    if (p === "/bushitsu/__diary") return handleDiary(request, env);
    if (p === "/bushitsu/__posts" || p === "/bushitsu/__post" || p === "/bushitsu/__news") return handleBushitsuSns(request, env, ctx);
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    // 絵は端末に1週間とっておく（2回目から速い）。ページ本体は毎回新しく
    out.headers.set("Cache-Control", p.startsWith("/bushitsu/img/") ? "private, max-age=604800" : "private, no-store");
    out.headers.set("X-Robots-Tag", "noindex");
    return out;
  }
  if (p === "/bushitsu" || p === "/bushitsu/" || p === "/bushitsu/index.html") {
    return new Response(PAGE, { status: 401, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
}

const PAGE = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>AI部室</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1115;color:#e7e9ea;font:15px/1.6 system-ui,"Hiragino Sans",sans-serif}
main{width:min(340px,88vw)}h1{font-size:20px;margin:0 0 4px}p{color:#7d838b;margin:0 0 18px;font-size:13px}
input{width:100%;box-sizing:border-box;border:0;border-radius:12px;background:#181b21;color:#e7e9ea;font-size:16px;padding:12px;margin-bottom:10px}
button{width:100%;min-height:44px;border:0;border-radius:99px;background:#1d9bf0;color:#fff;font-weight:700;font-size:15px}
.sub{background:transparent;border:1px solid #2a2e35;color:#e7e9ea;margin-top:18px}
#msg{color:#f4212e;min-height:1.6em;margin:6px 0 0}#code{font-size:34px;letter-spacing:.2em;font-weight:700;text-align:center;margin:12px 0}</style></head>
<body><main>
<h1>AI部室</h1><p>はじめての端末です。合言葉を入れてください。</p>
<form id="f"><input id="pw" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" style="-webkit-text-security:disc" placeholder="合言葉（ひらがな）" aria-label="合言葉"><button>入る</button></form>
<p id="msg"></p>
<button class="sub" id="req">Claudeのチャットで許可してもらう</button>
<div id="wait" hidden><div id="code"></div><p id="wp"></p></div>
</main><script>
const $=s=>document.querySelector(s);
$('#f').onsubmit=async e=>{e.preventDefault();$('#msg').textContent='';const r=await fetch('/bushitsu/__login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pass:$('#pw').value})}).then(r=>r.json()).catch(()=>({}));if(r.ok)location.reload();else $('#msg').textContent='合言葉がちがいます（続けてまちがえると15分休みます）'};
$('#req').onclick=async()=>{const r=await fetch('/bushitsu/__request',{method:'POST'}).then(r=>r.json()).catch(()=>({}));if(!r||!r.id){$('#msg').textContent='いまは受け付けられません。少し待ってください';return}
$('#req').hidden=true;$('#wait').hidden=false;$('#code').textContent=r.code;$('#wp').textContent='Claudeのチャットに「部室 '+r.code+' を許可」と送ってください。許可されると自動で開きます。';
const t=setInterval(async()=>{const q=await fetch('/bushitsu/__poll?id='+r.id).then(r=>r.json()).catch(()=>({}));if(q.ok){clearInterval(t);location.reload()}},4000)};
</script></body></html>`;
