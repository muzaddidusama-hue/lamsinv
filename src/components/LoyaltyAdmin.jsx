import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { adminApiFetch } from '../utils/adminApi';

const STATUS_BADGE = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-800',
  completed: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
  paid: 'bg-emerald-100 text-emerald-800',
  hold: 'bg-amber-100 text-amber-800',
  cancelled: 'bg-rose-100 text-rose-800'
};

const TIER_BADGE = {
  starter: 'bg-slate-100 text-slate-600',
  silver: 'bg-slate-200 text-slate-800',
  gold: 'bg-amber-100 text-amber-800',
  diamond: 'bg-cyan-100 text-cyan-800'
};

const formatDate = (iso) => {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(new Date(iso));
};

const LoyaltyAdmin = () => {
  const [activeTab, setActiveTab] = useState('customers');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Customers list & search states
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [missingPhoneOnly, setMissingPhoneOnly] = useState(false);
  const [inverterModels, setInverterModels] = useState([]);
  const [editingPhoneKey, setEditingPhoneKey] = useState('');
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  // Customer detail modal states
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailTab, setDetailTab] = useState('purchases');

  const [settings, setSettings] = useState({
    points_per_inverter: 100,
    bdt_per_point: 1,
    min_cash_redeem_points: 100,
    silver_target_points: 500,
    silver_reward_title: 'Silver Tier Reward',
    silver_reward_description: '',
    gold_target_points: 1500,
    gold_reward_title: 'Gold Tier Reward',
    gold_reward_description: '',
    diamond_target_points: 3000,
    diamond_reward_title: 'Diamond Tier Reward',
    diamond_reward_description: '',
    order_sms_enabled: true,
    points_start_date: ''
  });

  const [redemptions, setRedemptions] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [adminNotes, setAdminNotes] = useState({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [customersRes, settingsRes, claimsRes, modelsRes] = await Promise.all([
        adminApiFetch('/loyalty/customers'),
        adminApiFetch('/loyalty/settings'),
        adminApiFetch(`/loyalty/redemptions${statusFilter ? `?status=${statusFilter}` : ''}`),
        adminApiFetch('/loyalty/inverter-models')
      ]);
      setInverterModels(modelsRes.models || []);
      setCustomers(customersRes.customers || []);
      if (settingsRes.settings) {
        setSettings({
          ...settingsRes.settings,
          points_start_date: settingsRes.settings.points_start_date ? String(settingsRes.settings.points_start_date).slice(0, 10) : ''
        });
      }
      setRedemptions(claimsRes.redemptions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers.filter(c => (!missingPhoneOnly || !String(c.phone || '').trim()) &&
      (!q || `${c.name || ''} ${c.phone || ''} ${c.address || ''}`.toLowerCase().includes(q)));
  }, [customers, customerSearch, missingPhoneOnly]);

  const openCustomerDetail = async (cust) => {
    if (!cust?.phone) {
      setError('এই কাস্টমারের বৈধ মোবাইল নম্বর পাওয়া যায়নি।');
      return;
    }
    setDetailTab('purchases');
    setDetailError('');
    setDetailLoading(true);
    setSelectedCustomer({ customer: cust, summary: null, purchases: [], redemptions: [], pointHistory: [] });
    try {
      const data = await adminApiFetch(`/loyalty/customers/${encodeURIComponent(cust.phone)}`);
      setSelectedCustomer(data);
    } catch (err) {
      setDetailError(err.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSavePhone = async (cust) => {
    setSavingPhone(true);
    setError('');
    setNotice('');
    try {
      const res = await adminApiFetch('/loyalty/customers/phone', {
        method: 'PATCH',
        body: JSON.stringify({
          phone: phoneDraft,
          oldPhone: cust.phone,
          customerIds: cust.customerIds || [],
          chalanIds: cust.chalanIds || [],
          customerName: cust.name,
          address: cust.address
        })
      });
      setEditingPhoneKey('');
      setPhoneDraft('');
      setNotice(res.message || 'মোবাইল নম্বর আপডেট হয়েছে।');
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await adminApiFetch('/loyalty/settings', {
        method: 'PUT',
        body: JSON.stringify(settings)
      });
      if (res.settings) setSettings(res.settings);
      setNotice('লয়্যালটি সেটিংস সফলভাবে সেভ হয়েছে!');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateClaim = async (id, nextStatus, sendSms = true) => {
    setUpdatingId(id);
    setError('');
    setNotice('');
    try {
      const res = await adminApiFetch(`/loyalty/redemptions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          admin_note: adminNotes[id] || '',
          send_sms: sendSms
        })
      });
      setNotice(`ক্লেইম স্ট্যাটাস "${nextStatus}" হিসেবে আপডেট হয়েছে।${res.smsStatus === 'sent' ? ' (কাস্টমারকে SMS পাঠানো হয়েছে)' : ''}`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setUpdatingId('');
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#ea3838] bg-red-50 px-3 py-1 rounded-full">
            Customer Loyalty & OTP
          </span>
          <h1 className="text-2xl font-black text-slate-900 mt-2">কাস্টমার পয়েন্ট ও রিওয়ার্ড ম্যানেজমেন্ট</h1>
          <p className="text-xs text-slate-500 font-medium">
            সকল কাস্টমারের পয়েন্ট, পার্চেজ হিস্ট্রি, ক্লেইম রিকোয়েস্ট এবং ইনভার্টার পয়েন্ট সেটিংস এখান থেকে দেখুন।
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveTab('customers')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
              activeTab === 'customers' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            কাস্টমার লিস্ট ({customers.length})
          </button>
          <button
            onClick={() => setActiveTab('claims')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
              activeTab === 'claims' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            ক্লেইম রিকোয়েস্ট ({redemptions.length})
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
              activeTab === 'settings' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            পয়েন্ট ও প্যাকেজ সেটিংস
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
          ✅ {notice}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-xs font-bold text-slate-400">লোড হচ্ছে...</div>
      ) : activeTab === 'customers' ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-5">
          {/* Top Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <input
                type="text"
                placeholder="কাস্টমারের নাম, মোবাইল নম্বর বা ঠিকানা দিয়ে সার্চ করুন..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-800 outline-none focus:border-[#ea3838] focus:ring-2 focus:ring-red-100"
              />
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🔍</span>
            </div>
            <button
              type="button"
              onClick={() => setMissingPhoneOnly(value => !value)}
              className={`px-4 py-3 rounded-2xl text-xs font-black ${missingPhoneOnly ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
            >
              নম্বর ছাড়া কাস্টমার ({customers.filter(c => !String(c.phone || '').trim()).length})
            </button>
            <button
              onClick={() => void loadAll()}
              className="px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black shrink-0"
            >
              রিফ্রেশ
            </button>
          </div>

          {filteredCustomers.length === 0 ? (
            <p className="text-center text-sm font-bold text-slate-400 py-10">কোনো কাস্টমার পাওয়া যায়নি।</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-3">কাস্টমারের নাম</th>
                    <th className="py-3 px-3">মোবাইল নম্বর</th>
                    <th className="py-3 px-3">ঠিকানা (Address)</th>
                    <th className="py-3 px-3 text-center">ইনভার্টার / অর্ডার</th>
                    <th className="py-3 px-3 text-right">মোট পয়েন্ট</th>
                    <th className="py-3 px-3 text-right">অবশিষ্ট পয়েন্ট</th>
                    <th className="py-3 px-3 text-center">লেভেল</th>
                    <th className="py-3 px-3 text-center">লিংক</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredCustomers.map((c) => (
                    <tr key={c.key} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-3">
                        <button
                          type="button"
                          onClick={() => void openCustomerDetail(c)}
                          className="font-black text-slate-900 hover:text-[#ea3838] hover:underline text-left cursor-pointer"
                          title="পার্চেজ ও পয়েন্ট হিস্ট্রি দেখুন"
                        >
                          {c.name}
                        </button>
                      </td>
                      <td className="py-3.5 px-3 font-bold text-slate-700 whitespace-nowrap">
                        {editingPhoneKey === c.key ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="tel"
                              placeholder="017XXXXXXXX"
                              value={phoneDraft}
                              onChange={(e) => setPhoneDraft(e.target.value)}
                              className="w-32 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-bold outline-none focus:border-[#ea3838]"
                            />
                            <button
                              type="button"
                              disabled={savingPhone}
                              onClick={() => void handleSavePhone(c)}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black disabled:opacity-50"
                            >
                              {savingPhone ? '...' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={() => { setEditingPhoneKey(''); setPhoneDraft(''); }}
                              className="px-2 py-1 rounded-lg bg-slate-200 text-slate-700 text-[11px] font-bold"
                            >
                              ✕
                            </button>
                          </div>
                        ) : c.phone ? (
                          <div className="flex items-center gap-2">
                            <span>{c.phone}</span>
                            <button
                              type="button"
                              onClick={() => { setEditingPhoneKey(c.key); setPhoneDraft(c.phone); }}
                              className="text-[11px] text-slate-400 hover:text-slate-800"
                              title="মোবাইল নম্বর পরিবর্তন করুন"
                            >
                              ✏️
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setEditingPhoneKey(c.key); setPhoneDraft(''); }}
                            className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-[#ea3838] text-[11px] font-black"
                          >
                            + মোবাইল যোগ করুন
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 max-w-[240px] truncate" title={c.address}>
                        {c.address || '—'}
                      </td>
                      <td className="py-3.5 px-3 text-center font-bold text-slate-700">
                        {c.totalInverters} টি / {c.completedOrdersCount} বিল
                      </td>
                      <td className="py-3.5 px-3 text-right font-black text-slate-800">
                        {c.totalEarnedPoints} pts
                      </td>
                      <td className="py-3.5 px-3 text-right">
                        <span className="font-black text-emerald-700">{c.availablePoints} pts</span>
                        <span className="block text-[10px] font-bold text-slate-400">
                          ৳{Number(c.availableCashBdt || 0).toLocaleString()}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${TIER_BADGE[c.currentTier] || TIER_BADGE.starter}`}>
                          {c.currentTier}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        {c.portalUrl ? (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(c.portalUrl);
                              setNotice(`${c.name}-এর ইউনিক ড্যাশবোর্ড লিংক কপি হয়েছে!`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black whitespace-nowrap"
                            title={c.portalUrl}
                          >
                            🔗 কপি
                          </button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === 'claims' ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-black text-slate-900">কাস্টমার ক্লেইম তালিকা</h2>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none"
            >
              <option value="">সব স্ট্যাটাস</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {redemptions.length === 0 ? (
            <p className="text-center text-sm font-bold text-slate-400 py-10">কোনো ক্লেইম রিকোয়েস্ট পাওয়া যায়নি।</p>
          ) : (
            <div className="space-y-3">
              {redemptions.map((r) => (
                <div key={r.id} className="rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-slate-900">{r.customer_name || 'Customer'}</span>
                      <span className="text-xs font-bold text-slate-500">({r.customer_phone})</span>
                      <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${STATUS_BADGE[r.status] || 'bg-slate-100'}`}>
                        {r.status}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-700">
                      {r.claim_type === 'cash'
                        ? `💵 ক্যাশ ক্লেইম: ${r.points_used} পয়েন্ট = ৳${Number(r.cash_amount).toLocaleString()}`
                        : `🎁 প্যাকেজ ক্লেইম: ${r.package_title} (${String(r.package_tier || '').toUpperCase()})`}
                    </p>
                    {r.note && <p className="text-xs text-slate-500">কাস্টমার নোট: {r.note}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="অ্যাডমিন নোট (ঐচ্ছিক)"
                      value={adminNotes[r.id] ?? r.admin_note ?? ''}
                      onChange={(e) => setAdminNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none w-48"
                    />
                    <button
                      disabled={updatingId === r.id}
                      onClick={() => handleUpdateClaim(r.id, 'approved')}
                      className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      disabled={updatingId === r.id}
                      onClick={() => handleUpdateClaim(r.id, 'completed')}
                      className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black disabled:opacity-50"
                    >
                      Complete
                    </button>
                    <button
                      disabled={updatingId === r.id}
                      onClick={() => handleUpdateClaim(r.id, 'rejected')}
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSaveSettings} className="bg-white rounded-3xl border border-slate-200 p-6 space-y-6">
          <section className="space-y-3">
            <h2 className="text-lg font-black text-slate-900">ইনভার্টার মডেল অনুযায়ী পয়েন্ট</h2>
            <p className="text-xs text-slate-500">খালি রাখলে প্রতি ইনভার্টারের সাধারণ পয়েন্ট প্রযোজ্য হবে। পয়েন্ট পরিবর্তনে পুরোনো বিলের হিসাবও বদলাবে।</p>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {inverterModels.map(model => <label key={model.key} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-sm font-bold">
                <span>{model.name} {model.model}</span>
                <input type="number" min="0" max="1000000" step="1" placeholder={String(settings.points_per_inverter)}
                  value={settings.inverter_model_points?.[model.key] ?? ''}
                  onChange={e => {
                    const points = { ...settings.inverter_model_points };
                    if (e.target.value === '') delete points[model.key];
                    else points[model.key] = Number(e.target.value);
                    setSettings({ ...settings, inverter_model_points: points });
                  }} className="w-28 rounded-lg border bg-white p-2 text-right" />
              </label>)}
              {inverterModels.length === 0 && <p className="text-xs text-slate-500">ইনভার্টার পাওয়া যায়নি।</p>}
            </div>
          </section>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">প্রতি ইনভার্টারে পয়েন্ট</label>
              <input
                type="number"
                min="0"
                value={settings.points_per_inverter}
                onChange={(e) => setSettings({ ...settings, points_per_inverter: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">১ পয়েন্ট = কত টাকা (BDT)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={settings.bdt_per_point}
                onChange={(e) => setSettings({ ...settings, bdt_per_point: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">সর্বনিম্ন ক্যাশ রিডিম (পয়েন্ট)</label>
              <input
                type="number"
                min="0"
                value={settings.min_cash_redeem_points}
                onChange={(e) => setSettings({ ...settings, min_cash_redeem_points: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm"
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <label className="block text-xs font-black text-slate-800">রিওয়ার্ড পয়েন্ট হিসাব শুরুর তারিখ (Points Start Date)</label>
              <p className="text-[11px] text-slate-500 mt-0.5">
                যে তারিখ সিলেক্ট করবেন, শুধুমাত্র সেই তারিখ থেকে পরের পেইড অর্ডারগুলোতে পয়েন্ট যোগ হবে। খালি রাখলে সব অর্ডার হিসাব হবে।
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="date"
                value={settings.points_start_date || ''}
                onChange={(e) => setSettings({ ...settings, points_start_date: e.target.value })}
                className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 font-bold text-sm"
              />
              {settings.points_start_date && (
                <button
                  type="button"
                  onClick={() => setSettings({ ...settings, points_start_date: '' })}
                  className="px-3 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold"
                >
                  রিসেট
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <h3 className="text-sm font-black text-slate-800">Silver প্যাকেজ</h3>
              <input
                type="number"
                placeholder="Target Points"
                value={settings.silver_target_points}
                onChange={(e) => setSettings({ ...settings, silver_target_points: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold"
              />
              <input
                type="text"
                placeholder="Reward Title"
                value={settings.silver_reward_title}
                onChange={(e) => setSettings({ ...settings, silver_reward_title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold"
              />
              <textarea
                rows={2}
                placeholder="Reward Description"
                value={settings.silver_reward_description}
                onChange={(e) => setSettings({ ...settings, silver_reward_description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold"
              />
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
              <h3 className="text-sm font-black text-amber-800">Gold প্যাকেজ</h3>
              <input
                type="number"
                placeholder="Target Points"
                value={settings.gold_target_points}
                onChange={(e) => setSettings({ ...settings, gold_target_points: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold"
              />
              <input
                type="text"
                placeholder="Reward Title"
                value={settings.gold_reward_title}
                onChange={(e) => setSettings({ ...settings, gold_reward_title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold"
              />
              <textarea
                rows={2}
                placeholder="Reward Description"
                value={settings.gold_reward_description}
                onChange={(e) => setSettings({ ...settings, gold_reward_description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold"
              />
            </div>

            <div className="p-4 rounded-2xl bg-cyan-50/70 border border-cyan-200 space-y-3">
              <h3 className="text-sm font-black text-cyan-800">Diamond প্যাকেজ</h3>
              <input
                type="number"
                placeholder="Target Points"
                value={settings.diamond_target_points}
                onChange={(e) => setSettings({ ...settings, diamond_target_points: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-cyan-200 text-xs font-bold"
              />
              <input
                type="text"
                placeholder="Reward Title"
                value={settings.diamond_reward_title}
                onChange={(e) => setSettings({ ...settings, diamond_reward_title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-cyan-200 text-xs font-bold"
              />
              <textarea
                rows={2}
                placeholder="Reward Description"
                value={settings.diamond_reward_description}
                onChange={(e) => setSettings({ ...settings, diamond_reward_description: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white border border-cyan-200 text-xs font-bold"
              />
            </div>
          </div>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.order_sms_enabled)}
              onChange={(e) => setSettings({ ...settings, order_sms_enabled: e.target.checked })}
              className="w-4 h-4 accent-[#ea3838]"
            />
            <span className="text-xs font-bold text-slate-800">
              ইনভার্টারের বিলের জন্য অটোমেটিক SMS পাঠাও (৩১ ডিসেম্বর ২০২৬ পর্যন্ত ০১৫২১৫৪৬৪৪৪ নম্বরে)
            </span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-3 rounded-xl bg-[#ea3838] hover:bg-red-700 text-white text-sm font-black shadow-lg disabled:opacity-50"
          >
            {saving ? 'সেভ হচ্ছে...' : 'সেটিংস সেভ করুন'}
          </button>
        </form>
      )}

      {/* Customer Detail Modal: Purchase History & Point History */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-black text-slate-900">{selectedCustomer.customer?.name}</h2>
                  {selectedCustomer.summary && (
                    <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${TIER_BADGE[selectedCustomer.summary.currentTier] || TIER_BADGE.starter}`}>
                      {selectedCustomer.summary.currentTier}
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-slate-500 mt-1">
                  📱 {selectedCustomer.customer?.phone || '—'}
                  {selectedCustomer.customer?.address ? ` • 📍 ${selectedCustomer.customer.address}` : ''}
                </p>
              </div>
              <button
                onClick={() => setSelectedCustomer(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black"
              >
                ✕ বন্ধ করুন
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {detailLoading ? (
                <p className="text-center text-xs font-bold text-slate-500 py-12">কাস্টমারের বিস্তারিত লোড হচ্ছে...</p>
              ) : detailError ? (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {detailError}
                </div>
              ) : selectedCustomer.summary && (
                <>
                  {/* Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                      <p className="text-[11px] font-bold text-slate-500">মোট অর্জিত পয়েন্ট</p>
                      <p className="text-lg font-black text-slate-900 mt-0.5">{selectedCustomer.summary.totalEarnedPoints} pts</p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                      <p className="text-[11px] font-bold text-emerald-700">অবশিষ্ট পয়েন্ট</p>
                      <p className="text-lg font-black text-emerald-800 mt-0.5">
                        {selectedCustomer.summary.availablePoints} pts
                        <span className="text-xs font-bold ml-1">(৳{selectedCustomer.summary.availableCashBdt})</span>
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
                      <p className="text-[11px] font-bold text-amber-700">রিডিমকৃত পয়েন্ট</p>
                      <p className="text-lg font-black text-amber-800 mt-0.5">{selectedCustomer.summary.redeemedPoints} pts</p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                      <p className="text-[11px] font-bold text-slate-500">মোট ইনভার্টার / ক্রয়</p>
                      <p className="text-lg font-black text-slate-900 mt-0.5">
                        {selectedCustomer.summary.totalInverters} টি / ৳{Number(selectedCustomer.summary.totalSpentBdt || 0).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {/* Sub-tabs */}
                  <div className="flex border-b border-slate-200 gap-4">
                    <button
                      onClick={() => setDetailTab('purchases')}
                      className={`pb-2.5 text-xs font-black border-b-2 transition-all ${
                        detailTab === 'purchases' ? 'border-[#ea3838] text-[#ea3838]' : 'border-transparent text-slate-500'
                      }`}
                    >
                      পার্চেজ হিস্ট্রি ({selectedCustomer.purchases?.length || 0})
                    </button>
                    <button
                      onClick={() => setDetailTab('points')}
                      className={`pb-2.5 text-xs font-black border-b-2 transition-all ${
                        detailTab === 'points' ? 'border-[#ea3838] text-[#ea3838]' : 'border-transparent text-slate-500'
                      }`}
                    >
                      পয়েন্ট হিস্ট্রি ({selectedCustomer.pointHistory?.length || 0})
                    </button>
                  </div>

                  {detailTab === 'purchases' ? (
                    (selectedCustomer.purchases || []).length === 0 ? (
                      <p className="text-center text-xs font-bold text-slate-400 py-8">কোনো পার্চেজ হিস্ট্রি নেই।</p>
                    ) : (
                      <div className="space-y-3">
                        {selectedCustomer.purchases.map((p) => (
                          <div key={p.id} className="rounded-2xl border border-slate-200 p-4 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-slate-900">
                                  {p.billNo ? `বিল #${p.billNo}` : `চালান #${p.chalanNo}`}
                                </span>
                                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${STATUS_BADGE[String(p.status).toLowerCase()] || 'bg-slate-100'}`}>
                                  {p.status}
                                </span>
                                <span className="text-[11px] font-bold text-slate-400">{formatDate(p.createdAt)}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                {p.pointsEarned > 0 && (
                                  <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                                    +{p.pointsEarned} pts
                                  </span>
                                )}
                                <span className="text-xs font-black text-slate-900">৳{p.totalAmount.toLocaleString()}</span>
                              </div>
                            </div>
                            <div className="bg-slate-50 rounded-xl px-3 divide-y divide-slate-100">
                              {p.items.map((item) => (
                                <div key={item.id} className="py-1.5 flex items-center justify-between text-xs">
                                  <div>
                                    <span className="font-bold text-slate-800">{item.productName} {item.model}</span>
                                    <span className="text-slate-500 ml-1.5">× {item.quantity}</span>
                                    {item.pointsEarned > 0 && (
                                      <span className="ml-2 text-[10px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">
                                        ⚡ +{item.pointsEarned} pts
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-bold text-slate-700">৳{item.totalPrice.toLocaleString()}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  ) : (
                    (selectedCustomer.pointHistory || []).length === 0 ? (
                      <p className="text-center text-xs font-bold text-slate-400 py-8">কোনো পয়েন্ট হিস্ট্রি নেই।</p>
                    ) : (
                      <div className="space-y-2.5">
                        {selectedCustomer.pointHistory.map((h) => (
                          <div key={h.id} className="rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-slate-900">{h.title}</span>
                                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${STATUS_BADGE[String(h.status).toLowerCase()] || 'bg-slate-100'}`}>
                                  {h.status}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {formatDate(h.date)} • {h.subtitle}
                              </p>
                            </div>
                            <span className={`text-sm font-black shrink-0 ${h.points >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {h.points >= 0 ? `+${h.points}` : h.points} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LoyaltyAdmin;
