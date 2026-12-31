import React, { useRef, useState } from 'react';
import { getProductDetailReport } from '../utils/productDetailReport';
import { supabase } from '../supabaseClient';

const money = value => Number(value || 0).toLocaleString('en-BD', { maximumFractionDigits: 2 });
const houseCode = value => value === 'ho' ? 'HO' : value === 'showroom' ? 'NP' : 'Total';
const monthLabel = value => new Date(value + 'T12:00:00+06:00').toLocaleDateString('en-GB', {
  month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka'
});

function makePages(products, range) {
  const transferRows = products.flatMap(p => {
    const directions = new Map();
    for (const t of p.transfers) {
      const key = `${t.from}:${t.to}`;
      if (!directions.has(key)) directions.set(key, { product: p.name, from: t.from, to: t.to, qty: 0 });
      directions.get(key).qty += t.qty;
    }
    return [...directions.values()];
  });
  const summaryPages = Math.ceil(products.length / 32);
  const transferPages = Math.max(1, Math.ceil(transferRows.length / 24));
  const contentsPages = Math.max(1, Math.ceil(products.length / 24));
  const pages = Array.from({ length: contentsPages }, (_, i) => ({
    contents: true, rows: [], range, sectionPage: i
  }));
  const overviewPage = contentsPages + 1;
  for (let i = 0; i < products.length; i += 32) {
    pages.push({ summary: true, rows: products.slice(i, i + 32), range });
  }
  const transferPage = pages.length + 1;
  for (let i = 0; i < transferPages; i++) {
    pages.push({ transfer: true, rows: transferRows.slice(i * 24, (i + 1) * 24), range });
  }
  const detailPage = pages.length + 1;
  const index = [];
  for (const product of products) {
    index.push({ name: product.name, page: pages.length + 1 });
    const rows = [
      ...product.inwards.map(s => ({ section: 'Product In', cells: [s.date, s.source.replace(/\bHead Office\b/gi, 'HO').replace(/\b(?:Showroom|Nawabpur)\b/gi, 'NP'), houseCode(s.house), s.qty] })),
      ...product.sales.map(s => ({ section: 'Product Out · Sales', cells: [s.date, '#' + s.bill, s.customer, houseCode(s.house), s.qty, '৳ ' + money(s.amount)] }))
    ];
    for (let i = 0; i < rows.length; i += 22) {
      pages.push({ product, rows: rows.slice(i, i + 22), continued: i > 0, range });
    }
  }
  for (let i = 0; i < contentsPages; i++) {
    pages[i].rows = index.slice(i * 24, (i + 1) * 24);
    pages[i].sections = i === 0 ? [
      { name: 'Product sales overview', page: overviewPage, count: summaryPages },
      { name: 'In-house transfers', page: transferPage, count: transferPages },
      { name: 'Product details', page: detailPage, count: pages.length - detailPage + 1 }
    ] : [];
  }
  return pages;
}

function stockSummary(product) {
  const s = product.stock;
  return `Opening Stock: ${s.opening}  |  Total In: ${s.inQty}  |  Total Out: ${s.outQty}  |  Closing Stock: ${s.closing}  |  Transfer: ${s.transferQty}`;
}

async function exportExcel(products, range) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(products.map(p => ({
    Product: p.name, Opening: p.stock.opening, 'Total In': p.stock.inQty, 'Total Out': p.stock.outQty,
    Closing: p.stock.closing, Transfers: p.stock.transferQty, 'Sales Qty': p.qty, 'Sales Amount': p.amount
  }))), 'Overview');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(products.flatMap(p => p.sales.map(s => ({
    Product: p.name, Date: s.date, Bill: s.bill, Customer: s.customer, House: houseCode(s.house), Qty: s.qty, Amount: s.amount
  })))), 'Sales');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(products.flatMap(p => p.inwards.map(s => ({
    Product: p.name, Date: s.date, Source: s.source, House: houseCode(s.house), Qty: s.qty
  })))), 'Inward');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(products.flatMap(p => p.transfers.map(s => ({
    Product: p.name, Date: s.date, Reference: s.ref, From: houseCode(s.from), To: houseCode(s.to), Qty: s.qty
  })))), 'Transfers');
  XLSX.writeFile(book, `LAMS-Product-Report-${range.house}-${range.start}-${range.end}.xlsx`);
}

function SingleLine({ children, rowHeight = 30 }) {
  const text = String(children).replace(/[\r\n]+/g, ' ');
  const context = document.createElement('canvas').getContext('2d');
  if (context) context.font = "13px 'Inter', 'Hind Siliguri', Arial, sans-serif";
  const width = context?.measureText(text).width || 1;
  const size = Math.min(13, 704 * 13 / width);
  return <div style={{ whiteSpace: 'nowrap', fontSize: size, lineHeight: rowHeight + 'px', padding: '0 8px' }}>{text}</div>;
}

function IndexRow({ name, page, count }) {
  const label = count && count > 1 ? `${page}–${page + count - 1}` : String(page);
  return <div data-pdf-link={page} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    height: 30, padding: '0 8px', borderBottom: '1px solid #e2e8f0', fontSize: 13, color: '#172033' }}>
    <span>{name}</span><span style={{ fontWeight: 700, color: '#b91c1c', textAlign: 'right' }}>{label}</span>
  </div>;
}

const overviewColumns = [
  { label: 'Product', width: '48%' }, { label: 'Qty', width: '12%', align: 'right' },
  { label: 'Bills', width: '12%', align: 'right' }, { label: 'Total Sales', width: '28%', align: 'right' }
];
const inwardColumns = [
  { label: 'Date', width: '19%' }, { label: 'Source', width: '48%' },
  { label: 'House', width: '17%' }, { label: 'Qty', width: '16%', align: 'right' }
];
const salesColumns = [
  { label: 'Date', width: '15%' }, { label: 'Bill', width: '14%' },
  { label: 'Customer', width: '30%' }, { label: 'House', width: '11%' },
  { label: 'Qty', width: '8%', align: 'right' }, { label: 'Amount', width: '22%', align: 'right' }
];

function ReportGrid({ columns, cells, header = false, alternate = false }) {
  const context = document.createElement('canvas').getContext('2d');
  const baseSize = header ? 12 : 13;
  if (context) context.font = `${header ? 700 : 400} ${baseSize}px 'Inter', 'Hind Siliguri', Arial, sans-serif`;
  return <div style={{ display: 'flex',
    alignItems: 'center', height: header ? 28 : 27, fontSize: header ? 12 : 13,
    fontWeight: header ? 700 : 400, color: header ? '#fff' : '#172033',
    background: header ? '#172033' : alternate ? '#f1f5f9' : '#fff',
    borderBottom: '1px solid #dbe1e9' }}>
    {columns.map((column, i) => {
      const value = String(header ? column.label : cells[i] ?? '').replace(/[\r\n]+/g, ' ');
      const available = 718 * parseFloat(column.width) / 100 - 15;
      const measured = context?.measureText(value).width || 1;
      const fontSize = Math.min(baseSize, baseSize * available / measured);
      return <div key={column.label} style={{
        flex: `0 0 ${column.width}`, boxSizing: 'border-box', padding: '0 7px', minWidth: 0,
        textAlign: column.align || 'left', whiteSpace: 'nowrap', fontSize,
        borderRight: i < columns.length - 1 ? '1px solid #dbe1e9' : 'none'
      }}>{value}</div>;
    })}
  </div>;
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
        const sheetRect = sheets[i].getBoundingClientRect();
        for (const link of sheets[i].querySelectorAll('[data-pdf-link]')) {
          const rect = link.getBoundingClientRect();
          const target = Number(link.dataset.pdfLink);
          if (target >= 1 && target <= sheets.length) {
            pdf.link((rect.left - sheetRect.left) * 210 / sheetRect.width,
              (rect.top - sheetRect.top) * 297 / sheetRect.height,
              rect.width * 210 / sheetRect.width, rect.height * 297 / sheetRect.height,
              { pageNumber: target });
          }
        }
        canvas.width = 0;
        canvas.height = 0;
      }
      pdf.save(`LAMS-Product-Report-${house}-${start}-${end}.pdf`);
      setNotice(`${products.length}টি প্রোডাক্টের রিপোর্ট ডাউনলোড হয়েছে।`);
    } catch (error) { setNotice(error.message || 'PDF তৈরি করা যায়নি।'); }
    finally { setBusy(false); setPages([]); }
  }

  async function downloadExcel() {
    setBusy(true);
    setNotice('');
    try {
      const products = await getProductDetailReport(supabase, { start, end, house });
      if (!products.length) { setNotice('এই সীমায় কোনো বিক্রি পাওয়া যায়নি।'); return; }
      await exportExcel(products, { start, end, house });
      setNotice('Excel রিপোর্ট ডাউনলোড হয়েছে।');
    } catch (error) { setNotice(error.message || 'Excel তৈরি করা যায়নি।'); }
    finally { setBusy(false); }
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
      <button type="button" onClick={downloadExcel} disabled={busy} className="rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white disabled:opacity-50">Excel Export</button>
    </div>
    {notice && <p role="status" className="text-sm text-slate-600">{notice}</p>}
    <div ref={container} aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 0, pointerEvents: 'none' }}>
      {pages.map(({ product, rows, continued, range, summary, contents, sections, transfer }, index) => <div key={index} data-pdf-page style={{
        width: 794, height: 1123, boxSizing: 'border-box', padding: 38, background: '#fff', color: '#172033',
        fontFamily: "'Inter', 'Hind Siliguri', Arial, sans-serif", position: 'relative'
      }}>
        <div style={{ borderBottom: '3px solid #ea3838', paddingBottom: 12, marginBottom: 18 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>LAMS POWER</div>
          <div style={{ fontSize: 12 }}>{monthLabel(range.start)}{range.start.slice(0, 7) !== range.end.slice(0, 7) ? ' — ' + monthLabel(range.end) : ''} · {houseCode(range.house)}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>{range.start} — {range.end}</div>
        </div>
        {contents ? <>
          <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Contents</div>
          {sections.length > 0 && <>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 8px', background: '#172033', color: '#fff', fontSize: 12, fontWeight: 700 }}><span>Section</span><span>Page</span></div>
            {sections.map(s => <IndexRow key={s.name} {...s} />)}
          </>}
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', padding: '7px 8px', background: '#172033', color: '#fff', fontSize: 12, fontWeight: 700 }}><span>Product index</span><span>Page</span></div>
          {rows.map(r => <IndexRow key={r.name} {...r} />)}
        </> : transfer ? <>
          <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>In-house transfers</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 80px', padding: '8px', background: '#172033', color: '#fff', fontSize: 13, fontWeight: 700 }}>
            <span>Product</span><span>Route</span><span style={{ textAlign: 'right' }}>Total Qty</span>
          </div>
          {!rows.length && <p>No transfers in this period.</p>}
          {rows.map((r, i) => <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 80px', alignItems: 'center',
            height: 30, padding: '0 8px', borderBottom: '1px solid #e2e8f0', background: i % 2 ? '#f5f7fa' : '#fff', fontSize: 13 }}>
            <span>{r.product}</span><span>{houseCode(r.from)} → {houseCode(r.to)}</span><span style={{ textAlign: 'right', fontWeight: 700 }}>{r.qty}</span>
          </div>)}
        </> : summary ? <>
          <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 12 }}>Product sales overview</div>
          <ReportGrid columns={overviewColumns} header />
          {rows.map((p, i) => <ReportGrid key={p.name} columns={overviewColumns} alternate={i % 2 === 1}
            cells={[p.name, p.qty, p.sales.length, '৳ ' + money(p.amount)]} />)}
        </> : <>
        <div style={{ fontSize: 22, fontWeight: 800, overflowWrap: 'anywhere' }}>{product.name} {continued ? '(continued)' : ''}</div>
        <div style={{ margin: '10px 0 8px', fontSize: 14, fontWeight: 700 }}>
          Total sales: ৳ {money(product.amount)} · Quantity: {product.qty} · Bills: {product.sales.length}
        </div>
        <div style={{ marginBottom: 12, padding: '8px', background: '#f1f5f9', fontSize: 12, fontWeight: 700 }}>
          <SingleLine>{stockSummary(product)}</SingleLine>
        </div>
        {rows.map((row, ri) => <React.Fragment key={ri}>
          {(ri === 0 || rows[ri - 1].section !== row.section) && <>
            <div style={{ marginTop: 10, padding: '7px 8px', background: '#172033', color: '#fff', fontSize: 14, fontWeight: 700 }}>{row.section}</div>
            <ReportGrid columns={row.section === 'Product In' ? inwardColumns : salesColumns} header />
          </>}
          <ReportGrid columns={row.section === 'Product In' ? inwardColumns : salesColumns} cells={row.cells} alternate={ri % 2 === 1} />
        </React.Fragment>)}
        </>}
        <div style={{ position: 'absolute', bottom: 28, left: 38, right: 38, borderTop: '1px solid #ddd', paddingTop: 8, fontSize: 11, color: '#64748b' }}>
          Product sales & inward report · Page {index + 1} / {pages.length}
        </div>
      </div>)}
    </div>
  </div>;
}
