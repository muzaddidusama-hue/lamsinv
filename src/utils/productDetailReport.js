const houseName = value => {
  const s = String(value || '').toLowerCase();
  if (s.includes('showroom') || s.includes('nawabpur')) return 'showroom';
  if (s.includes('head office') || s === 'ho') return 'ho';
  return '';
};
const keyName = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const productName = p => [p?.name, p?.model].filter(Boolean).join(' - ');
const number = value => Number(value) || 0;
const dateLabel = value => {
  if (!value) return '—';
  const d = new Date(value.length === 10 ? value + 'T00:00:00+06:00' : value);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka' }) : '—';
};

async function fetchPages(makeQuery) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await makeQuery().range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

export async function getProductDetailReport(db, { start, end, house }) {
  if (!start || !end || start > end) throw new Error('সঠিক তারিখের সীমা দিন।');
  const [bills, entries] = await Promise.all([
    fetchPages(() => db.from('chalans')
      .select('id,bill_no,chalan_no,created_at,house,customer_name,is_in_house,customers(name),chalan_items(id,product_id,quantity,total_price,is_replace,products(id,name,model))')
      .eq('status', 'paid').gte('created_at', start + 'T00:00:00+06:00')
      .lt('created_at', new Date(new Date(end + 'T00:00:00Z').getTime() + 86400000).toISOString().replace('T00:00:00.000Z', 'T00:00:00+06:00'))
      .order('created_at').order('id')),
    fetchPages(() => db.from('ledger').select('*').gte('date', start).lte('date', end).order('date').order('id'))
  ]);
  const products = new Map();
  for (const bill of bills) {
    if (bill.is_in_house === true || String(bill.is_in_house).toLowerCase() === 'true') continue;
    const location = houseName(bill.house);
    if (house !== 'total' && location !== house) continue;
    for (const item of bill.chalan_items || []) {
      if (item.is_replace === true || String(item.is_replace).toLowerCase() === 'true' || number(item.quantity) <= 0 || number(item.total_price) <= 0) continue;
      const name = productName(item.products);
      if (!name) continue;
      const key = keyName(name);
      if (!products.has(key)) products.set(key, { name, qty: 0, amount: 0, sales: [], inwards: [] });
      const product = products.get(key);
      product.qty += number(item.quantity);
      product.amount += number(item.total_price);
      product.sales.push({ date: dateLabel(bill.created_at), bill: bill.bill_no || bill.chalan_no || '—',
        customer: bill.customer_name || bill.customers?.name || 'Walk-in', house: location,
        qty: number(item.quantity), amount: number(item.total_price) });
    }
  }
  for (const entry of entries) {
    if (!entry.date || entry.date < start || entry.date > end) continue;
    if (entry.type && String(entry.type).toLowerCase() !== 'in') continue;
    const product = products.get(keyName(entry.product));
    const location = houseName(entry.house) || houseName(entry.source) || 'ho';
    if (!product || (house !== 'total' && location !== house)) continue;
    product.inwards.push({ date: dateLabel(entry.date), source: entry.source || '—', house: location || 'অজানা', qty: number(entry.quantity) });
  }
  return [...products.values()].sort((a, b) => a.name.localeCompare(b.name));
}
