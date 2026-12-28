import { route } from './_db.js';
// Uses the signed-in person's own token, so the database rules decide what they may do. No service key.
async function call(path, token, body) {
  const key = process.env.SUPABASE_ANON_KEY, headers = { apikey: key, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(process.env.SUPABASE_URL.replace(/\/$/, '') + path,
    { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) };
}
const STATUS = ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled'];
export default route('POST', async (req, res) => {
  const fail = (code, error) => res.status(code).json({ error });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) return fail(503, 'not_configured');
  const { action, email, password, id, status } = req.body || {};
  if (action === 'login') {
    const r = await call('/auth/v1/token?grant_type=password', null, { email, password });
    return r.ok ? res.status(200).json({ token: r.data.access_token }) : fail(401, 'bad_login');
  }
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) return fail(401, 'sign_in');
  const admin = await call('/rest/v1/rpc/is_admin', token, {});
  if (!admin.ok) return fail(401, 'sign_in');
  if (admin.data !== true) return fail(403, 'not_admin');
  if (action === 'status') {
    if (!Number.isInteger(id) || !STATUS.includes(status)) return fail(400, 'bad_input');
    const r = await call('/rest/v1/rpc/set_order_status', token, { p_id: id, p_status: status });
    if (!r.ok) return fail(400, 'bad_change');
  }
  const r = await call('/rest/v1/orders?select=*,order_items(name,qty)&order=created_at.desc&limit=100', token);
  return r.ok ? res.status(200).json(r.data) : fail(502, 'server_error');
});
