import express from 'express';
import { authenticateEmployee } from './auth.js';
import { normalizeBdPhone } from './_sms.js';

const router = express.Router();
const searchableFields = new Set(['name', 'phone', 'address']);

// Resolve customers through the authenticated server so browser RLS cannot
// silently drop a new customer while allowing the bill to be created.
router.post('/resolve', authenticateEmployee, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rawPhone = String(req.body?.phone || '').trim();
  const address = String(req.body?.address || '').trim();
  const selectedId = req.body?.customerId;
  const normalized = normalizeBdPhone(rawPhone);
  if (name.length > 200 || address.length > 500 || rawPhone.length > 40) {
    return res.status(400).json({ error: 'কাস্টমারের তথ্য অতিরিক্ত বড়।' });
  }
  if (rawPhone && !normalized) return res.status(400).json({ error: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন।' });
  if ((!name || name === 'Walk-in') && !normalized && !selectedId) return res.json({ customer: null });

  try {
    const db = req.supabaseAdmin;
    let customer = null;
    const find = async (query) => {
      const { data, error } = await query.limit(2);
      if (error) throw error;
      return data || [];
    };
    const columns = 'id, name, phone, address';
    if (selectedId) {
      const matches = await find(db.from('customers').select(columns).eq('id', selectedId));
      if (!matches.length) return res.status(404).json({ error: 'নির্বাচিত কাস্টমার পাওয়া যায়নি।' });
      customer = matches[0];
    } else if (normalized) {
      const matches = await find(db.from('customers').select(columns)
        .in('phone', [normalized.local11, normalized.intl13, `+${normalized.intl13}`, normalized.local11.slice(1)]));
      if (matches.length > 1) return res.status(409).json({ error: 'একই নম্বরে একাধিক কাস্টমার আছে। অটোফিল থেকে নির্বাচন করুন।' });
      customer = matches[0] || null;
    } else if (name && name !== 'Walk-in') {
      const matches = await find(db.from('customers').select(columns).eq('name', name));
      if (matches.length > 1) return res.status(409).json({ error: 'একই নামে একাধিক কাস্টমার আছে। নম্বর দিন।' });
      customer = matches[0] || null;
    }
    const payload = {
      ...(name && name !== 'Walk-in' ? { name } : {}),
      ...(normalized ? { phone: normalized.local11 } : {}),
      ...(address ? { address } : {})
    };
    const result = customer
      ? await db.from('customers').update(payload).eq('id', customer.id).select(columns).single()
      : await db.from('customers').insert({ name: name || 'Walk-in', phone: normalized?.local11 || null, address: address || null }).select(columns).single();
    if (result.error) throw result.error;
    return res.json({ customer: result.data });
  } catch (error) {
    console.error('[Customer resolve failed]:', error.message);
    return res.status(500).json({ error: 'কাস্টমার সেভ করা যায়নি। আবার চেষ্টা করুন।' });
  }
});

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
