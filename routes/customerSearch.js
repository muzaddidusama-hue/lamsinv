import express from 'express';
import { authenticateEmployee } from './auth.js';

const router = express.Router();
const searchableFields = new Set(['name', 'phone', 'address']);

router.get('/search', authenticateEmployee, async (req, res) => {
  const field = String(req.query.field || '').trim();
  const term = String(req.query.q || '').trim();

  if (!searchableFields.has(field)) {
    return res.status(400).json({ error: 'Search field must be name, phone, or address.' });
  }
  if (term.length < 2) return res.json({ customers: [] });
  if (term.length > 100) return res.status(400).json({ error: 'Search term is too long.' });

  const { data, error } = await req.supabaseAdmin
    .from('customers')
    .select('id, name, phone, address')
    .ilike(field, `%${term}%`)
    .order('name', { ascending: true })
    .limit(10);

  if (error) {
    console.error('[Customer search failed]:', error.message);
    return res.status(500).json({ error: 'Customer search failed.' });
  }

  res.set('Cache-Control', 'private, no-store');
  return res.json({ customers: data || [] });
});

export default router;
