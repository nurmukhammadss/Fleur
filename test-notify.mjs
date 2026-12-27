import assert from 'node:assert/strict'; import fs from 'node:fs';
Object.assign(process.env, { SUPABASE_URL: 'http://mock', SUPABASE_ANON_KEY: 'sb_publishable_x', SUPABASE_SERVICE_KEY: 'sb_secret_x', TELEGRAM_BOT_TOKEN: '1:TOKEN', TELEGRAM_CHAT_ID: '5', CRON_SECRET: 's' });
let telegram, finished, texts = [];
const job = { id: 1, attempt: 1, order: { id: 7, total_uzs: 1300000, customer_name: 'Test', phone: '+998901234567', recipient_name: 'R', address: 'Street 1', delivery_date: '2030-01-01' }, items: [{ name: 'Maison Rouge', qty: 2, unit_price_uzs: 650000 }] };
globalThis.fetch = async (url, o) => {
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s });
  if (url.includes('telegram')) { texts.push(JSON.parse(o.body).text); return telegram() }
  if (url.includes('claim_')) return json([job]);
  if (url.includes('finish_')) { finished = JSON.parse(o.body); return new Response(null, { status: 204 }) }
  if (url.includes('products?')) return json([{ id: 1, slug: 'maison-rouge' }]);
  return json('token');
};
const { default: order } = await import('./api/order.js'); const { default: notify } = await import('./api/notify.js');
const { flush } = await import('./api/_notify.js');
const run = async (h, req) => { const r = { setHeader() {}, status(c) { this.code = c; return this }, json(d) { this.data = d } }; await h(req, r); return r };
const req = { method: 'POST', body: { customer: { ...job.order }, items: [{ slug: 'maison-rouge', qty: 2 }] } };
telegram = () => new Response('{"ok":true}');
assert.equal((await run(order, req)).code, 201); assert.equal(finished.p_ok, true);
assert.match(texts[0], /FL-000007/); assert.match(texts[0], /2 × Maison Rouge/);
telegram = () => new Response('{"ok":false,"description":"Too Many Requests","parameters":{"retry_after":30}}', { status: 429 });
assert.equal((await run(order, req)).code, 201); assert.equal(finished.p_ok, false); assert.equal(finished.p_retry_after, 30);
telegram = () => { throw new TypeError('fetch failed bot1:TOKEN') };
const r = await run(order, req); assert.equal(r.code, 201); assert.doesNotMatch(JSON.stringify([r.data, finished]), /TOKEN/);
assert.equal((await run(notify, { headers: {} })).code, 401);
assert.equal((await run(notify, { headers: { authorization: 'Bearer s' } })).code, 200);
delete process.env.TELEGRAM_BOT_TOKEN; assert.equal((await flush(1)).configured, false);
assert.doesNotMatch(fs.readFileSync('public/index.html', 'utf8'), /TELEGRAM|SUPABASE_SERVICE|api\.telegram/);
console.log('notification tests passed');
