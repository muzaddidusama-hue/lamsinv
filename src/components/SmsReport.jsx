import React, { useCallback, useEffect, useState } from 'react';
import { adminApiFetch } from '../utils/adminApi';
import { panel, secondary, SmsHeading, StatusBadge } from './SmsUi';

export default function SmsReport({ kind = 'bill' }) {
  const [logs, setLogs] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    try {
      const data = await adminApiFetch(`/loyalty/sms-report?kind=${kind}&offset=${offset}`);
      setLogs(data.logs || []);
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
      {loading ? <p>লোড হচ্ছে...</p> : logs.length === 0 ? <p>এখনো কোনো SMS লগ নেই।</p> : logs.map(log =>
        <article key={log.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-4">
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            {kind === 'bill' && <span>বিল #{log.bill_ref || '—'}</span>}
            <span>{log.phone}</span>
            <span>{log.recipient_type === 'company' ? 'কোম্পানি' : log.recipient_type === 'customer' ? 'কাস্টমার' : 'ম্যানুয়াল'}</span>
            {log.reason?.startsWith('BulkSMSBD #') && log.reason.includes(' · Delivered')
              ? <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">Delivered</span>
              : <StatusBadge status={log.status} />}
            <span className="font-normal text-slate-500">{new Date(log.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}</span>
          </div>
          <p className="whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-sm text-slate-700">{log.message}</p>
          {log.reason && <p className="text-sm text-red-700">{log.reason}</p>}
          <button type="button" disabled={busy} onClick={() => resend(log)} className={secondary}>SMS রিসেন্ড</button>
        </article>)}
      <div className="flex gap-3">
        <button className={secondary} disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - 50))}>আগের পাতা</button>
        <button className={secondary} disabled={logs.length < 50 || loading} onClick={() => setOffset(offset + 50)}>পরের পাতা</button>
      </div>
    </div>
  </section>;
}
