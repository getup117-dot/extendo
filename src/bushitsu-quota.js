// Both the collector and the Worker use this exact allowlist. Times are Unix seconds.
const fields = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).sort().join(',') === keys;
const bounded = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function validSample(sample, now) {
  if (!fields(sample, 'observed_at,provider,windows') ||
      !['codex', 'claude', 'claude_code', 'muse'].includes(sample.provider) ||
      !bounded(sample.observed_at, now - 300, now + 30) ||
      !Array.isArray(sample.windows) || !sample.windows.length || sample.windows.length > 2) return false;
  if (sample.provider === 'muse' && (sample.windows.length !== 1 ||
      sample.windows[0]?.slot !== 'primary' || sample.windows[0]?.minutes !== 10080 ||
      !bounded(sample.windows[0]?.reset_at, sample.observed_at - 86400, sample.observed_at + 8*86400) ||
      (sample.windows[0].reset_at + 9*3600) % 86400 !== 0)) return false;
  const slots = new Set();
  for (const w of sample.windows) {
    if (!fields(w, 'minutes,remaining_pct,reset_at,slot') ||
        !['primary', 'secondary'].includes(w.slot) || slots.has(w.slot) ||
        !(w.minutes === null || bounded(w.minutes, 1, 525600)) ||
        !bounded(w.remaining_pct, 0, 100) ||
        !(w.reset_at === null || bounded(w.reset_at, sample.observed_at - (sample.provider === 'muse' ? 86400 : 30), sample.observed_at + 366*86400))) return false;
    if (sample.provider === 'claude' && w.minutes !== (w.slot === 'primary' ? 300 : 10080)) return false;
    slots.add(w.slot);
  }
  return true;
}

const reply = (status, body = {}) => Response.json(body, {
  status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
});

export async function handleQuota(request, env, canRead) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || url.search || env.BUSHITSU_QUOTA_ENABLED === '0') return reply(404);
  const store = () => env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName('main'));
  if (request.method === 'GET') {
    if (!await canRead()) return reply(403);
    const db = store();
    const samples = await db.quotaRead();
    const claudeRefresh = env.BUSHITSU_CLAUDE_REFRESH_ENABLED === '1' ? await db.quotaRefresh('status') : null;
    const museRefresh = env.BUSHITSU_MUSE_REFRESH_ENABLED === '1' ? await db.quotaRefresh('status','muse') : null;
    return reply(200, {samples,claudeRefresh,museRefresh});
  }
  if (request.method !== 'POST') return reply(405);
  const keyHex = request.headers.get('X-Quota-Public') || '';
  const signature = request.headers.get('X-Quota-Signature') || '';
  if (!/^[a-f0-9]{182}$/.test(keyHex) || !/^[a-f0-9]{128}$/.test(signature)) return reply(403);
  if (request.headers.get('Content-Type') !== 'application/json' ||
      !bounded(Number(request.headers.get('Content-Length')), 1, 1024) ||
      request.headers.has('Content-Encoding')) return reply(400);
  const keyBytes = unhex(keyHex);
  const digest = await crypto.subtle.digest('SHA-256', keyBytes);
  if (hex(digest) !== senderDigest) return reply(403);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > 1024) return reply(413);
  const verifier = await crypto.subtle.importKey('spki', keyBytes,
    {name:'ECDSA', namedCurve:'P-256'}, false, ['verify']);
  if (!await crypto.subtle.verify({name:'ECDSA', hash:'SHA-256'}, verifier, unhex(signature), bytes)) return reply(403);
  let sample;
  try { sample = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
  catch { return reply(400); }
  if (!validSample(sample, Math.floor(Date.now()/1000))) return reply(400);
  if (sample.provider === 'muse' && env.BUSHITSU_MUSE_REFRESH_ENABLED !== '1') return reply(404);
  const db = store();
  if (!await db.quotaPut(sample)) return reply(429);
  const row = (await db.quotaRead()).find(value => value.provider === sample.provider);
  if (JSON.stringify(row) !== JSON.stringify(sample)) return reply(503);
  return reply(200, {ok:true, observed_at:row.observed_at});
}

// SHA-256 of the sender's SPKI. The signing key stays on the collecting device.
const senderDigest = '99fdfefdec15fe789940d4020aa704ef33ba77e6d7160050b6b257e511b0c8f9';
const unhex = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');


export async function requestClaudeRefresh(request, env, canRead) {
  const url = new URL(request.url);
  const provider = request.headers.get('X-Quota-Provider') ?? 'claude';
  if (!['claude','muse'].includes(provider)) return reply(400);
  const enabled = provider === 'muse' ? env.BUSHITSU_MUSE_REFRESH_ENABLED : env.BUSHITSU_CLAUDE_REFRESH_ENABLED;
  if (url.protocol !== 'https:' || url.search ||
      env.BUSHITSU_QUOTA_ENABLED === '0' || enabled !== '1') return reply(404);
  if (request.method !== 'POST') return reply(405);
  if (request.headers.get('Origin') !== url.origin || !await canRead()) return reply(403);
  const kind = request.headers.get('X-Quota-Refresh');
  if (kind !== 'auto' && !(provider === 'claude' && kind === 'manual')) return reply(400);
  const store = env.BUSHITSU_STORE.get(env.BUSHITSU_STORE.idFromName('main'));
  return reply(200, await (provider === 'claude' ? store.quotaRefresh(kind) : store.quotaRefresh(kind, provider)));
}
