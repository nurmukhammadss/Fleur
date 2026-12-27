import { db, route } from './_db.js';
export default route('GET', async (req, res) => res.status(200).json(await db('products?select=slug,price_uzs,stock&active=is.true')));
