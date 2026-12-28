const env = () => process.env;
export const configured = () => ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'].every(k => env()[k]);
async function rpc(name, body) {
  const key = env().SUPABASE_SERVICE_KEY;
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const r = await fetch(`${env().SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${name}`,
    { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`${name} failed: ${r.status}`);
  return r.status === 204 ? null : r.json();
}
export const message = ({ order: o, items }) => [
  `New FLEUR order FL-${String(o.id).padStart(6, '0')}`,
  `Total: ${Number(o.total_uzs).toLocaleString('ru-RU')} UZS (not paid online)`, '',
  `Customer: ${o.customer_name}, ${o.phone}`, `Recipient: ${o.recipient_name}`,
  `Address: ${o.address}`, `Delivery date: ${o.delivery_date}`, o.message ? `Card message: ${o.message}` : null, '',
  ...items.map(i => `${i.qty} × ${i.name}: ${Number(i.qty * i.unit_price_uzs).toLocaleString('ru-RU')} UZS`)
].filter(l => l !== null).join('\n');

async function send(text) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${env().TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ chat_id: env().TELEGRAM_CHAT_ID, text }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok) return { p_ok: true, p_error: null, p_retry_after: null };
    return { p_ok: false, p_error: `${r.status} ${d.description || ''}`.trim(), p_retry_after: d.parameters?.retry_after ?? null };
  } catch (e) { return { p_ok: false, p_error: e.name, p_retry_after: null } } // never log the URL: it holds the token
}
// Fallback when the database queue is unavailable: send straight from the request.
export async function direct(c, lines) {
  if (!env().TELEGRAM_BOT_TOKEN || !env().TELEGRAM_CHAT_ID) return console.error('notify', 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is missing');
  const result = await send([
    'New FLEUR order', '',
    `Customer: ${c.customer_name}, ${c.phone}`, `Recipient: ${c.recipient_name}`,
    `Address: ${c.address}`, `Delivery date: ${c.delivery_date}`, c.message ? `Card message: ${c.message}` : null, '',
    ...lines
  ].filter(l => l !== null).join('\n'));
  if (!result.p_ok) console.error('notify', result.p_error);
}
export async function flush(limit) {
  if (!configured()) return { configured: false, sent: 0, failed: 0, errors: [] };
  const out = { configured: true, sent: 0, failed: 0, errors: [] };
  for (const n of await rpc('claim_notifications', { p_limit: limit })) {
    const result = await send(message(n));
    result.p_ok ? out.sent++ : (out.failed++, out.errors.push(result.p_error));
    await rpc('finish_notification', { p_id: n.id, p_attempt: n.attempt, ...result });
  }
  return out;
}