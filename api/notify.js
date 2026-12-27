import { flush } from './_notify.js';
export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
  try { res.status(200).json(await flush(10)) } catch (e) { console.error('notify', e.message); res.status(502).json({ error: 'notify_failed' }) }
}
