import { db, route } from './_db.js';
export default route('GET', async (req, res) => {
  const token = String(req.query.token || '');
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)) return res.status(400).json({ error: 'bad_input' });
  const events = await db('rpc/track_order', { token });
  events.length ? res.status(200).json(events) : res.status(404).json({ error: 'not_found' });
});
