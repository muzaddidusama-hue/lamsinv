const houseName = value => {
  const s = String(value || '').toLowerCase();
  if (s.includes('showroom') || s.includes('nawabpur')) return 'showroom';
  if (s.includes('head office') || s === 'ho') return 'ho';
  return '';
};
const keyName = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const productName = p => [p?.name, p?.model].filter(Boolean).join(' - ');
const number = value => Number(value) || 0;
const businessDay = value => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const part = type => parts.find(p => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};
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
  const [bills, entries, transfers, removals] = await Promise.all([
    fetchPages(() => db.from('chalans')
      .select('id,bill_no,chalan_no,created_at,house,customer_name,is_in_house,customers(name),chalan_items(id,product_id,quantity,total_price,is_replace,products(id,name,model))')
      .eq('status', 'paid').gte('created_at', start + 'T00:00:00+06:00')
      .lt('created_at', new Date(new Date(end + 'T00:00:00Z').getTime() + 86400000).toISOString().replace('T00:00:00.000Z', 'T00:00:00+06:00'))
      .order('created_at').order('id')),
    fetchPages(() => db.from('ledger').select('*').lte('date', end).order('date').order('id')),
    fetchPages(() => db.from('chalans')
      .select('id,chalan_no,created_at,house,transfer_to,is_in_house,chalan_items(quantity,products(name,model))')
      .eq('status', 'completed').lte('created_at', end + 'T23:59:59.999+06:00').order('created_at').order('id')),
    fetchPages(() => db.from('stock_out').select('*').lte('date', end).order('date').order('id'))
  ]);
  const products = new Map();
  const movements = new Map();
  const move = (name, date, location, input, output, transfer = 0) => {
    if (!name || !date || (house !== 'total' && location !== house)) return;
    const key = keyName(name);
    if (!movements.has(key)) movements.set(key, { opening: 0, inQty: 0, outQty: 0, transferQty: 0 });
    const m = movements.get(key);
    if (date < start) m.opening += input - output;
    else if (date <= end) { m.inQty += input; m.outQty += output; m.transferQty += transfer; }
  };
  const day = businessDay;
  for (const bill of bills) {
    const billDay = day(bill.created_at);
    if (!billDay || billDay < start || billDay > end) continue;
    if (bill.is_in_house === true || String(bill.is_in_house).toLowerCase() === 'true') continue;
    const location = houseName(bill.house);
    if (house !== 'total' && location !== house) continue;
    for (const item of bill.chalan_items || []) {
      if (item.is_replace === true || String(item.is_replace).toLowerCase() === 'true' || number(item.quantity) <= 0 || number(item.total_price) <= 0) continue;
      const name = productName(item.products);
      if (!name) continue;
      move(name, day(bill.created_at), location, 0, number(item.quantity));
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
    if ((!entry.type || String(entry.type).toLowerCase() === 'in') && entry.date) {
      move(entry.product, entry.date, houseName(entry.house) || houseName(entry.source) || 'ho', number(entry.quantity), 0);
    }
    if (!entry.date || entry.date < start || entry.date > end) continue;
    if (entry.type && String(entry.type).toLowerCase() !== 'in') continue;
    const product = products.get(keyName(entry.product));
    const location = houseName(entry.house) || houseName(entry.source) || 'ho';
    if (!product || (house !== 'total' && location !== house)) continue;
    product.inwards.push({ date: dateLabel(entry.date), source: entry.source || '—', house: location || 'অজানা', qty: number(entry.quantity) });
  }
  // Earlier paid sales are needed for the opening balance.
  const pastBills = await fetchPages(() => db.from('chalans')
    .select('id,created_at,house,is_in_house,chalan_items(quantity,is_replace,products(name,model))')
    .eq('status', 'paid').lt('created_at', start + 'T00:00:00+06:00').order('created_at').order('id'));
  for (const bill of pastBills) {
    if (bill.is_in_house === true || String(bill.is_in_house).toLowerCase() === 'true') continue;
    for (const item of bill.chalan_items || []) {
      if (!item.is_replace) move(productName(item.products), day(bill.created_at), houseName(bill.house), 0, number(item.quantity));
    }
  }
  for (const transfer of transfers) {
    if (transfer.is_in_house !== true && String(transfer.is_in_house).toLowerCase() !== 'true') continue;
    const date = day(transfer.created_at);
    const from = houseName(transfer.house), to = houseName(transfer.transfer_to);
    for (const item of transfer.chalan_items || []) {
      const name = productName(item.products), qty = number(item.quantity);
      if (house === 'total') {
        if (date >= start && date <= end) move(name, date, 'total', 0, 0, qty);
      } else {
        if (from === house) move(name, date, from, 0, qty, qty);
        if (to === house) move(name, date, to, qty, 0, qty);
      }
      if (date >= start && date <= end && (house === 'total' || from === house || to === house)) {
        const product = products.get(keyName(name));
        if (product) (product.transfers ||= []).push({ date: dateLabel(transfer.created_at), ref: transfer.chalan_no || '—', from, to, qty });
      }
    }
  }
  for (const entry of removals) {
    move([entry.type, entry.model].filter(Boolean).join(' - '), entry.date, houseName(entry.house) || houseName(entry.reason) || 'ho', 0, number(entry.amount));
  }
  for (const [key, product] of products) {
    const m = movements.get(key) || { opening: 0, inQty: 0, outQty: 0, transferQty: 0 };
    product.stock = { ...m, closing: m.opening + m.inQty - m.outQty };
    product.transfers ||= [];
  }
  return [...products.values()].sort((a, b) => a.name.localeCompare(b.name));
}
