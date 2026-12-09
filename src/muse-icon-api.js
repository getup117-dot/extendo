// Muse名刺メーカー（/muse/）用：Museのアイコン画像を代わりに取ってきて返す。
// よそのサイトの画像はそのままだと名刺画像に焼き込めないため、このサイト経由で渡す。
// 画像（2MBまで）だけを通し、それ以外は断る。
const MAX = 2 * 1024 * 1024;

export async function handleMuseIconApi(request) {
  const u = new URL(request.url).searchParams.get("u") || "";
  let target;
  try { target = new URL(u); } catch { return new Response("bad url", { status: 400 }); }
  if (target.protocol !== "https:") return new Response("https only", { status: 400 });

  let res;
  try {
    res = await fetch(target.toString(), { headers: { "User-Agent": "extendo-muse-card" }, redirect: "follow", cf: { cacheTtl: 3600 } });
  } catch { return new Response("fetch failed", { status: 502 }); }
  if (!res.ok) return new Response("not found", { status: 404 });

  const type = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (!/^image\/(png|jpeg|webp|gif)$/.test(type)) return new Response("not an image", { status: 415 });
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX) return new Response("too large", { status: 413 });
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX) return new Response("too large", { status: 413 });

  return new Response(buf, {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff" },
  });
}
