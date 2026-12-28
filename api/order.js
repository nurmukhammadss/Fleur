import { db, route } from './_db.js';
import { flush } from './_notify.js';
const FIELDS = ['customer_name', 'phone', 'recipient_name', 'address', 'delivery_date', 'message'];
export default route('POST', async (req, res) => {
  const { customer = {}, items } = req.body || {};
  const bad = () => res.status(400).json({ error: 'bad_input' });
  if (customer.website) return bad(); // hidden field only bots fill
  if (!Array.isArray(items) || !items.length || items.length > 20) return bad();
  if (!items.every(i => typeof i?.slug === 'string' && Number.isInteger(i.qty) && i.qty >= 1 && i.qty <= 20)) return bad();
  const c = Object.fromEntries(FIELDS.map(f => [f, String(customer[f] ?? '').trim()]));
  if (!/^\+998\d{9}$/.test(c.phone) || !/^\d{4}-\d\d-\d\d$/.test(c.delivery_date)) return bad();
  const list = await db('products?select=id,slug&active=is.true');
  const rows = items.map(i => ({ id: list.find(p => p.slug === i.slug)?.id, qty: i.qty }));
  if (rows.some(r => !r.id)) return res.status(400).json({ error: 'unknown_product' });
  // Only ids and quantities go to the database: it sets the prices and checks stock.
  const token = await db('rpc/place_order', { c, items: rows });
  // The order is committed. A notification problem must never turn it into an error.
  try { await flush(3) } catch (e) { console.error('notify', e.message) }
  res.status(201).json({ token });
});
