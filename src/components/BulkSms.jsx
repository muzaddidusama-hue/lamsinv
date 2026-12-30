import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApiFetch } from '../utils/adminApi';
import { parseBulkSmsNumbers } from '../utils/bulkSmsNumbers';
import { field, panel, primary, secondary, SmsHeading } from './SmsUi';

export default function BulkSms() {
  const [manual, setManual] = useState('');
  const [sheetCells, setSheetCells] = useState([]);
  const [fileName, setFileName] = useState('');
  const [message, setMessage] = useState('');
  const [fileError, setFileError] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState([]);
  const parsed = useMemo(() => parseBulkSmsNumbers([
    ...manual.split(/[\n,;]+/), ...sheetCells
  ]), [manual, sheetCells]);

  async function loadSheet(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setLoadingFile(true);
    setFileError('');
    setSheetCells([]);
    setFileName('');
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('ফাইলের আকার ৫ MB এর মধ্যে রাখুন।');
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const cells = workbook.SheetNames.flatMap(name => XLSX.utils.sheet_to_json(
        workbook.Sheets[name], { header: 1, raw: true, defval: '' }
      ).flat());
      if (cells.length > 50000) throw new Error('ফাইলে সর্বোচ্চ ৫০,০০০ সেল রাখুন।');
      setSheetCells(cells);
      setFileName(file.name);
    } catch (error) {
      setFileError(error.message || 'Excel ফাইল পড়া যায়নি।');
    } finally {
      setLoadingFile(false);
      event.target.value = '';
    }
  }

  async function send() {
    if (!parsed.numbers.length || !message.trim() || sending) return;
    if (!window.confirm(`${parsed.numbers.length}টি নম্বরে SMS পাঠাবেন? পাঠানোর পর ফেরত নেওয়া যাবে না।`)) return;
    setSending(true);
    setResults([]);
    for (const phone of parsed.numbers) {
      try {
        await adminApiFetch('/loyalty/bulk-sms', {
          method: 'POST', body: JSON.stringify({ phone, message })
        });
        setResults(prev => [...prev, { phone, status: 'প্রোভাইডার গ্রহণ করেছে' }]);
      } catch (error) {
        setResults(prev => [...prev, { phone, status: error.code === 'network' || !error.code
          ? 'ফল অনিশ্চিত। আবার পাঠানোর আগে ডেলিভারি যাচাই করুন।'
          : error.message }]);
      }
    }
    setSending(false);
  }

  return <section className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
    <SmsHeading title="SMS Send" subtitle="নম্বর যোগ করে বার্তা প্রস্তুত করুন।"
      action={<Link to="/sms/bulk" className={secondary}>বাল্ক SMS লগ দেখুন</Link>} />
    <p className="text-sm text-slate-600">এই ফর্মে দেওয়া নম্বরগুলোতেই SMS যাবে। পাঠানো শেষ না হওয়া পর্যন্ত পেজ খোলা রাখুন।</p>
    <div className={`${panel} space-y-5 p-5 md:p-6`}>
      <h2 className="text-lg font-black text-slate-800">প্রাপক নির্বাচন</h2>
      <label className="block space-y-2 font-bold text-slate-700">
        <span>ম্যানুয়াল নম্বর</span>
        <textarea className={`${field} min-h-28 font-normal`} disabled={sending}
          placeholder="01712345678, +8801712345678" value={manual} onChange={e => setManual(e.target.value)} />
      </label>
      <label className="block space-y-2 font-bold text-slate-700">
        <span>Excel / CSV ফাইল</span>
        <input type="file" accept=".xlsx,.xls,.csv" disabled={sending || loadingFile} onChange={loadSheet} className="block w-full text-sm" />
      </label>
      {fileName && <div className="flex items-center gap-3 text-sm"><span>{fileName}</span>
        <button type="button" disabled={sending} onClick={() => { setSheetCells([]); setFileName(''); }} className="text-red-700">ফাইল সরান</button></div>}
      {fileError && <p role="alert" className="text-red-700">{fileError}</p>}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
        <p className="font-bold">সঠিক নম্বর {parsed.numbers.length} · ডুপ্লিকেট {parsed.duplicates} · অবৈধ সেল {parsed.invalid.length}</p>
        <details className="mt-2"><summary className="cursor-pointer">নম্বর যাচাই করুন</summary>
          <p className="mt-2 break-words">{parsed.numbers.join(', ') || 'কোনো সঠিক নম্বর নেই'}</p>
          {parsed.invalid.length > 0 && <p className="mt-2 break-words text-red-700">বাদ পড়েছে: {parsed.invalid.slice(0, 100).join(', ')}</p>}
        </details>
      </div>
      <div className="border-t border-slate-200 pt-5"><h2 className="text-lg font-black text-slate-800">বার্তা</h2></div>
      <label className="block space-y-2 font-bold text-slate-700">
        <span>SMS বার্তা</span>
        <textarea className={`${field} min-h-32 font-normal`} maxLength={2000} disabled={sending}
          value={message} onChange={e => setMessage(e.target.value)} placeholder="আপনার বার্তা লিখুন" />
      </label>
      <p className="text-xs text-slate-500">{message.length}/2000 অক্ষর। SMS চার্জ প্রযোজ্য হতে পারে।</p>
      <button type="button" onClick={send} disabled={sending || loadingFile || !parsed.numbers.length || !message.trim()}
        className={primary}>
        {sending ? `পাঠানো হচ্ছে ${results.length}/${parsed.numbers.length}` : 'বাল্ক SMS পাঠান'}
      </button>
    </div>
    {results.length > 0 && <div className={`${panel} p-5`}>
      <h2 className="mb-3 font-bold">পাঠানোর ফলাফল</h2>
      <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
        {results.map(result => <li key={result.phone}>{result.phone} — {result.status}</li>)}
      </ul>
    </div>}
  </section>;
}
