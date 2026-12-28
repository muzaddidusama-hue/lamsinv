import React from 'react';

function groupRewardModels(models) {
  const groups = new Map();
  for (const model of models) {
    const brand = String(model.name || '').trim() || 'অন্যান্য';
    const key = brand.toLowerCase().replace(/\s+/g, ' ');
    if (!groups.has(key)) groups.set(key, { key, brand, models: [] });
    groups.get(key).models.push(model);
  }
  return [...groups.values()].sort((a, b) => a.brand.localeCompare(b.brand));
}

export default function RewardPointsTable({ models }) {
  const groups = groupRewardModels(models);
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 space-y-4">
      <h3 className="text-lg font-black text-slate-900">রিওয়ার্ড পয়েন্ট তালিকা</h3>
      <p className="text-sm font-medium text-slate-600">রিওয়ার্ড পয়েন্ট শুধুমাত্র ইনভার্টারের ক্ষেত্রে প্রযোজ্য। ইনভার্টারভেদে রিওয়ার্ড পয়েন্ট ভিন্ন। নিচে ব্র্যান্ড ও মডেল অনুযায়ী তালিকা দেখুন।</p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groups.map(group => <div key={group.key} className="overflow-hidden rounded-xl border border-slate-300">
          <h4 className="bg-slate-800 px-3 py-2 text-sm font-black text-white">{group.brand}</h4>
          <table className="w-full table-fixed border-collapse text-left text-xs sm:text-sm">
            <thead className="bg-slate-100 text-slate-700"><tr>
              <th scope="col" className="w-3/5 border border-slate-300 p-2">ইনভার্টার মডেল</th>
              <th scope="col" className="border border-slate-300 p-2 text-right">পয়েন্ট / পিস</th>
            </tr></thead>
            <tbody>{group.models.map(model => <tr key={model.key} className="text-slate-800">
              <td className="break-words border border-slate-300 p-2 font-bold">{model.model || '—'}</td>
              <td className="border border-slate-300 p-2 text-right font-black text-emerald-700">{model.points}</td>
            </tr>)}</tbody>
          </table>
        </div>)}
      </div>
      {!groups.length && <p className="text-sm text-slate-500">ইনভার্টার তালিকা পাওয়া যায়নি।</p>}
    </section>
  );
}
