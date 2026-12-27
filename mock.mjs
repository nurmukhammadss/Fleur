// Stand-in for Supabase, used by tests only. It does not run your SQL.
export const calls = []; const token = '11111111-2222-3333-4444-555555555555';
export const state = { fail: null };
globalThis.fetch = async (url, o) => {
  calls.push({ url, body: o.body && JSON.parse(o.body) });
  const json = (d, status = 200) => new Response(JSON.stringify(d), { status });
  if (url.includes('products?')) return json([{ id: 1, slug: 'maison-rouge', price_uzs: 700000, stock: 3 }]);
  if (url.includes('place_order')) return state.fail ? json({ message: state.fail }, 400) : json(token);
  return json([{ status: 'pending', changed_at: '2026-12-27T10:00:00Z' }]);
};
