import React, { useCallback, useEffect, useState } from 'react';
import { adminApiFetch } from '../utils/adminApi';
import { panel, secondary, SmsHeading } from './SmsUi';

function deliveryState(log) {
  if (log.reason?.startsWith('BulkSMSBD #')) {
    if (log.reason.includes(' · Undelivered')) return 'failed';
    if (log.reason.includes(' · Delivered')) return 'delivered';
    return 'pending';
  }
  return log.status === 'failed' ? 'failed' : 'pending';
}

function DeliveryIndicator({ log }) {
  const state = deliveryState(log);
  const label = state === 'delivered' ? 'ডেলিভার্ড' : state === 'failed' ? 'ফেইলড' : 'ডেলিভারি অনিশ্চিত';
  const color = state === 'delivered' ? 'bg-emerald-100 text-emerald-700' : state === 'failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700';
  return <span title={label} aria-label={label} className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${color}`}>
    {state === 'delivered' ? '✓' : state === 'failed' ? '●' : '◷'}
  </span>;
}

const dateLabel = value => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'short', timeStyle: 'short' });

export default function SmsReport({ kind = 'bill' }) {
  const [logs, setLogs] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const groups = kind === 'bill'
    ? [...logs.reduce((map, log) => {
      const key = log.bill_ref || log.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(log);
      return map;
    }, new Map()).values()]
    : logs.map(log => [log]);
  const load = useCallback(async () => {
    try {
      const data = await adminApiFetch(`/loyalty/sms-report?kind=${kind}&offset=${offset}`);
      setLogs(data.logs || []);
      setTotal(data.total || 0);
      setRecipients(data.recipients || []);
    } catch (error) { setNotice(error.message); }
    finally { setLoading(false); }
  }, [kind, offset]);

  async function importReport(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('CSV ফাইল ৫ MB এর মধ্যে দিন।');
      const XLSX = await import('xlsx');
      const book = XLSX.read((await file.text()).replace(/^\uFEFF/, ''), { type: 'string', raw: true });
      const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { raw: false });
      if (!rows.length || !('ID' in rows[0]) || !('Stage / Status' in rows[0])) throw new Error('BulkSMSBD রিপোর্টের কলাম পাওয়া যায়নি।');
      const result = await adminApiFetch('/loyalty/sms-report-import', { method: 'POST', body: JSON.stringify({ rows }) });
      setNotice(`ইমপোর্ট ${result.inserted} · ডুপ্লিকেট ${result.duplicates} · বাদ ${result.skipped}`);
      await load();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); event.target.value = ''; }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function toggle(phone, enabled) {
    setBusy(true);
    try {
      await adminApiFetch('/loyalty/sms-company-recipient', { method: 'PUT', body: JSON.stringify({ phone, enabled }) });
      setRecipients(prev => prev.map(item => item.phone === phone ? { ...item, enabled } : item));
      setNotice('টগল সেভ হয়েছে।');
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  async function resend(log) {
    if (!window.confirm(`${log.phone} নম্বরে আবার SMS পাঠাবেন? আগেরটি পৌঁছালে দ্বিতীয়বার যাবে এবং চার্জ হতে পারে।`)) return;
    setBusy(true);
    try {
      await adminApiFetch('/loyalty/sms-resend', { method: 'POST', body: JSON.stringify({ id: log.id }) });
      setNotice('প্রোভাইডার SMS গ্রহণ করেছে।');
    } catch (error) { setNotice(error.message); }
    finally { await load(); setBusy(false); }
  }

  return <section className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
    <SmsHeading title={kind === 'bill' ? 'বিল SMS রিপোর্ট' : 'বাল্ক SMS রিপোর্ট'}
      subtitle="প্রাপকভিত্তিক বার্তা ও পাঠানোর অবস্থা দেখুন।"
      action={<button type="button" disabled={loading || busy} onClick={load} className={secondary}>রিফ্রেশ</button>} />
    {kind === 'bulk' && <label className={`${secondary} inline-flex cursor-pointer items-center gap-3`}>
      BulkSMSBD CSV ইমপোর্ট
      <input type="file" accept=".csv" disabled={busy} onChange={importReport} className="max-w-52 text-xs" />
    </label>}
    {kind === 'bill' && <div className={`${panel} space-y-4 p-5`}>
      <div><h2 className="font-black text-slate-800">কোম্পানির চেকিং নম্বর</h2>
        <p className="mt-1 text-sm text-slate-500">প্রতিটি নম্বরের SMS কপি আলাদাভাবে চালু বা বন্ধ করুন।</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
      {recipients.map(item => <label key={item.phone} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <span><span className="block font-bold text-slate-800">{item.phone}</span><span className="text-xs text-slate-500">{item.enabled ? 'SMS চালু' : 'SMS বন্ধ'}</span></span>
        <span className="relative inline-flex">
          <input type="checkbox" className="peer sr-only" checked={item.enabled} disabled={busy} onChange={e => toggle(item.phone, e.target.checked)} />
          <span className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-[#ea3838] peer-focus-visible:ring-4 peer-focus-visible:ring-red-200" />
          <span className="pointer-events-none absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
        </span>
      </label>)}
      </div>
    </div>}
    {notice && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{notice}</p>}
    <div className={`${panel} space-y-3 p-4 md:p-5`}>
      <h2 className="text-lg font-black text-slate-800">পাঠানোর ইতিহাস</h2>
      <div className="overflow-hidden rounded-xl border border-slate-200">
      {loading ? <p className="p-4">লোড হচ্ছে...</p> : logs.length === 0 ? <p className="p-4 text-slate-500">এখনো কোনো SMS লগ নেই।</p> : groups.map(group => {
        const log = group[0];
        return <article key={log.id} className="border-b border-slate-100 last:border-b-0">
          <div className="flex items-center gap-2 px-3 py-2 sm:gap-4 sm:px-4">
            <button type="button" aria-expanded={expanded === log.id} onClick={() => setExpanded(expanded === log.id ? null : log.id)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 text-left text-sm hover:text-[#ea3838] sm:gap-4">
              {group.map(item => <span key={item.id} className="inline-flex items-center gap-1" title={item.phone}>
                <DeliveryIndicator log={item} />
                <span className="font-mono text-xs text-slate-500">{kind === 'bulk' ? item.phone : `•••• ${item.phone.slice(-4)}`}</span>
              </span>)}
              {kind === 'bill' && <span className="min-w-16 font-bold text-slate-800">#{log.bill_ref || '—'}</span>}
              <span className="hidden text-xs text-slate-500 sm:inline">{dateLabel(log.created_at)}</span>
              <span className="ml-auto text-slate-400">{expanded === log.id ? '▴' : '▾'}</span>
            </button>
            {group.length === 1 && <button type="button" disabled={busy} onClick={() => resend(log)} className="rounded-lg px-2 py-1.5 text-xs font-bold text-[#ea3838] hover:bg-red-50 disabled:opacity-50">রিসেন্ড</button>}
          </div>
          {expanded === log.id && <div className="space-y-2 bg-slate-50 px-4 py-3 text-sm">
            {group.map(item => <div key={item.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <DeliveryIndicator log={item} />
                <span className="text-xs text-slate-500">{item.phone} · {dateLabel(item.created_at)}</span>
                {group.length > 1 && <button type="button" disabled={busy} onClick={() => resend(item)} className="text-xs font-bold text-[#ea3838]">রিসেন্ড</button>}
              </div>
              <p className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white p-3 text-slate-700">{item.message}</p>
              {item.reason && <p className="break-words text-xs text-slate-500">{item.reason}</p>}
            </div>)}
          </div>}
        </article>;
      })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <span className="text-xs font-bold text-slate-500">পৃষ্ঠা {Math.floor(offset / 50) + 1} / {Math.max(1, Math.ceil(total / 50))} · মোট {total}টি</span>
        <div className="flex gap-2">
          <button className={secondary} disabled={offset === 0} onClick={() => { setExpanded(null); setOffset(Math.max(0, offset - 50)); }}>আগের পাতা</button>
          <button className={secondary} disabled={offset + 50 >= total} onClick={() => { setExpanded(null); setOffset(offset + 50); }}>পরের পাতা</button>
        </div>
      </div>
    </div>
  </section>;
}
