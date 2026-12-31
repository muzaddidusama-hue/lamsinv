import React, { useRef, useState } from 'react';
import { getProductDetailReport } from '../utils/productDetailReport';
import { supabase } from '../supabaseClient';

const money = value => Number(value || 0).toLocaleString('en-BD', { maximumFractionDigits: 2 });
const houseCode = value => value === 'ho' ? 'HO' : value === 'showroom' ? 'NP' : 'Total';
const monthLabel = value => new Date(value + 'T12:00:00+06:00').toLocaleDateString('en-GB', {
  month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka'
});

function makePages(products, range) {
  const pages = [];
  for (let i = 0; i < products.length; i += 32) {
    pages.push({ summary: true, rows: products.slice(i, i + 32), range });
  }
  for (const product of products) {
    const rows = [
      ...product.inwards.map(s => ({ section: 'Product In', text: `${s.date}  |  ${s.source.replace(/\bHead Office\b/gi, 'HO').replace(/\b(?:Showroom|Nawabpur)\b/gi, 'NP')}  |  ${houseCode(s.house)}  |  Qty: ${s.qty}` })),
      ...product.sales.map(s => ({ section: 'Product Out · Sales', text: `${s.date}  |  Bill #${s.bill}  |  ${s.customer}  |  ${houseCode(s.house)}  |  Qty: ${s.qty}  |  ৳ ${money(s.amount)}` }))
    ];
    for (let i = 0; i < rows.length; i += 22) {
      pages.push({ product, rows: rows.slice(i, i + 22), continued: i > 0, range });
    }
  }
  return pages;
}

function SingleLine({ children, rowHeight = 30 }) {
  const text = String(children).replace(/[\r\n]+/g, ' ');
  const context = document.createElement('canvas').getContext('2d');
  if (context) context.font = "13px 'Inter', 'Hind Siliguri', Arial, sans-serif";
  const width = context?.measureText(text).width || 1;
  const size = Math.min(13, 704 * 13 / width);
  return <div style={{ whiteSpace: 'nowrap', fontSize: size, lineHeight: rowHeight + 'px', padding: '0 8px' }}>{text}</div>;
}

export default function ProductDetailPdf({ start, end }) {
  const [house, setHouse] = useState('total');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [pages, setPages] = useState([]);
  const container = useRef(null);

  async function download() {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const products = await getProductDetailReport(supabase, { start, end, house });
      if (!products.length) { setNotice('এই সীমায় কোনো বিক্রি পাওয়া যায়নি।'); return; }
      const next = makePages(products, { start, end, house });
      setPages(next);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await document.fonts.ready;
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      const sheets = [...container.current.querySelectorAll('[data-pdf-page]')];
      for (let i = 0; i < sheets.length; i++) {
        const canvas = await html2canvas(sheets[i], { scale: 1.5, backgroundColor: '#ffffff', logging: false });
        if (i) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
        canvas.width = 0;
        canvas.height = 0;
      }
      pdf.save(`LAMS-Product-Report-${house}-${start}-${end}.pdf`);
      setNotice(`${products.length}টি প্রোডাক্টের রিপোর্ট ডাউনলোড হয়েছে।`);
    } catch (error) { setNotice(error.message || 'PDF তৈরি করা যায়নি।'); }
    finally { setBusy(false); setPages([]); }
  }

  return <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="text-lg font-black text-slate-800">প্রোডাক্ট বিস্তারিত PDF</h2>
    <p className="text-sm text-slate-500">নির্বাচিত তারিখসীমার বিক্রি ও ইনওয়ার্ড ইতিহাস ডাউনলোড করুন।</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="space-y-1 text-sm font-bold text-slate-700"><span className="block">হাউস</span>
        <select value={house} disabled={busy} onChange={e => setHouse(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-4 py-3">
          <option value="total">টোটাল</option><option value="ho">হেড অফিস</option><option value="showroom">শোরুম</option>
        </select>
      </label>
      <button type="button" onClick={download} disabled={busy} className="rounded-xl bg-[#ea3838] px-5 py-3 font-bold text-white disabled:opacity-50">
        {busy ? 'PDF তৈরি হচ্ছে...' : 'PDF জেনারেট ও ডাউনলোড'}
      </button>
    </div>
    {notice && <p role="status" className="text-sm text-slate-600">{notice}</p>}
    <div ref={container} aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 0, pointerEvents: 'none' }}>
      {pages.map(({ product, rows, continued, range, summary }, index) => <div key={index} data-pdf-page style={{
        width: 794, height: 1123, boxSizing: 'border-box', padding: 38, background: '#fff', color: '#172033',
        fontFamily: "'Inter', 'Hind Siliguri', Arial, sans-serif", position: 'relative'
      }}>
        <div style={{ borderBottom: '3px solid #ea3838', paddingBottom: 12, marginBottom: 18 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>LAMS POWER</div>
          <div style={{ fontSize: 12 }}>{monthLabel(range.start)}{range.start.slice(0, 7) !== range.end.slice(0, 7) ? ' — ' + monthLabel(range.end) : ''} · {houseCode(range.house)}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>{range.start} — {range.end}</div>
        </div>
        {summary ? <>
          <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Product sales overview</div>
          {rows.map((p, i) => <div key={p.name} style={{ background: i % 2 ? '#f5f7fa' : '#fff', borderBottom: '1px solid #dbe1e9', height: 28 }}>
            <SingleLine rowHeight={27}>{`${p.name}  |  Qty: ${p.qty}  |  Bills: ${p.sales.length}  |  Total sales: ৳ ${money(p.amount)}`}</SingleLine>
          </div>)}
        </> : <>
        <div style={{ fontSize: 22, fontWeight: 800, overflowWrap: 'anywhere' }}>{product.name} {continued ? '(continued)' : ''}</div>
        <div style={{ margin: '10px 0 18px', fontSize: 14, fontWeight: 700 }}>
          Total sales: ৳ {money(product.amount)} · Quantity: {product.qty} · Bills: {product.sales.length}
        </div>
        {rows.map((row, ri) => <React.Fragment key={ri}>
          {(ri === 0 || rows[ri - 1].section !== row.section) &&
            <div style={{ marginTop: 10, padding: '7px 8px', background: '#172033', color: '#fff', fontSize: 14, fontWeight: 700 }}>{row.section}</div>}
          <div style={{ background: ri % 2 ? '#f5f7fa' : '#fff', borderBottom: '1px solid #dbe1e9', height: 31 }}>
            <SingleLine>{row.text}</SingleLine>
          </div>
        </React.Fragment>)}
        </>}
        <div style={{ position: 'absolute', bottom: 28, left: 38, right: 38, borderTop: '1px solid #ddd', paddingTop: 8, fontSize: 11, color: '#64748b' }}>
          Product sales & inward report · Page {index + 1} / {pages.length}
        </div>
      </div>)}
    </div>
  </div>;
}
