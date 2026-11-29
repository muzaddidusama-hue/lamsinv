import React, { useState, useEffect } from 'react';
import { supabase } from '../supabaseClient';
import './StockManagement.css';

const getTodayFormatted = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const StockManagement = () => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  
  const [activeHouse, setActiveHouse] = useState('Head Office'); 
  
  const [updateModal, setUpdateModal] = useState(false);
  const [modalType, setModalType] = useState('stock'); 
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [newValue, setNewValue] = useState('');
  const [purchaseSource, setPurchaseSource] = useState('Import');
  const [customSource, setCustomSource] = useState('');
  const [reduceReason, setReduceReason] = useState('');
  const [manualDate, setManualDate] = useState(getTodayFormatted());
  
  // 🔴 নতুন: মডালের সার্চেবল ড্রপডাউনের স্টেট
  const [modalProductSearchText, setModalProductSearchText] = useState('');
  const [showModalProductDropdown, setShowModalProductDropdown] = useState(false);

  useEffect(() => {
    let active = true;
    const fetchProducts = async () => {
      setLoading(true);
      const { data, error } = await supabase.from('products').select('*');
      if (active && !error && data) {
        const sortedData = data.sort((a, b) => {
          const nameA = (a.name || '').toLowerCase();
          const nameB = (b.name || '').toLowerCase();
          if (nameA < nameB) return -1;
          if (nameA > nameB) return 1;
          return (a.model || '').toLowerCase().localeCompare((b.model || '').toLowerCase(), undefined, { numeric: true });
        });
        setProducts(sortedData);
      }
      if (active) setLoading(false);
    };
    void fetchProducts();

    const productsChannel = supabase
      .channel('stock-products-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products' },
        () => {
          fetchProducts();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(productsChannel);
    };
  }, []);

  const toggleAvailability = async (product) => {
    const newStatus = product.availability === 'in stock' ? 'out of stock' : 'in stock';
    try {
      const { error } = await supabase.from('products').update({ availability: newStatus }).eq('id', product.id);
      if (error) throw error;
      setProducts(products.map(p => p.id === product.id ? { ...p, availability: newStatus } : p));
    } catch {
      alert('স্ট্যাটাস আপডেট করতে সমস্যা হয়েছে!');
    }
  };

  const handleDataSave = async () => {
    if (!selectedProduct || !newValue || newValue <= 0) return alert('সঠিক তথ্য দিন (০ এর চেয়ে বড় সংখ্যা দিন)!');

    const targetHouse = activeHouse;
    if (selectedProduct.house !== targetHouse) {
      return alert(`নির্বাচিত প্রোডাক্টটি ${targetHouse} হাউজের নয়। হাউজের তালিকা থেকে আবার প্রোডাক্ট নির্বাচন করুন।`);
    }
    
    if (modalType === 'stock' && purchaseSource === 'Custom' && !customSource.trim()) {
      return alert('দয়া করে কাস্টম সোর্স বা কারণ লিখুন (যেমন: manual counting, adjustment)!');
    }

    if (modalType === 'reduce_stock' && !reduceReason.trim()) {
      return alert('দয়া করে স্টক কমানোর কারণ লিখুন!');
    }

    if ((modalType === 'stock' || modalType === 'reduce_stock') && !manualDate) {
      return alert('দয়া করে তারিখ সিলেক্ট করুন!');
    }
    
    const currentStock = Number(selectedProduct.stock_quantity || 0);
    let updateData = {};
    if (modalType === 'stock') {
      updateData = { stock_quantity: currentStock + parseInt(newValue, 10) };
    } else if (modalType === 'reduce_stock') {
      const reducedStock = currentStock - parseInt(newValue, 10);
      if (reducedStock < 0) return alert('বর্তমান স্টকের চেয়ে বেশি কমানো যাবে না!');
      updateData = { stock_quantity: reducedStock };
    } else {
      updateData = { unit_price: parseFloat(newValue) };
    }
    
    let ledgerEntryId = null;
    let stockOutEntryId = null;
    try {
      // তারিখ অনুযায়ী timestamp তৈরি
      const currentTime = new Date().toTimeString().split(' ')[0]; // e.g. "12:34:56"
      const finalTimestamp = `${manualDate}T${currentTime}.000Z`;
      const houseLabel = targetHouse === 'Showroom' ? 'Nawabpur' : 'Head Office';
      if (modalType === 'stock') {
        const finalSource = purchaseSource === 'Custom' ? customSource.trim() : purchaseSource;
        const { data: ledgerEntry, error: ledgerError } = await supabase
          .from('ledger')
          .insert([{
            product: `${selectedProduct.name} - ${selectedProduct.model}`,
            quantity: parseInt(newValue, 10),
            date: manualDate,
            in: finalTimestamp,
            house: targetHouse,
            source: `${finalSource} (To: ${houseLabel})`
          }])
          .select('id')
          .single();
        if (ledgerError) throw ledgerError;
        ledgerEntryId = ledgerEntry.id;
      } else if (modalType === 'reduce_stock') {
        // stock_out টেবিলে এন্ট্রি (ম্যানুয়াল রিমুভাল সরাসরি stock_out থেকে ট্র্যাক হয়)
        const { data: stockOutEntry, error: stockOutError } = await supabase
          .from('stock_out')
          .insert([{
            type: selectedProduct.name,
            model: selectedProduct.model,
            amount: newValue.toString(),
            reason: `${reduceReason.trim()} (From: ${houseLabel})`,
            date: manualDate
          }])
          .select('id')
          .single();
        if (stockOutError) throw stockOutError;
        stockOutEntryId = stockOutEntry.id;
      }

      const { data: updatedProduct, error } = await supabase
        .from('products')
        .update(updateData)
        .eq('id', selectedProduct.id)
        .eq('house', targetHouse)
        .select('id, house')
        .maybeSingle();
      if (error) throw error;
      if (!updatedProduct) throw new Error(`${targetHouse} হাউজে প্রোডাক্টটি আর পাওয়া যাচ্ছে না। তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।`);

      alert(`✅ ${modalType === 'price' ? 'দাম' : 'স্টক'} সফলভাবে আপডেট হয়েছে!`);
      setProducts(products.map(p => p.id === selectedProduct.id ? { ...p, ...updateData } : p));
      closeModal();
    } catch (error) {
      if (ledgerEntryId !== null) {
        const { error: rollbackError } = await supabase.from('ledger').delete().eq('id', ledgerEntryId);
        if (rollbackError) console.error('Ledger rollback error:', rollbackError);
      }
      if (stockOutEntryId !== null) {
        const { error: rollbackError } = await supabase.from('stock_out').delete().eq('id', stockOutEntryId);
        if (rollbackError) console.error('Stock out rollback error:', rollbackError);
      }
      alert('আপডেট করতে সমস্যা হয়েছে: ' + error.message);
    }
  };

  const closeModal = () => {
    setUpdateModal(false);
    setSelectedProduct(null);
    setNewValue('');
    setPurchaseSource('Import');
    setCustomSource('');
    setModalProductSearchText(''); // রিসেট
    setReduceReason(''); // রিসেট
    setManualDate(getTodayFormatted()); // রিসেট
  };

  const filteredProducts = products.filter(p => 
    (p.house === activeHouse) && 
    (p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
     p.model.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // 🔴 মডালের ড্রপডাউনের জন্য সাজানো এবং ফিল্টার করা প্রোডাক্ট লিস্ট
  const modalDisplayedProducts = products.filter(p => 
    (p.house === activeHouse) && 
    `${p.name} ${p.model}`.toLowerCase().includes(modalProductSearchText.toLowerCase())
  );

  return (
    <div className="stock-glass-page w-full max-w-7xl mx-auto space-y-4 pb-20 px-2 md:px-0" style={{ fontFamily: "'Inter', 'Hind Siliguri', sans-serif" }}>
      
      {/* টপ সেকশন */}
      <div className="stock-glass-panel stock-glass-toolbar p-4 md:p-6 rounded-3xl border border-slate-200 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h2 className="text-xl md:text-2xl font-black text-slate-800">📊 স্টক ম্যানেজমেন্ট</h2>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Inventory Management</p>
          </div>
          
          <div className="stock-glass-segmented flex bg-slate-100 p-1 rounded-2xl self-stretch md:self-auto">
            <button 
              onClick={() => { setActiveHouse('Head Office'); closeModal(); }}
              className={`stock-glass-segment flex-1 md:flex-none px-6 py-2.5 rounded-xl font-black text-xs transition-all ${activeHouse === 'Head Office' ? 'bg-white text-slate-900 shadow-sm is-active' : 'text-slate-400 hover:text-slate-600'}`}
            >
              🏢 HEAD OFFICE
            </button>
            <button 
              onClick={() => { setActiveHouse('Showroom'); closeModal(); }}
              className={`stock-glass-segment flex-1 md:flex-none px-6 py-2.5 rounded-xl font-black text-xs transition-all ${activeHouse === 'Showroom' ? 'bg-white text-slate-900 shadow-sm is-active' : 'text-slate-400 hover:text-slate-600'}`}
            >
              🏪 SHOWROOM
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-4">
          <input 
            type="text" 
            placeholder={`🔍 সার্চ করুন (${activeHouse}-এ)...`} 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="stock-glass-input flex-1 p-4 bg-slate-50 border border-slate-200 rounded-2xl font-bold outline-none focus:ring-2 focus:ring-slate-900 transition-all"
          />
          <div className="flex flex-wrap gap-2">
             <button onClick={() => { setSelectedProduct(null); setModalProductSearchText(''); setModalType('price'); setUpdateModal(true); }} className="bg-blue-600 text-white px-5 py-3 rounded-2xl font-black text-xs shadow-lg active:scale-95 transition-all">💰 আপডেট প্রাইস</button>
             <button onClick={() => { setSelectedProduct(null); setModalProductSearchText(''); setModalType('reduce_stock'); setUpdateModal(true); }} className="bg-red-500 text-white px-5 py-3 rounded-2xl font-black text-xs shadow-lg active:scale-95 transition-all">➖ স্টক কমানো</button>
             <button onClick={() => { setSelectedProduct(null); setModalProductSearchText(''); setModalType('stock'); setUpdateModal(true); }} className="bg-slate-900 text-white px-5 py-3 rounded-2xl font-black text-xs shadow-lg active:scale-95 transition-all">➕ নতুন স্টক</button>
          </div>
        </div>
      </div>

      {/* টেবিল */}
      <div className="stock-glass-panel stock-glass-table bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="stock-glass-table-head bg-slate-50 border-b">
              <tr className="text-[10px] uppercase font-black text-slate-400">
                <th className="p-5">প্রোডাক্ট ইনফো</th>
                <th className="p-5 text-right">দাম</th>
                <th className="p-5 text-center">স্টক ({activeHouse})</th>
                <th className="p-5 text-center">দ্রুত স্টক পরিবর্তন</th>
                <th className="p-5 text-center">পাবলিক পেজ স্ট্যাটাস</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr><td colSpan="5" className="p-20 text-center font-bold text-slate-300 italic">লোড হচ্ছে...</td></tr>
              ) : filteredProducts.length === 0 ? (
                <tr><td colSpan="5" className="p-20 text-center font-bold text-slate-300 italic">কোনো প্রোডাক্ট পাওয়া যায়নি</td></tr>
              ) : filteredProducts.map((p) => (
                <tr key={p.id} className="stock-glass-row hover:bg-slate-50/50">
                  <td className="p-5">
                    <div className="font-black text-slate-900">{p.name}</div>
                    <div className="text-[10px] font-bold text-slate-400 uppercase">{p.model}</div>
                  </td>
                  <td className="p-5 text-right font-black">{p.unit_price} ৳</td>
                  <td className="p-5 text-center font-black">
                    <span className={`px-3 py-1 rounded-lg ${p.stock_quantity <= 10 ? 'bg-red-50 text-red-600' : 'bg-slate-100'}`}>
                      {p.stock_quantity} PCS
                    </span>
                  </td>
                  <td className="p-5 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button 
                        onClick={() => {
                          setSelectedProduct(p);
                          setModalProductSearchText(`${p.name} - ${p.model}`);
                          setModalType('stock');
                          setUpdateModal(true);
                        }}
                        title="এই প্রোডাক্টের স্টক বাড়ান"
                        className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black active:scale-95 transition-all flex items-center gap-1 shadow-sm"
                      >
                        ➕ <span className="hidden sm:inline">স্টক যোগ</span>
                      </button>
                      <button 
                        onClick={() => {
                          setSelectedProduct(p);
                          setModalProductSearchText(`${p.name} - ${p.model}`);
                          setModalType('reduce_stock');
                          setUpdateModal(true);
                        }}
                        title="এই প্রোডাক্টের স্টক কমান"
                        className="px-2.5 py-1.5 bg-red-500 hover:bg-red-600 text-white rounded-xl text-xs font-black active:scale-95 transition-all flex items-center gap-1 shadow-sm"
                      >
                        ➖ <span className="hidden sm:inline">কমানো</span>
                      </button>
                    </div>
                  </td>
                  <td className="p-5 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <button 
                        onClick={() => toggleAvailability(p)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${p.availability === 'in stock' ? 'bg-green-500' : 'bg-red-500'}`}
                      >
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${p.availability === 'in stock' ? 'translate-x-6' : 'translate-x-1'}`} />
                      </button>
                      <span className={`text-[8px] font-black uppercase ${p.availability === 'in stock' ? 'text-green-600' : 'text-red-500'}`}>
                        {p.availability === 'in stock' ? 'Public: In Stock' : 'Public: Out Stock'}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* মডাল কোড */}
      {updateModal && (
        <div className="stock-glass-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4">
          <div className="stock-glass-modal bg-white rounded-[2.5rem] p-6 md:p-10 w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="mb-6 space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-2xl font-black text-slate-900">
                  {modalType === 'stock' ? '➕ ইনভেন্টরি আপডেট' : modalType === 'reduce_stock' ? '➖ স্টক কমানো' : '💰 প্রাইস আপডেট'}
                </h3>
                <span className={`px-3 py-1 rounded-xl text-xs font-black uppercase tracking-wider ${activeHouse === 'Showroom' ? 'bg-purple-100 text-purple-700 border border-purple-200' : 'bg-blue-100 text-blue-700 border border-blue-200'}`}>
                  {activeHouse === 'Showroom' ? '🏪 Showroom' : '🏢 Head Office'}
                </span>
              </div>
              <p className="text-sm font-bold text-slate-400">
                [{activeHouse}] ওয়্যারহাউজের জন্য প্রোডাক্ট সিলেক্ট করে ডাটা দিন
              </p>
            </div>
            
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">প্রোডাক্ট নির্বাচন করুন</label>
                
                {/* 🔴 কাস্টম স্মার্ট সার্চেবল ড্রপডাউন */}
                <div className="relative w-full">
                  <input 
                    type="text" 
                    placeholder="প্রোডাক্ট সার্চ করে সিলেক্ট করুন..."
                    value={modalProductSearchText}
                    onChange={(e) => {
                      setModalProductSearchText(e.target.value);
                      setShowModalProductDropdown(true);
                      setSelectedProduct(null); 
                    }}
                    onFocus={() => setShowModalProductDropdown(true)}
                    onBlur={() => setTimeout(() => setShowModalProductDropdown(false), 200)}
                    className="stock-glass-input w-full p-4 bg-slate-50 border rounded-2xl font-bold outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {showModalProductDropdown && (
                    <div className="stock-glass-dropdown absolute w-full mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl z-[100] max-h-60 overflow-y-auto custom-scrollbar">
                      {modalDisplayedProducts.length > 0 ? modalDisplayedProducts.map(p => (
                        <div 
                          key={p.id} 
                          onClick={() => {
                            setSelectedProduct(p);
                            setModalProductSearchText(`${p.name} - ${p.model}`);
                            setShowModalProductDropdown(false);
                          }}
                          className="p-3 border-b border-slate-50 hover:bg-slate-100 cursor-pointer font-bold text-sm text-slate-700"
                        >
                          📦 {p.name} - {p.model} <span className="text-slate-500 ml-1">({modalType === 'price' ? `${p.unit_price}৳` : `স্টক: ${p.stock_quantity}`})</span>
                        </div>
                      )) : (
                        <div className="p-4 text-center text-slate-400 text-sm font-bold">কোনো প্রোডাক্ট পাওয়া যায়নি</div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* সোর্স শুধু স্টক যোগ করার সময় দেখাবে */}
              {modalType === 'stock' && (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">মাল আসার সোর্স (Source)</label>
                  <div className="grid grid-cols-3 gap-2 md:gap-3">
                    {['Import', 'Out Purchase', 'Custom'].map(s => (
                      <button 
                        key={s} 
                        type="button"
                        onClick={() => setPurchaseSource(s)} 
                        className={`p-3 md:p-4 rounded-2xl font-black text-xs md:text-sm border-2 transition-all ${purchaseSource === s ? 'border-orange-500 bg-orange-50 text-orange-600' : 'border-slate-100 text-slate-400 hover:border-slate-200'}`}
                      >
                        {s === 'Custom' ? '✨ Custom' : s}
                      </button>
                    ))}
                  </div>

                  {purchaseSource === 'Custom' && (
                    <div className="mt-3">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">কাস্টম সোর্স বা কারণ (Custom Reason)</label>
                      <input 
                        type="text" 
                        value={customSource}
                        onChange={(e) => setCustomSource(e.target.value)}
                        placeholder="কারণ লিখুন (যেমন: Manual Counting, Adjustment, Correction etc.)..."
                        className="stock-glass-input w-full p-4 bg-slate-50 border border-orange-200 rounded-2xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800"
                        required
                      />
                    </div>
                  )}
                </div>
              )}

              {/* কারণ শুধু স্টক কমানোর সময় দেখাবে */}
              {modalType === 'reduce_stock' && (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">স্টক কমানোর কারণ (Reason)</label>
                  <input 
                    type="text" 
                    value={reduceReason}
                    onChange={(e) => setReduceReason(e.target.value)}
                    placeholder="কারণ লিখুন (যেমন: damaged, returned, transfer, checking etc.)..."
                    className="stock-glass-input w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl font-bold outline-none focus:ring-2 focus:ring-red-500 text-slate-800"
                    required
                  />
                </div>
              )}

              {/* তারিখ ইনপুট (স্টক কমানো বা বাড়ানোর সময় দেখাবে) */}
              {(modalType === 'stock' || modalType === 'reduce_stock') && (
                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">তারিখ (Date)</label>
                  <input 
                    type="date" 
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="stock-glass-input w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl font-bold outline-none focus:ring-2 focus:ring-blue-500 text-slate-800"
                    required
                  />
                </div>
              )}

              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 block">
                  {modalType === 'stock' ? `কত পিস নতুন যোগ হবে (${activeHouse})? (Qty)` : modalType === 'reduce_stock' ? `কত পিস স্টক থেকে কমানো হবে (${activeHouse})? (Qty)` : 'নতুন ইউনিট প্রাইস কত হবে? (৳)'}
                </label>
                <input 
                  type="number" 
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="সংখ্যা লিখুন..."
                  className="stock-glass-input w-full p-5 bg-slate-50 border border-slate-200 rounded-3xl font-black text-2xl outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex gap-4 pt-4">
                <button onClick={closeModal} className="flex-1 py-4 font-bold text-slate-400 hover:text-slate-600">বাতিল</button>
                <button onClick={handleDataSave} className="flex-1 bg-slate-900 text-white py-4 rounded-2xl font-black text-lg hover:bg-orange-600 transition-all shadow-lg active:scale-95">
                  কনফার্ম করুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StockManagement;
