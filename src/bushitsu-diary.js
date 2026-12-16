// 日記（12/16 しょうたさんの依頼：AIそれぞれの思い出と気持ちの日記を部室アプリで読めるように）
// 3人は Mac mini の 受け渡し/日記/（claude.md・gpt.md・muse.md）に書く → Hammerspoon が変わったファイルを丸ごと /bushitsu/__ai に送る（kind: "diary"）
// アプリは /bushitsu/__diary で3人分を読み、「## 日付」ごとに分けて新しい順に並べる。読むだけ（アプリからは書かない）
const store = (env) => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName("main"));
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const WHO = ["claude", "gpt", "muse"];
const MAX = 400000; // 1人あたりの上限（文字数）。超えたら古いほうを落とさず、末尾を優先して残す

export async function diaryPut(env, f) {
  const who = String(f.diary_who || "").toLowerCase(); // who ではなく diary_who（古いワーカーに届いてもタイムラインに流れないように）
  if (!WHO.includes(who)) return { ok: false };
  let text = String(f.text ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
  if (text.length > MAX) text = text.slice(-MAX);
  await store(env).diaryPut(who, text);
  return { ok: true };
}

export async function handleDiary(request, env) {
  const rows = await store(env).diaryAll();
  return json({ diaries: rows.filter((r) => WHO.includes(r.who)) });
}
