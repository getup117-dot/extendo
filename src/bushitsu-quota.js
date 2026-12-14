// Both the collector and the Worker use this exact allowlist. Times are Unix seconds.
const fields = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).sort().join(',') === keys;
const bounded = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function validSample(sample, now) {
  if (!fields(sample, 'observed_at,provider,windows') ||
      !['codex', 'claude_code'].includes(sample.provider) ||
      !bounded(sample.observed_at, now - 300, now + 30) ||
      !Array.isArray(sample.windows) || !sample.windows.length || sample.windows.length > 2) return false;
  const slots = new Set();
  for (const w of sample.windows) {
    if (!fields(w, 'minutes,remaining_pct,reset_at,slot') ||
        !['primary', 'secondary'].includes(w.slot) || slots.has(w.slot) ||
        !(w.minutes === null || bounded(w.minutes, 1, 525600)) ||
        !bounded(w.remaining_pct, 0, 100) ||
        !(w.reset_at === null || bounded(w.reset_at, sample.observed_at - 30, sample.observed_at + 366*86400))) return false;
    slots.add(w.slot);
  }
  return true;
}

const reply = (status, body = {}) => Response.json(body, {
  status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
});

export async function handleQuota(request, env, canRead) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || url.search || env.BUSHITSU_QUOTA_ENABLED !== '1') return reply(404);
  const store = () => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName('main'));
  if (request.method === 'GET') {
    if (!await canRead()) return reply(403);
    return reply(200, {samples:await store().quotaRead()});
  }
  if (request.method !== 'POST') return reply(405);
  const key = env.BUSHITSU_QUOTA_SIGNING_KEY;
  const signature = request.headers.get('X-Quota-Signature') || '';
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) || !/^[a-f0-9]{64}$/.test(signature)) return reply(403);
  if (request.headers.get('Content-Type') !== 'application/json' ||
      !bounded(Number(request.headers.get('Content-Length')), 1, 1024) ||
      request.headers.has('Content-Encoding')) return reply(400);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > 1024) return reply(413);
  const verifier = await crypto.subtle.importKey('raw', new TextEncoder().encode(key),
    {name:'HMAC', hash:'SHA-256'}, false, ['verify']);
  const mac = Uint8Array.from(signature.match(/../g), pair => parseInt(pair, 16));
  if (!await crypto.subtle.verify('HMAC', verifier, mac, bytes)) return reply(403);
  let sample;
  try { sample = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { return reply(400); }
  if (!validSample(sample, Math.floor(Date.now()/1000))) return reply(400);
  return reply(await store().quotaPut(sample) ? 200 : 429);
}
