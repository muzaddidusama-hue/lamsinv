import React, { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { printChallan } from '../utils/printChalan';
import { printBill } from '../utils/printBill';
import { downloadPDF } from '../utils/pdfGenerator';
import { getSmsSkipReason, notifyOrderUpdateSms } from '../utils/orderSmsNotifier';
import { adminApiFetch } from '../utils/adminApi';

const BillManager = () => {
  const location = useLocation();
  const date = new Date();
  const currentMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [activeTab, setActiveTab] = useState(location.state?.tab || 'bills'); // 'bills' বা 'chalans'
  const [searchQuery, setSearchQuery] = useState(location.state?.searchQuery || ''); // স্মার্ট সার্চের জন্য
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  
  // ভিউ এবং এডিট মডালের স্টেট
  const [viewRecord, setViewRecord] = useState(null);
  const [viewItems, setViewItems] = useState([]);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [resendingSmsId, setResendingSmsId] = useState(null);
  const [resendNotice, setResendNotice] = useState(null);

  async function handleResendSms(record) {
    const ref = record.bill_no || record.chalan_no || record.id;
    if (!window.confirm(`বিল #${ref} এর SMS আবার পাঠাবেন? আগের SMS পৌঁছে থাকলে এটি দ্বিতীয়বার যাবে। বর্তমান SMS রাউটিং সেটিংস ও সেভ করা পণ্যের নাম ব্যবহার হবে।`)) return;
    setResendingSmsId(record.id);
    setResendNotice(null);
    try {
      const result = await adminApiFetch('/loyalty/notify-order', {
        method: 'POST',
        body: JSON.stringify({ chalanId: record.id, manualResend: true })
      });
      setResendNotice(result.skipped
        ? { error: true, text: `বিল #${ref} — ${getSmsSkipReason(result.reason)}` }
        : { error: false, text: `বিল #${ref} — SMS প্রোভাইডার গ্রহণ করেছে।` });
    } catch (error) {
      setResendNotice({ error: true, text: `বিল #${ref} — ${error.code ? error.message : 'ফলাফল নিশ্চিত করা যায়নি। আবার পাঠানোর আগে ডেলিভারি যাচাই করুন।'}` });
    } finally {
      setResendingSmsId(null);
    }
  }

  const getRecordDay = (record) => record.created_at
    ? new Date(record.created_at).toLocaleDateString('en-CA')
    : '';
  const getRecordNumber = (record, tab) => {
    const number = tab === 'bills' ? record.bill_no : record.chalan_no;
    const digitGroups = String(number || '').match(/\d+/g);
    return Number(digitGroups?.[digitGroups.length - 1] || 0);
  };

  const fetchAllRecords = useCallback(async (queryOverride) => {
    setLoading(true);
    try {
      const activeQuery = typeof queryOverride === 'string' ? queryOverride : searchQuery;
      let queryBuilder = supabase
        .from('chalans')
        .select(`
          *,
          customers(name, phone, address),
          chalan_items(quantity, is_replace, products(name, model))
        `);

      if (activeQuery.trim()) {
        queryBuilder = queryBuilder.order('created_at', { ascending: false }).limit(1000);
      } else {
        const [year, month] = selectedMonth.split('-');
        const firstDay = new Date(year, month - 1, 1).toISOString();
        const lastDay = new Date(year, month, 0, 23, 59, 59).toISOString();
        queryBuilder = queryBuilder
          .gte('created_at', firstDay)
          .lte('created_at', lastDay)
          .order('created_at', { ascending: false });
      }

      const { data, error } = await queryBuilder;
      if (error) throw error;
      setRecords(data || []);
    } catch (error) {
      console.error('Error fetching records:', error);
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedMonth]);

  useEffect(() => {
    if (location.state?.searchQuery) {
      Promise.resolve().then(() => fetchAllRecords(location.state.searchQuery));
    } else if (!searchQuery.trim()) {
      Promise.resolve().then(() => fetchAllRecords());
    }
  }, [location.state?.searchQuery, selectedMonth, searchQuery, fetchAllRecords]);

  useEffect(() => {
    const chalansChannel = supabase
      .channel('bill-manager-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chalans' },
        () => {
          fetchAllRecords();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(chalansChannel);
    };
  }, [fetchAllRecords]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchAllRecords();
  };

  // কাস্টমার ডাটা বের করার হেল্পার
  const getCustomerData = (record) => {
    if (!record) return { name: 'Walk-in', phone: '', address: '' };
    const isInHouse = record.is_in_house === true || String(record.is_in_house).toLowerCase() === 'true';
    return {
      name: isInHouse ? `Transfer: ${record.house} to ${record.transfer_to}` : (record.customer_name || record.customers?.name || 'Walk-in'),
      phone: record.phone || record.customers?.phone || '',
      address: record.address || record.customers?.address || ''
    };
  };

  const checkIsTransfer = (val) => {
    return val === true || String(val).toLowerCase() === 'true';
  };

  // প্রোডাক্ট সামারি তৈরি করার হেল্পার
  const getProductSummary = (items, noTruncate = false) => {
    if (!items || items.length === 0) return 'No items';
    const summary = items.map(i => {
      const brandName = i.products?.name || '';
      const modelName = i.products?.model && i.products.model.toUpperCase() !== 'N/A' ? i.products.model : '';
      const fullName = `${brandName} ${modelName}`.trim();
      return `${fullName} (${i.quantity})`;
    }).join(', ');
    if (noTruncate) return summary;
    return summary.length > 60 ? summary.substring(0, 60) + '...' : summary;
  };

  // বিল/চালান প্রিন্ট ভিউ লোড করা
  const openViewModal = async (record) => {
    setViewRecord(record);
    try {
      const { data } = await supabase
        .from('chalan_items')
        .select(`*, products(*)`)
        .eq('chalan_id', record.id);
      setViewItems(data || []);
    } catch (error) {
      console.error(error);
    }
  };

  // এডিট মডাল ওপেন করা
  const openEditModal = (record) => {
    setEditForm({
      id: record.id,
      chalan_no: record.chalan_no || '',
      bill_no: record.bill_no || '',
      status: record.status || 'hold',
      original_status: record.status || 'hold',
      total_amount: record.total_amount || 0,
      payment_method: record.payment_method || '',
      created_at: record.created_at ? record.created_at.split('T')[0] : ''
    });
    setIsEditModalOpen(true);
  };

  // এডিট সেভ করার লজিক
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      const { error } = await supabase
        .from('chalans')
        .update({
          chalan_no: (editForm.chalan_no || '').trim() || null,
          bill_no: (editForm.bill_no || '').trim() || null,
          status: editForm.status,
          total_amount: editForm.total_amount,
          payment_method: (editForm.payment_method || '').trim() || null,
          created_at: new Date(editForm.created_at).toISOString() 
        })
        .eq('id', editForm.id);

      if (error) throw error;
      if (['paid', 'completed'].includes(String(editForm.status || '').toLowerCase()) &&
          !['paid', 'completed'].includes(String(editForm.original_status || '').toLowerCase())) {
        notifyOrderUpdateSms(editForm.id, [], editForm.bill_no || editForm.chalan_no);
      }
      
      alert('✅ আপডেট সফল হয়েছে!');
      setIsEditModalOpen(false);
      fetchAllRecords(); 
    } catch (error) {
      alert('আপডেট করতে সমস্যা হয়েছে!');
      console.error(error);
    }
    setSavingEdit(false);
  };

  const handleDownload = () => {
    const printItems = viewItems.map(item => ({ ...item.products, is_replace: item.is_replace, quantity: item.quantity, total_price: item.total_price, unit_price: item.unit_price }));
    downloadPDF(viewRecord, getCustomerData(viewRecord), printItems, activeTab === 'bills' ? 'Bill' : 'Challan');
  };

  // 🔴 রেকর্ডগুলোকে দুই ভাগে ভাগ করা
  const bills = records.filter(r => r.status === 'paid' || r.bill_no);
  const chalans = records.filter(r => r.chalan_no);
  
  // 🔴 স্মার্ট লাইভ সার্চ ফিল্টারিং লজিক (উক্ত মাসের মধ্যে)
  let displayRecords = activeTab === 'bills' ? bills : chalans;

  displayRecords = [...displayRecords].sort((a, b) => {
    const dateOrder = getRecordDay(b).localeCompare(getRecordDay(a));
    if (dateOrder) return dateOrder;
    const numberOrder = getRecordNumber(b, activeTab) - getRecordNumber(a, activeTab);
    return numberOrder || String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
  
  if (searchQuery.trim()) {
    const query = searchQuery.toLowerCase().trim();
    displayRecords = displayRecords.filter(record => {
      const billNo = (record.bill_no || '').toLowerCase();
      const chalanNo = (record.chalan_no || '').toLowerCase();
      const customerName = (record.customer_name || record.customers?.name || '').toLowerCase();
      const customerPhone = (record.phone || record.customers?.phone || '').toLowerCase();

      return (
        billNo.includes(query) ||
        chalanNo.includes(query) ||
        customerName.includes(query) ||
        customerPhone.includes(query)
      );
    });
  }

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 pb-12 p-4" style={{ fontFamily: "'Hind Siliguri', 'Inter', sans-serif" }}>
      
      {/* 🔍 টপ বার ও স্মার্ট সার্চ (Month Filter সহ) */}
      <div className="bg-white p-6 rounded-3xl border shadow-sm flex flex-col lg:flex-row justify-between items-center gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-800">📋 বিল ও চালানের তালিকা</h2>
          <p className="text-xs font-bold text-slate-400">নির্দিষ্ট মাসের রেকর্ড ফিল্টার করে দেখুন</p>
        </div>
        <div className="flex flex-col md:flex-row gap-3 w-full lg:w-auto">
          <input 
            type="month" 
            value={selectedMonth} 
            onChange={(e) => setSelectedMonth(e.target.value)} 
            className="h-12 px-4 bg-blue-50 text-blue-700 border border-blue-100 rounded-xl font-black outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          />
          <form onSubmit={handleSearchSubmit} className="flex gap-2 w-full md:w-auto">
            <input 
              type="text" 
              value={searchQuery} 
              onChange={(e) => setSearchQuery(e.target.value)} 
              placeholder="নাম, মোবাইল বা বিল/চালান নং..." 
              className="w-full md:w-64 h-12 px-4 bg-slate-50 border rounded-xl font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-xs" 
            />
            <button type="submit" className="h-12 px-6 bg-slate-900 text-white rounded-xl font-bold hover:bg-blue-600 transition-colors">সার্চ</button>
          </form>
        </div>
      </div>

      {/* 🔴 ট্যাব সিলেকশন */}
      <div className="flex gap-4">
        <button 
          onClick={() => { setActiveTab('bills'); setSearchQuery(''); }} 
          className={`flex-1 md:flex-none px-8 py-4 rounded-2xl font-black text-sm transition-all flex items-center justify-center gap-2 ${activeTab === 'bills' ? 'bg-green-600 text-white shadow-lg shadow-green-600/30' : 'bg-white text-slate-600 border hover:bg-slate-50'}`}
        >
          🧾 বিলের তালিকা <span className="bg-white/20 px-2 py-0.5 rounded-full text-xs">{bills.length}</span>
        </button>
        <button 
          onClick={() => { setActiveTab('chalans'); setSearchQuery(''); }} 
          className={`flex-1 md:flex-none px-8 py-4 rounded-2xl font-black text-sm transition-all flex items-center justify-center gap-2 ${activeTab === 'chalans' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30' : 'bg-white text-slate-600 border hover:bg-slate-50'}`}
        >
          📦 চালানের তালিকা <span className="bg-white/20 px-2 py-0.5 rounded-full text-xs">{chalans.length}</span>
        </button>
      </div>

      {resendNotice && <div role={resendNotice.error ? 'alert' : 'status'} className={`mb-3 flex items-start justify-between gap-3 rounded-xl p-3 text-sm font-bold ${resendNotice.error ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
        <span>{resendNotice.text}</span>
        <button type="button" onClick={() => setResendNotice(null)} aria-label="বার্তা বন্ধ করুন">×</button>
      </div>}
      {/* 📋 মেইন ডাটা টেবিল */}
      <div className="bg-white border rounded-[2rem] shadow-sm overflow-hidden animate-in fade-in duration-300">
        <div className="overflow-x-auto custom-scrollbar min-h-[400px]">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className={`border-b text-[10px] font-black tracking-wider uppercase ${activeTab === 'bills' ? 'bg-green-50 text-green-700' : 'bg-blue-50 text-blue-700'}`}>
              <tr>
                <th className="p-4 pl-6">তারিখ</th>
                <th className="p-4">{activeTab === 'bills' ? 'বিল নাম্বার' : 'চালান নাম্বার'}</th>
                <th className="p-4">কাস্টমার</th>
                <th className="p-4 w-1/3">প্রোডাক্ট বিবরণ</th>
                <th className="p-4 text-right">মোট টাকা</th>
                <th className="p-4 text-center pr-6">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {loading ? (
                <tr><td colSpan="6" className="p-10 text-center text-slate-400 font-bold animate-pulse">ডাটা লোড হচ্ছে...</td></tr>
              ) : displayRecords.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-10 text-center text-slate-400 font-bold italic">
                    {searchQuery ? 'সার্চ করা তথ্যের কোনো রেকর্ড পাওয়া যায়নি' : `এই মাসে কোনো ${activeTab === 'bills' ? 'বিল' : 'চালান'} পাওয়া যায়নি`}
                  </td>
                </tr>
              ) : (
                displayRecords.map((record) => (
                  <tr key={record.id} className="hover:bg-slate-50 transition-colors group">
                    <td className="p-4 pl-6 text-xs font-bold text-slate-500">
                      {new Date(record.created_at).toLocaleDateString('en-GB')}
                    </td>
                    <td className="p-4 font-black text-slate-900">
                      {activeTab === 'bills' ? record.bill_no : record.chalan_no}
                      {activeTab === 'bills' && record.chalan_no && <span className="block text-[9px] text-slate-400 font-normal uppercase mt-0.5">Ref: {record.chalan_no}</span>}
                      {record.status === 'cancelled' && <span className="ml-2 text-[8px] bg-red-100 text-red-600 px-2 py-0.5 rounded-full uppercase font-bold">Cancelled</span>}
                    </td>
                    <td className="p-4 font-bold">
                      {getCustomerData(record).name}
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-[10px] text-slate-400 font-mono">{getCustomerData(record).phone}</span>
                        {/* 🔴 আপডেট: হাউজের নাম শো করার জন্য ব্যাজ যুক্ত করা হয়েছে */}
                        <span className={`text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wider ${record.house === 'Showroom' ? 'bg-purple-100 text-purple-600' : 'bg-blue-100 text-blue-600'}`}>
                          {record.house === 'Showroom' ? 'Showroom' : 'HO'}
                        </span>
                      </div>
                    </td>
                    <td className="p-4 text-xs text-slate-500 truncate max-w-[200px]" title={getProductSummary(record.chalan_items, true)}>
                      {getProductSummary(record.chalan_items)}
                    </td>
                    <td className="p-4 text-right font-black text-slate-900">
                      {checkIsTransfer(record.is_in_house) ? (
                        <span className="text-slate-400 font-semibold text-xs uppercase">Transfer</span>
                      ) : (
                        `${record.total_amount} ৳`
                      )}
                    </td>
                    <td className="p-4 text-center pr-6 space-x-2">
                      <button onClick={() => openViewModal(record)} className="px-3 py-1.5 bg-blue-50 text-blue-600 rounded-lg text-xs font-bold hover:bg-blue-600 hover:text-white transition-colors">
                        ভিউ
                      </button>
                      <button onClick={() => openEditModal(record)} className="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-xs font-bold hover:bg-slate-900 hover:text-white transition-colors">
                        এডিট
                      </button>
                      {['paid', 'completed'].includes(String(record.status).toLowerCase()) && !checkIsTransfer(record.is_in_house) && Number(record.total_amount) > 0 &&
                        <button type="button" disabled={resendingSmsId !== null} onClick={() => handleResendSms(record)} className="px-3 py-1.5 bg-amber-50 text-amber-700 rounded-lg text-xs font-bold hover:bg-amber-600 hover:text-white disabled:opacity-50">
                          {resendingSmsId === record.id ? 'পাঠানো হচ্ছে...' : 'SMS রিসেন্ড'}
                        </button>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ✏️ এডিট মডাল (Invoice Metadata Edit) */}
      {isEditModalOpen && editForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-[2rem] p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-6 border-b pb-4">
              <h3 className="text-lg font-black text-slate-800">রেকর্ড এডিট করুন</h3>
              <button onClick={() => setIsEditModalOpen(false)} className="w-8 h-8 bg-slate-100 rounded-full hover:bg-red-500 hover:text-white font-bold">✕</button>
            </div>
            
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase">তারিখ (Date)</label>
                <input type="date" value={editForm.created_at} onChange={e => setEditForm({...editForm, created_at: e.target.value})} className="w-full p-3 border rounded-xl font-bold bg-slate-50" required />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase">চালান নাম্বার</label>
                  <input type="text" value={editForm.chalan_no} onChange={e => setEditForm({...editForm, chalan_no: e.target.value})} className="w-full p-3 border rounded-xl font-bold bg-slate-50 uppercase" />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase">বিল নাম্বার</label>
                  <input type="text" value={editForm.bill_no} onChange={e => setEditForm({...editForm, bill_no: e.target.value})} className="w-full p-3 border rounded-xl font-bold bg-slate-50 uppercase" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase">স্ট্যাটাস</label>
                  <select value={editForm.status} onChange={e => setEditForm({...editForm, status: e.target.value})} className="w-full p-3 border rounded-xl font-bold bg-slate-50">
                    <option value="hold">Hold (Chalan)</option>
                    <option value="paid">Paid (Bill)</option>
                    <option value="completed">Completed (Transfer)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase">পেমেন্ট মেথড</label>
                  <select value={editForm.payment_method} onChange={e => setEditForm({...editForm, payment_method: e.target.value})} className="w-full p-3 border rounded-xl font-bold bg-slate-50">
                    <option value="">N/A</option>
                    <option value="Cash">Cash</option>
                    <option value="bKash">bKash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase">মোট টাকা (Total Amount)</label>
                <input type="number" value={editForm.total_amount} onChange={e => setEditForm({...editForm, total_amount: e.target.value})} className="w-full p-3 border rounded-xl font-black bg-slate-50 text-blue-600" required />
              </div>

              <div className="pt-4 flex gap-3">
                <button type="button" onClick={() => setIsEditModalOpen(false)} className="flex-1 p-4 rounded-xl font-bold bg-slate-100 text-slate-600">ক্যান্সেল</button>
                <button type="submit" disabled={savingEdit} className="flex-1 p-4 rounded-xl font-black bg-blue-600 hover:bg-blue-700 text-white shadow-lg disabled:opacity-50">
                  {savingEdit ? 'সেভ হচ্ছে...' : 'সেভ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🖨️ ভিউ ও প্রিন্ট মডাল */}
      {viewRecord && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4">
          <div className="bg-white p-8 rounded-[2.5rem] border shadow-2xl animate-in zoom-in-95 w-full max-w-4xl max-h-[90vh] flex flex-col">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b pb-6 mb-6 gap-4">
              <div>
                <span className={`text-[10px] font-black px-3 py-1 rounded-md uppercase ${viewRecord.status === 'cancelled' ? 'bg-red-100 text-red-700' : activeTab === 'bills' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>
                  {viewRecord.status === 'cancelled' ? 'CANCELLED DOCUMENT' : activeTab === 'bills' ? 'BILL DOCUMENT' : 'CHALAN DOCUMENT'}
                </span>
                <h2 className="text-2xl font-black text-slate-900 uppercase mt-2">NO: {activeTab === 'bills' ? viewRecord.bill_no : viewRecord.chalan_no}</h2>
                {activeTab === 'bills' && viewRecord.chalan_no && <p className="text-sm font-bold text-slate-400">Ref Challan: {viewRecord.chalan_no}</p>}
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={() => {
                    const pItems = viewItems.map(i => ({...i.products, is_replace: i.is_replace, quantity: i.quantity, total_price: i.total_price, unit_price: i.unit_price}));
                    activeTab === 'bills' ? printBill(viewRecord, getCustomerData(viewRecord), pItems) : printChallan(viewRecord, getCustomerData(viewRecord), pItems);
                  }} 
                  className="bg-slate-900 text-white px-6 py-3 rounded-xl font-bold shadow-lg"
                >
                  🖨️ প্রিন্ট
                </button>
                <button onClick={handleDownload} className="bg-blue-600 text-white px-6 py-3 rounded-xl font-bold shadow-lg">📥 PDF</button>
                <button onClick={() => setViewRecord(null)} className="w-12 h-12 bg-red-50 text-red-500 rounded-xl hover:bg-red-500 hover:text-white font-black flex items-center justify-center transition-colors">✕</button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
                <div>
                  <p className="text-[10px] font-black text-slate-300 uppercase tracking-widest mb-1">Customer Info</p>
                  <p className="font-bold text-slate-800 text-lg">{getCustomerData(viewRecord).name}</p>
                  <p className="text-sm text-slate-400 italic">📍 {getCustomerData(viewRecord).address || 'No Address'}</p>
                </div>
                <div className="md:text-right">
                  {viewRecord.status === 'paid' && (
                    <>
                      <p className="text-[10px] font-black text-slate-300 uppercase tracking-widest mb-1">Paid Via</p>
                      <p className="font-bold text-slate-800 text-lg">{viewRecord.payment_method || 'N/A'}</p>
                    </>
                  )}
                  <p className="text-[10px] font-black text-slate-300 uppercase tracking-widest mt-3 mb-1">Date</p>
                  <p className="font-bold text-slate-600">{new Date(viewRecord.created_at).toLocaleDateString('en-GB')}</p>
                </div>
              </div>
              <table className="w-full text-left mb-6">
                <thead className="text-[10px] uppercase font-black text-slate-400 border-b">
                  <tr>
                    <th className="pb-4">Product Details</th>
                    <th className="pb-4 text-center">Qty</th>
                    {!checkIsTransfer(viewRecord.is_in_house) && <th className="pb-4 text-right">Price</th>}
                    {!checkIsTransfer(viewRecord.is_in_house) && <th className="pb-4 text-right pr-0">Total</th>}
                  </tr>
                </thead>
                <tbody>
                  {viewItems.map((item, idx) => (
                    <tr key={idx} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="py-4 font-bold">{item.products?.name} <br/><span className="text-xs text-slate-400">{item.products?.model}</span></td>
                      <td className="text-center font-black">{item.quantity}</td>
                      {!checkIsTransfer(viewRecord.is_in_house) && <td className="text-right font-medium">{item.unit_price} ৳</td>}
                      {!checkIsTransfer(viewRecord.is_in_house) && <td className="text-right font-black pr-0">{item.total_price} ৳</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={checkIsTransfer(viewRecord.is_in_house) ? "1" : "3"} className="pt-6 text-right font-black text-slate-400 uppercase">
                      {checkIsTransfer(viewRecord.is_in_house) ? "Total Qty" : "Grand Total"}
                    </td>
                    <td className={checkIsTransfer(viewRecord.is_in_house) ? "pt-6 text-center text-3xl font-black text-blue-600 pr-0" : "pt-6 text-right text-3xl font-black text-blue-600 pr-0"}>
                      {checkIsTransfer(viewRecord.is_in_house) ? (
                        viewItems.reduce((acc, itm) => acc + itm.quantity, 0)
                      ) : (
                        `${viewRecord.total_amount} ৳`
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BillManager;
