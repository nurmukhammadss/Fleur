import { db, route } from './_db.js';
import { flush, direct } from './_notify.js';

const FIELDS = [
  'customer_name',
  'phone',
  'recipient_name',
  'address',
  'delivery_date',
  'message'
];

const FLOWERS = 13 * 9;

export default route('POST', async (req, res) => {
  const { customer = {}, items } = req.body || {};
  const bad = () => res.status(400).json({ error: 'bad_input' });

  if (!customer || typeof customer !== 'object' || customer.website) return bad();
  if (!Array.isArray(items) || !items.length || items.length > 20) return bad();

  const c = Object.fromEntries(
    FIELDS.map(f => [f, String(customer[f] ?? '').trim()])
  );

  if (
    !/^\+998\d{9}$/.test(c.phone) ||
    !/^\d{4}-\d\d-\d\d$/.test(c.delivery_date)
  ) return bad();

  const rows = [];

  for (const item of items) {
    if (!item || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 20) {
      return bad();
    }

    if (typeof item.slug === 'string') {
      rows.push({ slug: item.slug, qty: item.qty });
      continue;
    }

    const a = item.atelier;

    if (
      !a ||
      !Array.isArray(a.stems) ||
      a.stems.length < 1 ||
      a.stems.length > 25 ||
      !a.stems.every(x => Number.isInteger(x) && x >= 0 && x < FLOWERS) ||
      !Number.isInteger(a.wrap) || a.wrap < 0 || a.wrap > 4 ||
      !Number.isInteger(a.ribbon) || a.ribbon < 0 || a.ribbon > 3 ||
      item.qty !== 1
    ) return bad();

    rows.push({
      atelier: {
        stems: a.stems,
        wrap: a.wrap,
        ribbon: a.ribbon
      },
      qty: 1
    });
  }

  const lines = rows.map(x => `${x.qty} × ${x.slug || 'atelier bouquet'}`);
  const regular = rows.filter(x => x.slug);
  if (regular.length) {
    const list = await db('products?select=id,slug&active=is.true');
    for (const item of regular) {
      const product = list.find(p => p.slug === item.slug);
      if (!product) return res.status(400).json({ error: 'unknown_product' });
      item.id = product.id;
      delete item.slug;
    }
  }

  const token = await db('rpc/place_order', { c, items: rows });

  let queued = false;
  try {
    const out = await flush(3);
    queued = out.configured;
    if (out.failed) console.error('notify', out.errors.join('; '));
  } catch (e) {
    console.error('notify', e.message);
  }
  if (!queued) await direct(c, lines);

  res.status(201).json({ token });
});