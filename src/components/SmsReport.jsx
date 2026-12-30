import React, { useCallback, useEffect, useState } from 'react';
import { adminApiFetch } from '../utils/adminApi';

const statusLabels = { accepted: 'প্রোভাইডার গ্রহণ করেছে', failed: 'ব্যর্থ', unknown: 'অনিশ্চিত', pending: 'অপেক্ষমাণ' };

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

  return <section className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
    <h1 className="text-2xl font-black text-slate-800">{kind === 'bill' ? 'বিল SMS রিপোর্ট' : 'বাল্ক SMS রিপোর্ট'}</h1>
    {kind === 'bill' && <div className="space-y-3 rounded-2xl border bg-white p-5">
      <h2 className="font-bold">কোম্পানির চেকিং নম্বর</h2>
      <p className="text-sm text-slate-500">১ জানুয়ারি ২০২৭ থেকে কাস্টমার ও চালু থাকা কোম্পানি নম্বরগুলো SMS পাবে। এর আগে আগের মতো শুধু প্রথম কোম্পানি নম্বরে যাবে।</p>
      {recipients.map(item => <label key={item.phone} className="flex items-center gap-3">
        <input type="checkbox" checked={item.enabled} disabled={busy} onChange={e => toggle(item.phone, e.target.checked)} />
        <span>{item.phone} · {item.enabled ? 'চালু' : 'বন্ধ'}</span>
      </label>)}
    </div>}
    {notice && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{notice}</p>}
    <div className="space-y-3 rounded-2xl border bg-white p-4">
      <button type="button" disabled={loading || busy} onClick={load} className="rounded-lg bg-slate-100 px-3 py-2 font-bold">রিফ্রেশ</button>
      {loading ? <p>লোড হচ্ছে...</p> : logs.length === 0 ? <p>এখনো কোনো SMS লগ নেই।</p> : logs.map(log =>
        <article key={log.id} className="space-y-2 rounded-xl border p-3">
          <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
            {kind === 'bill' && <span>বিল #{log.bill_ref || '—'}</span>}
            <span>{log.phone}</span>
            <span>{log.recipient_type === 'company' ? 'কোম্পানি' : log.recipient_type === 'customer' ? 'কাস্টমার' : 'ম্যানুয়াল'}</span>
            <span>{statusLabels[log.status] || log.status}</span>
            <span className="font-normal text-slate-500">{new Date(log.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })}</span>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm">{log.message}</p>
          {log.reason && <p className="text-sm text-red-700">{log.reason}</p>}
          <button type="button" disabled={busy} onClick={() => resend(log)} className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-bold text-amber-800">SMS রিসেন্ড</button>
        </article>)}
      <div className="flex gap-3">
        <button disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - 50))}>আগের পাতা</button>
        <button disabled={logs.length < 50 || loading} onClick={() => setOffset(offset + 50)}>পরের পাতা</button>
      </div>
    </div>
  </section>;
}
