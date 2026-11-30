import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { printChallan } from '../utils/printChalan';
import { printBill } from '../utils/printBill';
import { downloadPDF } from '../utils/pdfGenerator';

const FalseBilling = () => {
  const getDhakaToday = () => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  };
  const [docType, setDocType] = useState('bill'); 
  const [documentDate, setDocumentDate] = useState(getDhakaToday);
    const [phone, setPhone] = useState('');
    const [name, setName] = useState('');
    const [address, setAddress] = useState('');
    const [customerSuggestions, setCustomerSuggestions] = useState([]);
    const [activeSearchField, setActiveSearchField] = useState('');
  const [products, setProducts] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState('');
  const [qty, setQty] = useState('');
  const [cart, setCart] = useState([]);
  const [isManualProduct, setIsManualProduct] = useState(false);
  const [manualProdName, setManualProdName] = useState('');
  const [manualProdModel, setManualProdModel] = useState('');
  const [manualProdPrice, setManualProdPrice] = useState('');
  const searchTimeoutRef = useRef(null);
  const customerBoxRef = useRef(null);

  useEffect(() => {
    const handlePointerDownOutside = (e) => {
      if (customerBoxRef.current && !customerBoxRef.current.contains(e.target)) {
        setActiveSearchField('');
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadProducts = async () => {
      const { data } = await supabase.from('products').select('*').order('name', { ascending: true });
      if (active && data) setProducts(data);
    };
    void loadProducts();
    return () => { active = false; };
  }, []);
  const triggerCustomerSearch = (val, fieldName) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    const clean = val.trim().replace(/[,()%_\\]/g, '');
    if (clean.length >= 2) {
      setActiveSearchField(fieldName);
      searchTimeoutRef.current = setTimeout(async () => {
        try {
          const { data, error } = await supabase
            .from('customers')
            .select('id, name, phone, address')
            .or(`name.ilike.%${clean}%,phone.ilike.%${clean}%,address.ilike.%${clean}%`)
            .limit(10);
          if (!error && data) {
            setCustomerSuggestions(data);
          } else {
            setCustomerSuggestions([]);
          }
        } catch {
          setCustomerSuggestions([]);
        }
      }, 150);
    } else {
      setCustomerSuggestions([]);
      setActiveSearchField('');
    }
  };

  const handlePhoneChange = (val) => {
    setPhone(val);
    triggerCustomerSearch(val, 'phone');
  };

  const handleNameChange = (val) => {
    setName(val);
    triggerCustomerSearch(val, 'name');
  };

  const handleAddressChange = (val) => {
    setAddress(val);
    triggerCustomerSearch(val, 'address');
  };

  const selectCustomer = (cust) => {
    setName(cust.name || ''); 
    setAddress(cust.address || '');
    setPhone(cust.phone || ''); 
    setCustomerSuggestions([]); 
    setActiveSearchField('');
  };

  const addToCart = () => {
    if (isManualProduct) {
      if (!manualProdName.trim() || !qty || qty <= 0) {
        return alert('প্রোডাক্টের নাম এবং সঠিক পরিমাণ দিন!');
      }
      const price = parseFloat(manualProdPrice) || 0;
      setCart([...cart, { 
        category: '', 
        name: manualProdName.trim(), 
        model: manualProdModel.trim() || 'N/A', 
        unit_price: price, 
        qty: parseInt(qty), 
        total: price * parseInt(qty) 
      }]);
      setManualProdName('');
      setManualProdModel('');
      setManualProdPrice('');
      setQty('');
    } else {
      if (!selectedProduct || !qty || qty <= 0) return alert('প্রোডাক্ট এবং সঠিক পরিমাণ দিন');
      const product = products.find(p => p.id === parseInt(selectedProduct));
      if (!product) return alert('প্রোডাক্ট পাওয়া যায়নি!');
      setCart([...cart, { category: product.category, name: product.name, model: product.model, unit_price: product.unit_price, qty: parseInt(qty), total: product.unit_price * parseInt(qty) }]);
      setSelectedProduct(''); setQty('');
    }
  };

  const handlePriceChange = (idx, val) => {
    const updated = [...cart];
    updated[idx].unit_price = parseFloat(val) || 0;
    updated[idx].total = updated[idx].unit_price * updated[idx].qty;
    setCart(updated);
  };

  const handlePrint = () => {
    if (!name) return alert('কাস্টমারের নাম দিন!');
    if (cart.length === 0) return alert('কার্ট খালি!');
    const grandTotal = cart.reduce((acc, item) => acc + item.total, 0);
    const printItems = cart.map(item => ({ ...item, quantity: item.qty, total_price: item.total }));
    const createdAt = new Date(`${documentDate}T12:00:00+06:00`).toISOString();
    if (docType === 'bill') printBill({ bill_no: `BILL-${Date.now().toString().slice(-4)}`, total_amount: grandTotal, created_at: createdAt }, { name, phone, address }, printItems);
    else printChallan({ chalan_no: `F-CHL-${Date.now().toString().slice(-4)}`, total_amount: grandTotal, created_at: createdAt }, { name, phone, address }, printItems);
  };

  const handleDownload = () => {
    if (!name) return alert('কাস্টমারের নাম দিন!');
    if (cart.length === 0) return alert('কার্ট খালি!');
    const grandTotal = cart.reduce((acc, item) => acc + item.total, 0);
    const docData = { bill_no: `F-BILL-${Date.now().toString().slice(-4)}`, chalan_no: `F-CHL-${Date.now().toString().slice(-4)}`, created_at: new Date(`${documentDate}T12:00:00+06:00`).toISOString(), total_amount: grandTotal };
    const printItems = cart.map(item => ({ ...item, quantity: item.qty, total_price: item.total }));
    downloadPDF(docData, { name, phone, address }, printItems, docType === 'bill' ? 'Bill' : 'Challan');
  };

  const grandTotal = cart.reduce((acc, item) => acc + item.total, 0);

  return (
    <div className="w-full max-w-6xl mx-auto space-y-6 pb-10 px-4" style={{fontFamily: "'Hind Siliguri', sans-serif"}}>
      <div className="bg-slate-900 p-6 rounded-[2rem] flex flex-col md:flex-row justify-between items-center gap-4 text-white shadow-xl">
        <div><h1 className="text-2xl font-black">⚡ False Billing</h1><p className="text-slate-400 text-xs">ডাটাবেজে সেভ হবে না</p></div>
        <label className="text-xs font-bold flex flex-col gap-1">তারিখ <input type="date" value={documentDate} onChange={e => setDocumentDate(e.target.value)} className="rounded-lg px-3 py-2 text-slate-800" /></label>
        <div className="flex bg-slate-800 p-1.5 rounded-2xl"><button onClick={() => setDocType('bill')} className={`px-6 py-2 rounded-xl font-bold text-sm ${docType === 'bill' ? 'bg-orange-600 text-white' : 'text-slate-400'}`}>🧾 BILL</button><button onClick={() => setDocType('challan')} className={`px-6 py-2 rounded-xl font-bold text-sm ${docType === 'challan' ? 'bg-orange-600 text-white' : 'text-slate-400'}`}>📦 CHALLAN</button></div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-4 space-y-6">
                    <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm space-y-4 relative z-30">
                      <div ref={customerBoxRef} className="space-y-4">
                        {/* ১. নাম */}
                        <div className={`relative ${activeSearchField === 'name' ? 'z-40' : 'z-20'}`}>
                          <input 
                            type="text" 
                            placeholder="নাম" 
                            value={name} 
                            onChange={e => handleNameChange(e.target.value)} 
                            onFocus={() => { if (name.trim().length >= 2) triggerCustomerSearch(name, 'name'); }}
                            className="w-full p-3 bg-slate-50 border rounded-xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800" 
                          />
                          {activeSearchField === 'name' && customerSuggestions.length > 0 && (
                            <div className="absolute top-full left-0 w-full z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden max-h-60 overflow-y-auto mt-1 divide-y divide-slate-100">
                              {customerSuggestions.map(c => (
                                <div 
                                  key={c.id} 
                                  onPointerDown={(e) => { e.preventDefault(); selectCustomer(c); }}
                                  onClick={(e) => { e.preventDefault(); selectCustomer(c); }} 
                                  className="p-3 hover:bg-orange-50 active:bg-orange-100 cursor-pointer text-xs text-slate-800 transition-colors bg-white select-none text-left"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">{c.name || 'নাম নেই'}</span>
                                    {c.phone && <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">📞 {c.phone}</span>}
                                  </div>
                                  {c.address && (
                                    <div className="text-[11px] text-slate-500 font-normal truncate mt-1 flex items-center gap-1">
                                      <span>📍</span> <span>{c.address}</span>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* ২. ঠিকানা */}
                        <div className={`relative ${activeSearchField === 'address' ? 'z-40' : 'z-10'}`}>
                          <input 
                            type="text" 
                            placeholder="ঠিকানা" 
                            value={address} 
                            onChange={e => handleAddressChange(e.target.value)} 
                            onFocus={() => { if (address.trim().length >= 2) triggerCustomerSearch(address, 'address'); }}
                            className="w-full p-3 bg-slate-50 border rounded-xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800" 
                          />
                          {activeSearchField === 'address' && customerSuggestions.length > 0 && (
                            <div className="absolute top-full left-0 w-full z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden max-h-60 overflow-y-auto mt-1 divide-y divide-slate-100">
                              {customerSuggestions.map(c => (
                                <div 
                                  key={c.id} 
                                  onPointerDown={(e) => { e.preventDefault(); selectCustomer(c); }}
                                  onClick={(e) => { e.preventDefault(); selectCustomer(c); }} 
                                  className="p-3 hover:bg-orange-50 active:bg-orange-100 cursor-pointer text-xs text-slate-800 transition-colors bg-white select-none text-left"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">{c.name || 'নাম নেই'}</span>
                                    {c.phone && <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">📞 {c.phone}</span>}
                                  </div>
                                  {c.address && (
                                    <div className="text-[11px] text-slate-500 font-normal truncate mt-1 flex items-center gap-1">
                                      <span>📍</span> <span>{c.address}</span>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* ৩. মোবাইল নম্বর (৩য় স্থানে) */}
                        <div className={`relative ${activeSearchField === 'phone' ? 'z-40' : 'z-0'}`}>
                          <input 
                            type="text" 
                            placeholder="মোবাইল" 
                            value={phone} 
                            onChange={e => handlePhoneChange(e.target.value)} 
                            onFocus={() => { if (phone.trim().length >= 2) triggerCustomerSearch(phone, 'phone'); }}
                            className="w-full p-3 bg-slate-50 border rounded-xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800" 
                          />
                          {activeSearchField === 'phone' && customerSuggestions.length > 0 && (
                            <div className="absolute top-full left-0 w-full z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden max-h-60 overflow-y-auto mt-1 divide-y divide-slate-100">
                              {customerSuggestions.map(c => (
                                <div 
                                  key={c.id} 
                                  onPointerDown={(e) => { e.preventDefault(); selectCustomer(c); }}
                                  onClick={(e) => { e.preventDefault(); selectCustomer(c); }} 
                                  className="p-3 hover:bg-orange-50 active:bg-orange-100 cursor-pointer text-xs text-slate-800 transition-colors bg-white select-none text-left"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">{c.name || 'নাম নেই'}</span>
                                    {c.phone && <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">📞 {c.phone}</span>}
                                  </div>
                                  {c.address && (
                                    <div className="text-[11px] text-slate-500 font-normal truncate mt-1 flex items-center gap-1">
                                      <span>📍</span> <span>{c.address}</span>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
          <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm space-y-4 relative z-10">
            <div className="flex justify-between items-center border-b pb-2 mb-2">
              <span className="text-xs font-black text-slate-400 uppercase tracking-widest">প্রোডাক্ট নির্বাচন</span>
              <button 
                type="button"
                onClick={() => setIsManualProduct(!isManualProduct)} 
                className="text-[10px] font-black text-orange-600 hover:underline uppercase"
              >
                {isManualProduct ? '← ডাটাবেজ সিলেক্ট' : '✍️ ম্যানুয়াল ইনপুট'}
              </button>
            </div>
            
            {isManualProduct ? (
              <div className="space-y-3">
                <input 
                  type="text" 
                  placeholder="প্রোডাক্টের নাম" 
                  value={manualProdName} 
                  onChange={e => setManualProdName(e.target.value)} 
                  className="w-full p-3 bg-slate-50 border rounded-xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800 text-sm" 
                />
                <input 
                  type="text" 
                  placeholder="মডেল" 
                  value={manualProdModel} 
                  onChange={e => setManualProdModel(e.target.value)} 
                  className="w-full p-3 bg-slate-50 border rounded-xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800 text-sm" 
                />
                <input 
                  type="number" 
                  placeholder="ইউনিট প্রাইস (৳)" 
                  value={manualProdPrice} 
                  onChange={e => setManualProdPrice(e.target.value)} 
                  className="w-full p-3 bg-slate-50 border rounded-xl font-bold outline-none focus:ring-2 focus:ring-orange-500 text-slate-800 text-sm" 
                />
              </div>
            ) : (
              <select 
                value={selectedProduct} 
                onChange={(e) => setSelectedProduct(e.target.value)} 
                className="w-full p-4 bg-slate-50 border rounded-2xl font-bold outline-none text-slate-800"
              >
                <option value="">প্রোডাক্ট সিলেক্ট করুন...</option>
                {products.map(p => (
                  <option key={p.id} value={p.id}>{p.name} - {p.model}</option>
                ))}
              </select>
            )}

            <div className="flex gap-3">
              <input 
                type="number" 
                value={qty} 
                onChange={(e) => setQty(e.target.value)} 
                placeholder="Qty" 
                className="flex-1 p-4 bg-slate-50 border rounded-2xl font-bold text-slate-800" 
              />
              <button 
                type="button"
                onClick={addToCart} 
                className="bg-slate-900 hover:bg-orange-600 text-white px-8 rounded-2xl font-black transition-colors"
              >
                Add +
              </button>
            </div>
          </div>
        </div>
        <div className="lg:col-span-8">
          <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm flex flex-col h-full min-h-[500px]">
            <h3 className="text-sm font-black text-slate-400 uppercase tracking-widest border-b pb-4 mb-4">৩. ইনভয়েস প্রিভিউ</h3>
            <div className="flex-1 overflow-x-auto"><table className="w-full text-left"><thead><tr className="text-[10px] uppercase font-black text-slate-400 border-b"><th className="pb-4">Item</th><th className="pb-4 text-center">Qty</th><th className="pb-4 text-right">Price</th><th className="pb-4 text-right pr-4">Total</th><th></th></tr></thead><tbody className="divide-y divide-slate-50">{cart.map((item, idx) => (<tr key={idx}><td className="py-4 font-bold">{item.name} <br/><span className="text-xs text-slate-400">{item.model}</span></td><td className="py-4 text-center font-black">{item.qty}</td><td className="py-4 text-right"><input type="number" value={item.unit_price} onChange={(e) => handlePriceChange(idx, e.target.value)} className="w-24 text-right p-2 border border-slate-200 rounded-lg font-bold" /></td><td className="py-4 text-right font-black pr-4">{item.total} ৳</td><td className="py-4 text-right"><button onClick={() => setCart(cart.filter((_, i) => i !== idx))}>×</button></td></tr>))}</tbody></table></div>
            <div className="mt-8 pt-8 border-t border-slate-100 space-y-6"><div className="flex justify-between items-center"><span className="font-black text-slate-400 uppercase">Grand Total:</span><span className="text-4xl font-black text-slate-900">{grandTotal} ৳</span></div><div className="grid grid-cols-1 md:grid-cols-2 gap-4"><button onClick={handlePrint} disabled={cart.length === 0} className="bg-slate-900 text-white py-5 rounded-2xl font-black shadow-xl active:scale-95 flex items-center justify-center gap-3">🖨️ প্রিন্ট</button><button onClick={handleDownload} disabled={cart.length === 0} className="bg-blue-600 text-white py-5 rounded-2xl font-black shadow-xl active:scale-95 flex items-center justify-center gap-3">📥 ডাউনলোড PDF</button></div></div>
          </div>
        </div>
      </div>
    </div>
  );
};
export default FalseBilling;
