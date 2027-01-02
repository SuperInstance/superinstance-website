// node --test test/   (no install needed: Node 20+ has fetch, Request, Response and crypto)
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { advises, honest, numbers } from '../src/index.js';

const SITE = 'https://superinstance.dev';
function env(ai, extra = {}) {
  return { ALLOWED_ORIGINS: 'https://superinstance.dev,https://www.superinstance.dev', AI: ai, ...extra };
}
function fakeAI(reply) {
  const calls = [];
  return { calls, run: async (model, input) => { calls.push({ model, input }); if (reply instanceof Error) throw reply; return typeof reply === 'function' ? reply(model, input) : reply; } };
}
const post = (path, body, headers = {}) => new Request('https://w.example' + path, { method: 'POST', body, headers: { Origin: SITE, 'CF-Connecting-IP': '203.0.113.' + Math.floor(Math.random() * 250), ...headers } });
const jpost = (path, obj, h) => post(path, JSON.stringify(obj), { 'Content-Type': 'application/json', ...h });

test('health answers GET', async () => {
  const r = await worker.fetch(new Request('https://w.example/api/health'), env(fakeAI({})));
  assert.equal(r.status, 200); assert.equal((await r.json()).ok, true);
});
test('a POST that names no origin is refused before a model runs', async () => {
  let ran = 0; const ai = { run: async () => { ran++; return { text: 'x', response: 'hold' }; } };
  for (const path of ['/api/transcribe', '/api/command', '/api/officer', '/api/thought']) {
    const r = await worker.fetch(new Request('https://w.example' + path, { method: 'POST', body: '{"text":"hold"}', headers: { 'Content-Type': 'application/json' } }), env(ai));
    assert.equal(r.status, 403, path);
  }
  assert.equal(ran, 0);
});

test('preflight: our origin gets CORS, others 403', async () => {
  const ok = await worker.fetch(new Request('https://w.example/api/transcribe', { method: 'OPTIONS', headers: { Origin: SITE } }), env(fakeAI({})));
  assert.equal(ok.status, 204); assert.equal(ok.headers.get('Access-Control-Allow-Origin'), SITE);
  const bad = await worker.fetch(new Request('https://w.example/api/transcribe', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env(fakeAI({})));
  assert.equal(bad.status, 403);
});
test('a POST from another site is refused before the model runs', async () => {
  const ai = fakeAI({ text: 'hi' });
  const r = await worker.fetch(post('/api/transcribe', new Uint8Array([1, 2, 3]), { Origin: 'https://evil.example', 'Content-Type': 'audio/webm' }), env(ai));
  assert.equal(r.status, 403); assert.equal(ai.calls.length, 0);
});
test('transcribe sends base64 audio to Whisper and returns text', async () => {
  const ai = fakeAI({ text: ' Send the scouts. ' });
  const r = await worker.fetch(post('/api/transcribe', new Uint8Array([104, 105]), { 'Content-Type': 'audio/webm;codecs=opus' }), env(ai));
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { text: 'Send the scouts.' });
  assert.equal(ai.calls[0].model, '@cf/openai/whisper-large-v3-turbo'); assert.equal(ai.calls[0].input.audio, btoa('hi'));
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE);
});
test('transcribe: wrong type 415, too big 413, empty 400, filler becomes empty, upstream error 502', async () => {
  assert.equal((await worker.fetch(post('/api/transcribe', 'x', { 'Content-Type': 'text/plain' }), env(fakeAI({})))).status, 415);
  assert.equal((await worker.fetch(post('/api/transcribe', new Uint8Array(1024 * 1024 + 1), { 'Content-Type': 'audio/mp4' }), env(fakeAI({})))).status, 413);
  assert.equal((await worker.fetch(post('/api/transcribe', new Uint8Array(0), { 'Content-Type': 'audio/mp4' }), env(fakeAI({})))).status, 400);
  const f = await worker.fetch(post('/api/transcribe', new Uint8Array(4), { 'Content-Type': 'audio/mp4' }), env(fakeAI({ text: 'Thank you.' })));
  assert.deepEqual(await f.json(), { text: '' });
  assert.equal((await worker.fetch(post('/api/transcribe', new Uint8Array(4), { 'Content-Type': 'audio/mp4' }), env(fakeAI(new Error('boom'))))).status, 502);
});
test('rate limit: the binding says no, the route says 429 and the model is not called', async () => {
  const ai = fakeAI({ text: 'x' });
  const r = await worker.fetch(post('/api/transcribe', new Uint8Array(4), { 'Content-Type': 'audio/mp4' }), env(ai, { VOICE_LIMITER: { limit: async () => ({ success: false }) } }));
  assert.equal(r.status, 429); assert.equal(ai.calls.length, 0);
});
test('in-memory limiter stops the 21st clip a minute from one address', async () => {
  const e = env(fakeAI({ text: 'ok' })); let last;
  for (let i = 0; i < 21; i++) last = await worker.fetch(post('/api/transcribe', new Uint8Array(4), { 'Content-Type': 'audio/mp4', 'CF-Connecting-IP': '198.51.100.7' }), e);
  assert.equal(last.status, 429);
});
test('command keeps only a known order', async () => {
  const ok = await worker.fetch(jpost('/api/command', { text: 'let the explorers go', options: [{ id: 'scouts' }, { id: 'rain' }] }), env(fakeAI({ response: 'scouts' })));
  assert.deepEqual(await ok.json(), { id: 'scouts' });
  const bad = await worker.fetch(jpost('/api/command', { text: 'launch the rockets', options: [] }), env(fakeAI({ response: 'rockets' })));
  assert.deepEqual(await bad.json(), { id: null });
  const none = await worker.fetch(jpost('/api/command', { text: 'hmm', options: [] }), env(fakeAI({ response: 'none' })));
  assert.deepEqual(await none.json(), { id: null });
});
test('the answer is read from either shape Workers AI returns', async () => {
  const chatShape = c => ({ object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: c } }] });
  const r = await worker.fetch(jpost('/api/command', { text: 'send the scouts', options: [] }), env(fakeAI(chatShape('scouts'))));
  assert.deepEqual(await r.json(), { id: 'scouts' });
  const t = await worker.fetch(jpost('/api/thought', { line: 'The berry pulls hardest.' }), env(fakeAI(chatShape('Ooh, that berry!'))));
  assert.deepEqual(await t.json(), { text: 'Ooh, that berry!' });
  const e = await worker.fetch(jpost('/api/command', { text: 'hm', options: [] }), env(fakeAI(chatShape(null))));
  assert.deepEqual(await e.json(), { id: null });
});
test('officer words are kept only when they add no number', async () => {
  const body = { see: 'The colony has settled: every ant walked the same trip, 7% longer than the shortest.', options: [{ label: 'Send scouts' }, { label: 'Send rain' }, { label: 'Hold steady' }] };
  const good = await worker.fetch(jpost('/api/officer', body), env(fakeAI({ response: 'Commander, every ant walks the same trip, 7% too long. I suggest we send scouts, or send rain, or hold steady.' })));
  assert.match((await good.json()).text, /send scouts/);
  const bad = await worker.fetch(jpost('/api/officer', body), env(fakeAI({ response: 'Commander, 12 ants are lost and we are 30% behind.' })));
  assert.equal((await bad.json()).text, null);
});
test('officer words are kept only when the order named first is the one recommended', async () => {
  const body = { see: 'The colony has settled.', options: [{ label: 'Send scouts' }, { label: 'Hold steady' }] };
  const say = async t => (await (await worker.fetch(jpost('/api/officer', body), env(fakeAI({ response: t })))).json()).text;
  assert.ok(await say('Commander, I suggest we send scouts. We could also hold steady.'));
  assert.equal(await say('Commander, I suggest we hold steady. We could also send scouts.'), null);
  assert.ok(await say('I recommend sending scouts. Holding steady is another choice.'));
  assert.equal(await say('I recommend holding steady. Sending scouts is another choice.'), null);
  assert.equal(await say('Commander, all is well.'), null);
});
test('thought words are checked the same way', async () => {
  const r = await worker.fetch(jpost('/api/thought', { line: 'From the nest, the berry (crumb 3) pulls hardest: 46% of my pull.' }), env(fakeAI({ response: 'Ooh, berry number 3! 46% of me says go.' })));
  assert.ok((await r.json()).text);
  const r2 = await worker.fetch(jpost('/api/thought', { line: 'From the nest, the berry pulls hardest.' }), env(fakeAI({ response: 'I walked 900 steps today.' })));
  assert.equal((await r2.json()).text, null);
});
test('JSON over 4 KB is refused; bad JSON 400; unknown route 404', async () => {
  assert.equal((await worker.fetch(jpost('/api/officer', { see: 'x'.repeat(5000) }), env(fakeAI({})))).status, 413);
  assert.equal((await worker.fetch(post('/api/officer', '{oops', { 'Content-Type': 'application/json' }), env(fakeAI({})))).status, 400);
  assert.equal((await worker.fetch(new Request('https://w.example/admin', { method: 'POST' }), env(fakeAI({})))).status, 404);
});
test('numbers() and honest()', () => {
  assert.deepEqual([...numbers('a 12 b 0.50 c 7%')], ['12', '0.5', '7']);
  assert.equal(honest('we are at 7', 'gap 7%'), true);
  assert.equal(honest('we are at 8', 'gap 7%'), false);
});
test('advises() sees through -ing', () => {
  assert.equal(advises('Try stopping the rain.', ['Stop the rain', 'Hold steady']), true);
  assert.equal(advises('Try stopping marking.', ['Stop marking']), true);
  assert.equal(advises('Try going for the closest.', ['Go for the closest']), true);
});
