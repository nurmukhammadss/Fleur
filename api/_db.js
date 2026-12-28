export async function db(path, body) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  const off = () => Object.assign(new Error('not_configured'), { status: 503 });
  if (!url || !key) throw off();
  let role; try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role } catch {}
  if (role === 'service_role' || key.startsWith('sb_secret_')) throw off();
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const r = await fetch(`${url.replace(/\/$/, '')}/rest/v1/${path}`,
    { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const data = await r.json().catch(() => null);
  if (r.ok) return data;
  const known = ['bad_cart', 'past_date', 'unknown_product', 'not_enough_stock', 'too_many_orders'].includes(data?.message);
  const input = ['23514', '23502', '22007', '22008', '22P02'].includes(data?.code);
  if (!known && !input) console.error('supabase', r.status, data?.code, data?.message);
  throw Object.assign(new Error(known ? data.message : input ? 'bad_input' : 'server_error'), { status: known || input ? 400 : 502 });
}
export const route = (method, fn) => async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== method) return res.status(405).json({ error: 'method' });
  try { await fn(req, res) } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'server_error' }) }
};
