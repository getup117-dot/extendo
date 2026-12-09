// エクステン堂のワーカー
// ふだんは public フォルダのページをそのまま返す。/api/ で始まる道だけ、ここでプログラムを動かす。
import { handleShinkeiApi } from "./shinkei-api.js";
import { handleSeichiApi } from "./seichi-api.js";
import { handleSeichiExApi } from "./seichi-ex-api.js";
import { handleBeyApi } from "./bey-api.js";
import { handleBushitsu } from "./bushitsu-gate.js";
import { bushitsuTick } from "./bushitsu-sns.js";
import { handleRoom2 } from "./room2.js";
import { handleMuseIconApi } from "./muse-icon-api.js";
export { BushitsuStore } from "./bushitsu-sns.js"; // AI部室アプリのタイムライン
export { BeyStore } from "./bey-api.js"; // ベイ出没マップの投稿を保存する場所

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/shinkei/generate") return handleShinkeiApi(request, env);
    if (url.pathname.startsWith("/api/seichi-ex/")) return handleSeichiExApi(request, env);
    if (url.pathname.startsWith("/api/seichi/")) return handleSeichiApi(request, env);
    if (url.pathname.startsWith("/api/bey/")) return handleBeyApi(request, env);
    if (url.pathname === "/api/muse-icon") return handleMuseIconApi(request);
    if (url.pathname === "/bushitsu" || url.pathname.startsWith("/bushitsu/")) return handleBushitsu(request, env, ctx);
    if (url.pathname.startsWith("/room2/")) return handleRoom2(request, env, ctx); // AI第二部室の入口（Duet・Dot）
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
  // 2時間おき：AI部室アプリの3人が自分でつぶやく
  async scheduled(event, env, ctx) {
    ctx.waitUntil(bushitsuTick(env));
  },
};
