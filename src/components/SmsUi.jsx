import React from 'react';

export const panel = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
export const field = 'block w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm text-slate-800 outline-none transition focus:border-red-400 focus:bg-white focus:ring-4 focus:ring-red-100';
export const primary = 'rounded-xl bg-[#ea3838] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50';
export const secondary = 'rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 transition hover:border-red-200 hover:text-[#ea3838] disabled:opacity-45';

export function SmsHeading({ title, subtitle, action }) {
  return <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
    <div className="flex items-center gap-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-[#ea3838]">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-6 w-6" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-4.5 3v-3H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z M7.5 9h9 M7.5 13h6" />
        </svg>
      </div>
      <div><h1 className="text-2xl font-black tracking-tight text-slate-900">{title}</h1>
        <p className="mt-1 text-sm text-slate-500">{subtitle}</p></div>
    </div>
    {action}
  </header>;
}

export function StatusBadge({ status }) {
  const styles = {
    accepted: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    failed: 'bg-red-50 text-red-700 ring-red-200',
    unknown: 'bg-amber-50 text-amber-700 ring-amber-200',
    pending: 'bg-slate-100 text-slate-600 ring-slate-200'
  };
  const labels = { accepted: 'প্রোভাইডার গ্রহণ করেছে', failed: 'ব্যর্থ', unknown: 'অনিশ্চিত', pending: 'অপেক্ষমাণ' };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${styles[status] || styles.pending}`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" />{labels[status] || status}
  </span>;
}
