// Live check against YOUR Supabase. Creates one test order and uses 1 unit of stock.
import assert from 'node:assert/strict'; import { db } from './api/_db.js';
const [p] = await db('products?select=id,stock,price_uzs&slug=eq.maison-rouge');
const c = { customer_name: 'SMOKE TEST', phone: '+998900000000', recipient_name: 'SMOKE TEST', address: 'Test order, do not deliver', delivery_date: '2030-01-01' };
await assert.rejects(db('rpc/place_order', { c, items: [{ id: p.id, qty: p.stock + 1 }] }), /not_enough_stock/);
const token = await db('rpc/place_order', { c, items: [{ id: p.id, qty: 1 }] });
const [after] = await db(`products?select=stock&id=eq.${p.id}`); assert.equal(after.stock, p.stock - 1);
assert.equal((await db('rpc/track_order', { token }))[0].status, 'pending');
assert.deepEqual(await db('orders?select=id'), [], 'anonymous users must not read orders');
console.log('LIVE OK. Tracking code:', token);
