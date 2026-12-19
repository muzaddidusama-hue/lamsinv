import React, { useState, useEffect, useCallback } from 'react';
import { adminApiFetch } from '../utils/adminApi';

const STATUS_BADGE = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-800',
  completed: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800'
};

const LoyaltyAdmin = () => {
  const [activeTab, setActiveTab] = useState('claims');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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
    order_sms_enabled: true
  });

  const [redemptions, setRedemptions] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [updatingId, setUpdatingId] = useState('');
  const [adminNotes, setAdminNotes] = useState({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [settingsRes, claimsRes] = await Promise.all([
        adminApiFetch('/loyalty/settings'),
        adminApiFetch(`/loyalty/redemptions${statusFilter ? `?status=${statusFilter}` : ''}`)
      ]);
      if (settingsRes.settings) setSettings(settingsRes.settings);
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#ea3838] bg-red-50 px-3 py-1 rounded-full">
            Customer Loyalty & OTP
          </span>
          <h1 className="text-2xl font-black text-slate-900 mt-2">কাস্টমার পয়েন্ট ও রিওয়ার্ড ম্যানেজমেন্ট</h1>
          <p className="text-xs text-slate-500 font-medium">
            ইনভার্টার পয়েন্ট, ক্যাশ রেট, Silver/Gold/Diamond প্যাকেজ ও কাস্টমার ক্লেইম রিকোয়েস্ট এখান থেকে নিয়ন্ত্রণ করুন।
          </p>
        </div>

        <div className="flex gap-2">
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
              প্রতি অর্ডার/বিল আপডেটে কাস্টমারের মোবাইলে অটোমেটিক SMS পাঠাও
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
    </div>
  );
};

export default LoyaltyAdmin;
