/**
 * ant-command-api: the voice and the words behind Ant Command on superinstance.dev.
 *
 *   GET  /api/health                  what is running
 *   POST /api/transcribe   audio      -> { text }   push-to-talk, Workers AI Whisper
 *   POST /api/command      JSON       -> { id }     which order the commander meant
 *   POST /api/officer      JSON       -> { text }   the field officer's report, spoken
 *   POST /api/thought      JSON       -> { text }   one ant's thought, in its voice
 *
 * The game works without this Worker: it falls back to buttons and written reports.
 * Nothing sent here is stored. No keys live in the page; instead:
 *  - only the origins in ALLOWED_ORIGINS get CORS, and a POST from any other
 *    origin, or with none, is refused (a script can still fake the header);
 *  - every route is rate limited per client address (Workers Rate Limiting binding,
 *    with an in-memory fallback);
 *  - bodies are capped (audio 1 MB, JSON 4 KB), and text fields are cut short;
 *  - a model's words are kept only if every number in them was in what we sent, and
 *    an order is kept only if it is one of the nine; the officer's words are kept
 *    only if the order they name first is the one the game recommends.
 * For a hard spending ceiling, route the AI binding through AI Gateway with a limit.
 */

export const STT_MODEL = '@cf/openai/whisper-large-v3-turbo';
export const TEXT_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct'; // used when the TEXT_MODEL variable is not set
export const ORDER_IDS = ['hold', 'follow', 'nose', 'rain', 'dry', 'scouts', 'recall', 'mark', 'unmark'];
const MAX_AUDIO = 1024 * 1024, MAX_JSON = 4096;
const AUDIO_TYPES = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/mpeg', 'audio/wav', 'audio/x-wav']);
const FILLER_RE = /^(you|thank you|thanks for watching|thanks|bye|\.|,|hmm|uh|um)+[\s.,!?]*$/i;

function allowed(env) { return String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean); }
function cors(request, env) {
  const o = request.headers.get('Origin');
  if (!o || !allowed(env).includes(o)) return {};
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600', Vary: 'Origin' };
}
function json(request, env, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(request, env) } });
}

const buckets = new Map();
async function limited(env, binding, key, perMin) {
  const b = env[binding];
  if (b && typeof b.limit === 'function') { const { success } = await b.limit({ key }); return !success; }
  const now = Date.now(); let t = buckets.get(binding + key);
  if (!t || now >= t.reset) { t = { n: perMin, reset: now + 60000 }; buckets.set(binding + key, t); }
  if (buckets.size > 5000) buckets.clear();
  if (t.n <= 0) return true; t.n -= 1; return false;
}

async function readCapped(request, limit) {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader(), parts = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.byteLength; if (total > limit) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(total); let off = 0; for (const p of parts) { out.set(p, off); off += p.byteLength; }
  return out;
}
function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]+/g, ' ').slice(0, n);

// Every number written in a text, as it would be read ("12", "0.3", "45%").
export function numbers(text) { return new Set((String(text).match(/\d+(?:\.\d+)?/g) || []).map(x => String(+x))); }
// Keep a model's words only if they bring no number we did not give it.
export function honest(out, source) {
  const have = numbers(source);
  for (const x of numbers(out)) if (!have.has(x)) return false;
  return true;
}

async function chat(env, system, user, maxTokens) {
  const r = await env.AI.run(env.TEXT_MODEL || TEXT_MODEL, {
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }], max_tokens: maxTokens, temperature: 0.4,
  });
  // Workers AI answers in one of two shapes, depending on the model.
  return clip(r?.choices?.[0]?.message?.content || r?.response || '', 600).trim().replace(/^["']|["']$/g, '');
}

async function readJson(request) {
  const buf = await readCapped(request, MAX_JSON); if (buf === null) return { error: 413 };
  try { return { body: JSON.parse(new TextDecoder().decode(buf)) }; } catch { return { error: 400 }; }
}

async function transcribe(request, env) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!AUDIO_TYPES.has(type)) return json(request, env, { error: 'Send a short audio clip (webm, ogg, mp4, mpeg or wav).' }, 415);
  const buf = await readCapped(request, MAX_AUDIO);
  if (buf === null) return json(request, env, { error: 'That clip is too long. Hold the button for a few seconds at most.' }, 413);
  if (!buf.byteLength) return json(request, env, { error: 'Empty clip.' }, 400);
  let r;
  try { r = await env.AI.run(STT_MODEL, { audio: b64(buf), language: 'en', vad_filter: true, condition_on_previous_text: false }); }
  catch (e) { console.error('whisper failed', e && e.message); return json(request, env, { error: 'Could not hear that just now.' }, 502); }
  let text = clip(r && r.text, 300).trim();
  if (FILLER_RE.test(text)) text = '';
  return json(request, env, { text });
}

async function command(request, env, body) {
  const text = clip(body.text, 300), offered = (Array.isArray(body.options) ? body.options : []).map(o => clip(o && o.id, 20)).filter(id => ORDER_IDS.includes(id)).slice(0, 3);
  if (!text) return json(request, env, { id: null });
  const list = ORDER_IDS.map(id => `${id}${offered.includes(id) ? ' (offered)' : ''}`).join(', ');
  let out = '';
  try {
    out = await chat(env, 'You turn a game commander\'s spoken words into one order id. Answer with exactly one id from the list, or none. No other words.',
      `Orders: ${list}. Offered orders in order: ${offered.join(', ') || 'none'}. The commander said: "${text}"`, 8);
  } catch (e) { console.error('command failed', e && e.message); return json(request, env, { id: null }, 502); }
  const id = (out.toLowerCase().match(/[a-z]+/) || [''])[0];
  return json(request, env, { id: ORDER_IDS.includes(id) ? id : null });
}

// The page marks the first order as the officer's suggestion, so the words must name it first.
// "Sending scouts" counts as "Send scouts".
const plain = s => s.toLowerCase().replace(/pping\b/g, 'p').replace(/(\w{2})ing\b/g, '$1');
export function advises(out, labels) {
  const t = plain(out), at = labels.map(l => t.indexOf(plain(l)));
  return !labels.length || (at[0] >= 0 && at.slice(1).every(i => i < 0 || i > at[0]));
}

async function speak(request, env, body, kind) {
  const labels = kind === 'officer' ? (Array.isArray(body.options) ? body.options : []).slice(0, 3).map(o => clip(o && o.label, 40)).filter(Boolean) : [];
  const src = kind === 'officer'
    ? `Report: ${clip(body.see, 400)} Your recommendation: ${labels[0] || 'none'}. Other choices: ${labels.slice(1).join('; ') || 'none'}.`
    : `${body.scout ? 'You are a scout ant that ignores scent trails. ' : ''}Thought: ${clip(body.line, 240)}`;
  const system = kind === 'officer'
    ? 'You are a field officer in an ant colony game for young players, reporting to the commander by voice. Say the report and your suggestion in at most 45 words, warm and clear. Use only the facts and numbers given; add no new numbers or facts. First tell the report, then give your recommendation, then name the other choices.'
    : 'You are one ant in a colony game for young players. Rewrite the thought as the ant\'s own stream of consciousness in at most 24 words, first person, lively, kind. Keep its meaning; add no new numbers or facts.';
  let out = '';
  try { out = await chat(env, system, src, kind === 'officer' ? 110 : 60); }
  catch (e) { console.error(kind + ' failed', e && e.message); return json(request, env, { text: null }, 502); }
  return json(request, env, { text: out && honest(out, src) && advises(out, labels) ? out : null });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    if (request.method === 'OPTIONS') return origin && allowed(env).includes(origin) ? new Response(null, { status: 204, headers: cors(request, env) }) : new Response(null, { status: 403 });
    if (url.pathname === '/api/health' && request.method === 'GET') return json(request, env, { ok: true, service: 'ant-command-api', stt: STT_MODEL, text: env.TEXT_MODEL || TEXT_MODEL });
    if (request.method !== 'POST' || !['/api/transcribe', '/api/command', '/api/officer', '/api/thought'].includes(url.pathname)) return json(request, env, { error: 'Not found.' }, 404);
    if (!origin || !allowed(env).includes(origin)) return json(request, env, { error: 'Not from this site.' }, 403);
    const who = request.headers.get('CF-Connecting-IP') || 'unknown';
    const audio = url.pathname === '/api/transcribe';
    if (await limited(env, audio ? 'VOICE_LIMITER' : 'TEXT_LIMITER', who, audio ? 20 : 40)) return json(request, env, { error: 'Too many requests. Try again in a minute.' }, 429);
    if (audio) return transcribe(request, env);
    const { body, error } = await readJson(request);
    if (error) return json(request, env, { error: error === 413 ? 'Too long.' : 'Not JSON.' }, error);
    if (url.pathname === '/api/command') return command(request, env, body || {});
    return speak(request, env, body || {}, url.pathname === '/api/officer' ? 'officer' : 'thought');
  },
};
