import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import lamsLogo from '../assets/lams-logo.webp';

const TOKEN_STORAGE_KEY = 'lams_customer_token';

const TIER_STYLES = {
  silver: {
    badge: 'bg-slate-200 text-slate-800 border-slate-300',
    card: 'border-slate-300 bg-gradient-to-br from-slate-50 to-slate-100',
    accent: 'text-slate-700',
    label: 'Silver'
  },
  gold: {
    badge: 'bg-amber-100 text-amber-800 border-amber-300',
    card: 'border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50',
    accent: 'text-amber-700',
    label: 'Gold'
  },
  diamond: {
    badge: 'bg-cyan-100 text-cyan-800 border-cyan-300',
    card: 'border-cyan-300 bg-gradient-to-br from-cyan-50 to-sky-50',
    accent: 'text-cyan-700',
    label: 'Diamond'
  }
};

const STATUS_BADGE = {
  pending: 'bg-amber-100 text-amber-800',
  approved: 'bg-blue-100 text-blue-800',
  completed: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
  paid: 'bg-emerald-100 text-emerald-800',
  hold: 'bg-amber-100 text-amber-800',
  cancelled: 'bg-rose-100 text-rose-800'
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

const CustomerDashboard = () => {
  const navigate = useNavigate();
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Login states
  const [otpEnabled, setOtpEnabled] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');

  // Dashboard states
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [dashboardError, setDashboardError] = useState('');
  const [customer, setCustomer] = useState(null);
  const [summary, setSummary] = useState(null);
  const [purchases, setPurchases] = useState([]);
  const [redemptions, setRedemptions] = useState([]);
  const [rewardModels, setRewardModels] = useState([]);
  const [claimsOpen, setClaimsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('purchases');

  // Claim states
  const [cashPointsInput, setCashPointsInput] = useState('');
  const [cashNote, setCashNote] = useState('');
  const [redeemModal, setRedeemModal] = useState(null); // { claimType, packageTier, packageTitle, pointsToRedeem, cashAmount, note }
  const [redeemOtp, setRedeemOtp] = useState('');
  const [redeemStep, setRedeemStep] = useState('idle'); // 'sending' | 'ready' | 'confirming'
  const [redeemError, setRedeemError] = useState('');
  const [redeemSuccess, setRedeemSuccess] = useState('');

  useEffect(() => {
    fetch('/api/customer/config')
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.otpEnabled === 'boolean') setOtpEnabled(data.otpEnabled);
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const magicToken = params.get('t');
    if (magicToken) {
      fetch('/api/customer/magic-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: magicToken })
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'লিংক দিয়ে লগিন করা যায়নি।');
          try {
            localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
          } catch {
            // ignore
          }
          setToken(data.token);
          window.history.replaceState({}, '', window.location.pathname);
        })
        .catch((err) => {
          setAuthError(err.message);
        });
    }
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleLogout = useCallback(() => {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
    setToken('');
    setCustomer(null);
    setSummary(null);
    setPurchases([]);
    setRedemptions([]);
    setOtpSent(false);
    setOtpInput('');
  }, []);

  const fetchDashboard = useCallback(async (authToken) => {
    if (!authToken) return;
    setLoadingDashboard(true);
    setDashboardError('');
    try {
      const res = await fetch('/api/customer/dashboard', {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        handleLogout();
        setAuthError(data.error || 'সেশন মেয়াদ শেষ হয়েছে। আবার লগিন করুন।');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'ড্যাশবোর্ড লোড করা যায়নি।');
      setCustomer(data.customer);
      setSummary(data.summary);
      setPurchases(data.purchases || []);
      setRedemptions(data.redemptions || []);
      setRewardModels(data.rewardModels || []);
      setClaimsOpen(data.rewardClaimsOpen === true);
    } catch (err) {
      setDashboardError(err.message);
    } finally {
      setLoadingDashboard(false);
    }
  }, [handleLogout]);

  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => {
      void fetchDashboard(token);
    }, 0);
    return () => clearTimeout(timer);
  }, [token, fetchDashboard]);

  const handleSendLoginOtp = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthMessage('');
    setAuthLoading(true);
    try {
      if (!otpEnabled) {
        const res = await fetch('/api/customer/direct-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: phoneInput })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'লগিন করা যায়নি।');
        try {
          localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
        } catch {
          // ignore
        }
        setToken(data.token);
        return;
      }

      const res = await fetch('/api/customer/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneInput })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'OTP পাঠানো যায়নি।');
      setOtpSent(true);
      setCooldown(60);
      setAuthMessage(data.message || 'আপনার মোবাইলে OTP পাঠানো হয়েছে।');
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyLoginOtp = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/customer/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: phoneInput, otp: otpInput })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'OTP যাচাই ব্যর্থ হয়েছে।');
      try {
        localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
      } catch {
        // ignore
      }
      setToken(data.token);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const openRedeemWithOtp = async (payload) => {
    setRedeemSuccess('');
    setRedeemError('');
    setRedeemOtp('');
    setRedeemModal(payload);
    if (!otpEnabled) {
      setRedeemStep('ready');
      return;
    }
    setRedeemStep('sending');
    try {
      const res = await fetch('/api/customer/redeem/send-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          claimType: payload.claimType,
          packageTier: payload.packageTier,
          pointsToRedeem: payload.pointsToRedeem
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'রিডিম OTP পাঠানো যায়নি।');
      setRedeemStep('ready');
    } catch (err) {
      setRedeemError(err.message);
      setRedeemStep('ready');
    }
  };

  const handleConfirmRedeem = async (e) => {
    e.preventDefault();
    if (!redeemModal) return;
    setRedeemError('');
    setRedeemStep('confirming');
    try {
      const res = await fetch('/api/customer/redeem/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          otp: redeemOtp,
          claimType: redeemModal.claimType,
          packageTier: redeemModal.packageTier,
          pointsToRedeem: redeemModal.pointsToRedeem,
          note: redeemModal.note
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'ক্লেইম কনফার্ম করা যায়নি।');
      setRedeemModal(null);
      setCashPointsInput('');
      setCashNote('');
      setRedeemSuccess(data.message || 'আপনার ক্লেইম রিকোয়েস্ট সফলভাবে জমা হয়েছে!');
      await fetchDashboard(token);
    } catch (err) {
      setRedeemError(err.message);
      setRedeemStep('ready');
    }
  };

  // 1. Login View
  if (!token) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-[2rem] shadow-xl border border-slate-200/70 p-8 space-y-6">
          <div className="flex items-center justify-between">
            <img src={lamsLogo} alt="Lams Power" className="h-10 object-contain" />
            <button
              onClick={() => navigate('/')}
              className="text-xs font-bold text-slate-500 hover:text-slate-900 px-3 py-1.5 rounded-lg bg-slate-100"
            >
              ← হোমপেজ
            </button>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-[#ea3838] bg-red-50 px-3 py-1 rounded-full">
                Customer Loyalty Portal
              </span>
              {!otpEnabled && (
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full">
                  Testing Mode (OTP ছাড়া)
                </span>
              )}
            </div>
            <h1 className="text-2xl font-black text-slate-900 mt-3">কাস্টমার ড্যাশবোর্ড লগিন</h1>
            <p className="text-xs text-slate-500 font-medium mt-1">
              {otpEnabled
                ? 'আপনার পার্চেজ হিস্ট্রি, ইনভার্টার পয়েন্ট ও রিওয়ার্ড প্যাকেজ দেখতে মোবাইল নম্বর দিয়ে OTP ভেরিফাই করুন।'
                : 'টেস্টিং মোড: শুধু আপনার রেজিস্টার্ড মোবাইল নম্বর দিয়েই ড্যাশবোর্ডে প্রবেশ করতে পারবেন।'}
            </p>
          </div>

          {authError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {authError}
            </div>
          )}
          {authMessage && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
              {authMessage}
            </div>
          )}

          {!otpSent ? (
            <form onSubmit={handleSendLoginOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">মোবাইল নম্বর</label>
                <input
                  type="tel"
                  required
                  placeholder="01XXXXXXXXX"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  className="w-full px-4 py-3.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-slate-900 outline-none focus:border-[#ea3838] focus:ring-2 focus:ring-red-100"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3.5 rounded-xl bg-[#ea3838] hover:bg-red-700 text-white font-black text-sm shadow-lg shadow-red-500/20 transition-all disabled:opacity-60"
              >
                {authLoading
                  ? (otpEnabled ? 'OTP পাঠানো হচ্ছে...' : 'লগিন হচ্ছে...')
                  : (otpEnabled ? 'মোবাইলে OTP পাঠান' : 'ড্যাশবোর্ডে লগিন করুন')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyLoginOtp} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">৬ ডিজিটের OTP কোড</label>
                  <button
                    type="button"
                    onClick={() => { setOtpSent(false); setOtpInput(''); setAuthError(''); setAuthMessage(''); }}
                    className="text-[11px] font-bold text-[#ea3838] hover:underline"
                  >
                    নম্বর পরিবর্তন করুন
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  placeholder="------"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                  className="w-full px-4 py-3.5 rounded-xl bg-slate-50 border border-slate-200 font-black text-center tracking-[0.5em] text-xl text-slate-900 outline-none focus:border-[#ea3838]"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading || otpInput.length !== 6}
                className="w-full py-3.5 rounded-xl bg-slate-900 hover:bg-[#ea3838] text-white font-black text-sm shadow-lg transition-all disabled:opacity-60"
              >
                {authLoading ? 'যাচাই হচ্ছে...' : 'ভেরিফাই ও লগিন করুন'}
              </button>
              <button
                type="button"
                disabled={cooldown > 0 || authLoading}
                onClick={handleSendLoginOtp}
                className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs disabled:opacity-50"
              >
                {cooldown > 0 ? `পুনরায় OTP পাঠান (${cooldown}s)` : 'পুনরায় OTP পাঠান'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // 2. Dashboard View
  const ptsInputNum = Math.floor(Number(cashPointsInput) || 0);
  const estimatedCash = summary ? Number((ptsInputNum * summary.bdtPerPoint).toFixed(2)) : 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src={lamsLogo} alt="Lams Power" className="h-9 object-contain cursor-pointer" onClick={() => navigate('/')} />
            <div className="hidden sm:block border-l border-slate-200 pl-3">
              <p className="text-sm font-black text-slate-900">Customer Loyalty Dashboard</p>
              <p className="text-[11px] font-bold text-slate-500">
                {customer?.name || 'Customer'} • {customer?.phone || ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void fetchDashboard(token)}
              disabled={loadingDashboard}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
            >
              {loadingDashboard ? 'লোড হচ্ছে...' : 'রিফ্রেশ'}
            </button>
            <button
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-black"
            >
              লগআউট
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {dashboardError && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold">
            {dashboardError}
          </div>
        )}
        {redeemSuccess && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-bold">
            ✅ {redeemSuccess}
          </div>
        )}

        {loadingDashboard && !summary ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <div className="w-10 h-10 rounded-full border-4 border-slate-200 border-t-[#ea3838] animate-spin"></div>
            <p className="text-xs font-bold text-slate-500">আপনার তথ্য লোড হচ্ছে...</p>
          </div>
        ) : summary && (
          <>
            {/* Congratulation Banner */}
            {claimsOpen && summary.congratulationMessage && (
              <div className="p-5 rounded-3xl bg-gradient-to-r from-amber-500 via-orange-500 to-[#ea3838] text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest bg-white/20 px-2.5 py-1 rounded-full">
                    Tier Milestone Reached
                  </span>
                  <h2 className="text-lg font-black mt-2">🎉 {summary.congratulationMessage}</h2>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-bold text-white/80">বর্তমান লেভেল</p>
                  <p className="text-2xl font-black uppercase">{summary.currentTier}</p>
                </div>
              </div>
            )}

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm">
                <p className="text-xs font-bold text-slate-500">অবশিষ্ট পয়েন্ট</p>
                <p className="text-3xl font-black text-slate-900 mt-1">{summary.availablePoints} <span className="text-sm font-bold text-slate-400">pts</span></p>
                <p className="text-xs font-bold text-emerald-600 mt-2">
                  ক্যাশ মূল্য: ৳{summary.availableCashBdt.toLocaleString()} (১ পয়েন্ট = ৳{summary.bdtPerPoint})
                </p>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm">
                <p className="text-xs font-bold text-slate-500">ইনভার্টার থেকে মোট অর্জিত পয়েন্ট</p>
                <p className="text-3xl font-black text-[#ea3838] mt-1">{summary.totalEarnedPoints} <span className="text-sm font-bold text-slate-400">pts</span></p>
                <p className="text-xs font-bold text-slate-500 mt-2">
                  মোট ইনভার্টার: {summary.totalInverters} টি
                </p>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm">
                <p className="text-xs font-bold text-slate-500">{claimsOpen ? 'পরবর্তী রিওয়ার্ড টার্গেট' : 'রিওয়ার্ড ক্লেইম'}</p>
                {!claimsOpen ? <p className="text-sm font-bold text-slate-700 mt-2">১ জুলাই ২০২৭ থেকে চালু হবে।</p> : summary.nextTier ? (
                  <>
                    <p className="text-2xl font-black text-slate-900 mt-1">{summary.nextTier.title}</p>
                    <p className="text-xs font-bold text-amber-600 mt-2">
                      পৌঁছাতে আর {summary.nextTier.pointsRemaining} পয়েন্ট প্রয়োজন
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-2xl font-black text-cyan-700 mt-1">Diamond Completed</p>
                    <p className="text-xs font-bold text-emerald-600 mt-2">সর্বোচ্চ টার্গেট অর্জিত হয়েছে!</p>
                  </>
                )}
              </div>
            </div>

            <section className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm space-y-4">
              <h3 className="text-lg font-black text-slate-900">রিওয়ার্ড পয়েন্ট তালিকা</h3>
              <p className="text-sm font-medium text-slate-600">রিওয়ার্ড পয়েন্ট শুধুমাত্র ইনভার্টারের ক্ষেত্রে প্রযোজ্য। ইনভার্টারভেদে রিওয়ার্ড পয়েন্ট ভিন্ন। নিচে মডেলভিত্তিক রিওয়ার্ড পয়েন্ট তালিকা দেখুন।</p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {rewardModels.map(model => <div key={model.key} className="flex justify-between gap-3 p-3 text-sm">
                  <span className="font-bold text-slate-800">{model.name} {model.model}</span>
                  <span className="font-black text-emerald-700">{model.points} পয়েন্ট / পিস</span>
                </div>)}
                {!rewardModels.length && <p className="p-3 text-sm text-slate-500">ইনভার্টার তালিকা পাওয়া যায়নি।</p>}
              </div>
            </section>

            {claimsOpen && <>
            {/* Tier Progress & Reward Packages */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-black text-slate-900">রিওয়ার্ড প্যাকেজ টার্গেট (Silver → Gold → Diamond)</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    একটি প্যাকেজ পূর্ণ হলে পরবর্তী প্যাকেজের টার্গেট শুরু হয় এবং টার্গেট পূর্ণ হওয়া প্যাকেজ OTP দিয়ে ক্লেইম করা যায়।
                  </p>
                </div>
                <span className="text-xs font-black px-3 py-1.5 rounded-full bg-slate-100 text-slate-700">
                  অগ্রগতি: {summary.progressPercent}%
                </span>
              </div>

              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-slate-500 via-amber-500 to-[#ea3838] transition-all duration-500"
                  style={{ width: `${summary.progressPercent}%` }}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {summary.tiers.map((tier) => {
                  const style = TIER_STYLES[tier.tier] || TIER_STYLES.silver;
                  return (
                    <div key={tier.tier} className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${style.card}`}>
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] font-black uppercase px-2.5 py-0.5 rounded-full border ${style.badge}`}>
                            {style.label}
                          </span>
                          <span className="text-xs font-black text-slate-700">{tier.targetPoints} পয়েন্ট</span>
                        </div>
                        <h4 className={`text-base font-black mt-3 ${style.accent}`}>{tier.title}</h4>
                        <p className="text-xs text-slate-600 mt-1">{tier.description}</p>
                      </div>

                      <div>
                        {tier.claimed ? (
                          <div className="w-full py-2.5 px-3 rounded-xl bg-white/80 border border-slate-200 text-center text-xs font-black text-emerald-700">
                            ক্লেইম করা হয়েছে ({tier.claimStatus || 'pending'})
                          </div>
                        ) : tier.unlocked ? (
                          <button
                            onClick={() => openRedeemWithOtp({
                              claimType: 'package',
                              packageTier: tier.tier,
                              packageTitle: tier.title,
                              pointsToRedeem: 0,
                              cashAmount: 0,
                              note: ''
                            })}
                            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-[#ea3838] text-white text-xs font-black transition-all shadow-sm"
                          >
                            🎁 প্যাকেজ ক্লেইম করুন (OTP)
                          </button>
                        ) : (
                          <div className="w-full py-2.5 px-3 rounded-xl bg-white/70 border border-slate-200/80 text-center text-xs font-bold text-slate-500">
                            আরও {tier.pointsRemaining} পয়েন্ট বাকি
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Cash Claim Section */}
            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-black text-slate-900">পয়েন্টের টাকা (Cash) ক্লেইম করুন</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    আপনার অবশিষ্ট {summary.availablePoints} পয়েন্ট = ৳{summary.availableCashBdt.toLocaleString()}। সর্বনিম্ন {summary.minCashRedeemPoints} পয়েন্ট হলে ক্লেইম করা যাবে।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCashPointsInput(String(summary.availablePoints))}
                  disabled={summary.availablePoints < summary.minCashRedeemPoints}
                  className="text-xs font-black text-[#ea3838] bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-xl disabled:opacity-40"
                >
                  সব পয়েন্ট ({summary.availablePoints}) সিলেক্ট করুন
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">কত পয়েন্ট রিডিম করবেন?</label>
                  <input
                    type="number"
                    min={summary.minCashRedeemPoints}
                    max={summary.availablePoints}
                    placeholder={`কমপক্ষে ${summary.minCashRedeemPoints}`}
                    value={cashPointsInput}
                    onChange={(e) => setCashPointsInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm outline-none focus:border-[#ea3838]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">নোট (বিকাশ/নগদ/অ্যাডজাস্টমেন্ট)</label>
                  <input
                    type="text"
                    placeholder="যেমন: bKash 017... বা পরবর্তী বিলে অ্যাডজাস্ট"
                    value={cashNote}
                    onChange={(e) => setCashNote(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold text-sm outline-none focus:border-[#ea3838]"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={ptsInputNum < summary.minCashRedeemPoints || ptsInputNum > summary.availablePoints}
                    onClick={() => openRedeemWithOtp({
                      claimType: 'cash',
                      packageTier: null,
                      packageTitle: null,
                      pointsToRedeem: ptsInputNum,
                      cashAmount: estimatedCash,
                      note: cashNote
                    })}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#ea3838] hover:bg-red-700 text-white font-black text-sm transition-all disabled:opacity-40"
                  >
                    ৳{estimatedCash.toLocaleString()} ক্লেইম করুন (OTP)
                  </button>
                </div>
              </div>
            </div>

            </>}
            {/* Purchase History & Claim History Tabs */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="flex border-b border-slate-200 px-6 pt-4 gap-4">
                <button
                  onClick={() => setActiveTab('purchases')}
                  className={`pb-3 text-sm font-black border-b-2 transition-all ${
                    activeTab === 'purchases' ? 'border-[#ea3838] text-[#ea3838]' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  পার্চেজ হিস্ট্রি ({purchases.length})
                </button>
                {claimsOpen && <button
                  onClick={() => setActiveTab('claims')}
                  className={`pb-3 text-sm font-black border-b-2 transition-all ${
                    activeTab === 'claims' ? 'border-[#ea3838] text-[#ea3838]' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  ক্লেইম / রিডিম হিস্ট্রি ({redemptions.length})
                </button>}
              </div>

              <div className="p-6">
                {activeTab === 'purchases' || !claimsOpen ? (
                  purchases.length === 0 ? (
                    <p className="text-center text-sm font-bold text-slate-400 py-8">কোনো পার্চেজ হিস্ট্রি পাওয়া যায়নি।</p>
                  ) : (
                    <div className="space-y-4">
                      {purchases.map((p) => (
                        <div key={p.id} className="rounded-2xl border border-slate-200 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className="text-sm font-black text-slate-900">
                                {p.billNo ? `বিল #${p.billNo}` : `চালান #${p.chalanNo}`}
                              </span>
                              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${STATUS_BADGE[String(p.status).toLowerCase()] || 'bg-slate-100 text-slate-700'}`}>
                                {p.status}
                              </span>
                              <span className="text-xs font-bold text-slate-400">{formatDate(p.createdAt)}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              {p.pointsEarned > 0 && (
                                <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                                  +{p.pointsEarned} পয়েন্ট
                                </span>
                              )}
                              <span className="text-sm font-black text-slate-900">৳{p.totalAmount.toLocaleString()}</span>
                            </div>
                          </div>

                          <div className="divide-y divide-slate-100 bg-slate-50 rounded-xl px-3">
                            {p.items.map((item) => (
                              <div key={item.id} className="py-2 flex items-center justify-between text-xs">
                                <div>
                                  <span className="font-bold text-slate-800">{item.productName} {item.model}</span>
                                  <span className="text-slate-500 ml-2">× {item.quantity}</span>
                                  {item.isReplace && (
                                    <span className="ml-2 text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">Replace</span>
                                  )}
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
                  redemptions.length === 0 ? (
                    <p className="text-center text-sm font-bold text-slate-400 py-8">এখনো কোনো পয়েন্ট বা প্যাকেজ ক্লেইম করা হয়নি।</p>
                  ) : (
                    <div className="space-y-3">
                      {redemptions.map((r) => (
                        <div key={r.id} className="rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-black text-slate-900">
                                {r.claim_type === 'cash' ? `ক্যাশ ক্লেইম (৳${Number(r.cash_amount).toLocaleString()})` : r.package_title}
                              </span>
                              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${STATUS_BADGE[r.status] || 'bg-slate-100 text-slate-700'}`}>
                                {r.status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              {formatDate(r.created_at)}
                              {r.points_used > 0 ? ` • ব্যবহৃত পয়েন্ট: ${r.points_used}` : ''}
                              {r.note ? ` • নোট: ${r.note}` : ''}
                            </p>
                            {r.admin_note && (
                              <p className="text-xs font-bold text-blue-700 mt-1">অ্যাডমিন নোট: {r.admin_note}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          </>
        )}
      </main>

      {/* OTP Verification Modal for Redemption */}
      {claimsOpen && redeemModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900">ক্লেইম কনফার্মেশন (OTP)</h3>
              <button
                onClick={() => setRedeemModal(null)}
                className="text-slate-400 hover:text-slate-800 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">
              {redeemModal.claimType === 'cash'
                ? `আপনি ${redeemModal.pointsToRedeem} পয়েন্টের বিনিময়ে ৳${redeemModal.cashAmount.toLocaleString()} ক্লেইম করছেন।`
                : `আপনি "${redeemModal.packageTitle}" প্যাকেজটি ক্লেইম করছেন।`}
            </div>

            {redeemError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {redeemError}
              </div>
            )}

            {redeemStep === 'sending' ? (
              <p className="text-center text-xs font-bold text-slate-500 py-4">আপনার মোবাইলে OTP পাঠানো হচ্ছে...</p>
            ) : (
              <form onSubmit={handleConfirmRedeem} className="space-y-4">
                {otpEnabled ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      {customer?.phone} নম্বরে পাঠানো ৬ ডিজিটের OTP দিন
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="------"
                      value={redeemOtp}
                      onChange={(e) => setRedeemOtp(e.target.value.replace(/\D/g, ''))}
                      className="w-full px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 font-black text-center tracking-[0.5em] text-xl outline-none focus:border-[#ea3838]"
                    />
                  </div>
                ) : (
                  <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 p-3 rounded-xl">
                    টেস্টিং মোড চালু থাকায় এই মুহূর্তে OTP ছাড়াই ক্লেইম কনফার্ম করা যাবে।
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRedeemModal(null)}
                    className="flex-1 py-3 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={redeemStep === 'confirming' || (otpEnabled && redeemOtp.length !== 6)}
                    className="flex-1 py-3 rounded-xl bg-[#ea3838] hover:bg-red-700 text-white font-black text-xs disabled:opacity-50"
                  >
                    {redeemStep === 'confirming' ? 'সাবমিট হচ্ছে...' : 'কনফার্ম করুন'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerDashboard;
