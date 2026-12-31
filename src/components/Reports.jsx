import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../supabaseClient';
import * as XLSX from 'xlsx';
import { subscribeToDatabaseChanges } from '../utils/subscribeToDatabaseChanges';
import ProductBrand from './ProductBrand';
import ProductDetailPdf from './ProductDetailPdf';

const REPORT_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];

const monthBounds = (year, month) => {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  return { start: `${prefix}-01`, end: `${prefix}-${new Date(year, month, 0).getDate()}` };
};

const Reports = () => {
  const date = new Date();
  const { start: firstDay, end: lastDay } = monthBounds(date.getFullYear(), date.getMonth() + 1);

  const [startDate, setStartDate] = useState(firstDay);
  const [endDate, setEndDate] = useState(lastDay);
  const [reportMonth, setReportMonth] = useState(date.getMonth() + 1);
  const [reportYear, setReportYear] = useState(date.getFullYear());
  const selectReportMonth = (year, month) => {
    setReportYear(year);
    setReportMonth(month);
    const { start, end } = monthBounds(year, month);
    setStartDate(start);
    setEndDate(end);
  };
  const [reportType, setReportType] = useState('summary'); 
  const [loading, setLoading] = useState(false);
  const [reportData, setReportData] = useState(null);
  
  // কাস্টমার স্টেট 
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const customerSearchRequestRef = useRef(0);

  // প্রোডাক্ট স্টেট
  const [allProducts, setAllProducts] = useState([]);
  const [rawProducts, setRawProducts] = useState([]); 
  const [productSearch, setProductSearch] = useState('');
  const [productSuggestions, setProductSuggestions] = useState([]);
  const [showProductSuggestions, setShowProductSuggestions] = useState(false);

  // ট্রানজেকশন ও লেজার স্টেট
  const [allTransactions, setAllTransactions] = useState([]); 
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerSuggestions, setLedgerSuggestions] = useState([]);
  const [showLedgerSuggestions, setShowLedgerSuggestions] = useState(false);
  // 🔴 নতুন: লেজারের সাব-ট্যাব স্টেট
  const [ledgerTab, setLedgerTab] = useState('total'); // 'total', 'ho', 'showroom'
  // 🔴 নতুন: লেজার ব্র্যান্ড ফিল্টার স্টেট
  const [selectedBrand, setSelectedBrand] = useState('');

  const [selectedCustomerBills, setSelectedCustomerBills] = useState(null);
  const [mrps, setMrps] = useState({});
  const [pdfLoading, setPdfLoading] = useState(false);
const [invSerials, setInvSerials] = useState([]);
   const [serialSearch, setSerialSearch] = useState('');
   const [loadingSerials, setLoadingSerials] = useState(false);
  const generateReportRef = useRef(null);

  const getStandardKey = (name) => {
    if (!name) return 'unknown';
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
  };

  const normalizeHouse = (houseStr) => {
    if (!houseStr) return 'Head Office';
    const str = String(houseStr).toLowerCase().trim();
    if (str.includes('showroom') || str.includes('nawabpur')) return 'Showroom';
    if (str.includes('head office') || str.includes('ho')) return 'Head Office';
    return houseStr;
  };

  const totals = useMemo(() => {
    let q = 0, m = 0, s = 0;
    if (reportData && reportData.combinedProductStats) {
      Object.values(reportData.combinedProductStats).forEach(prod => {
        const currentMrp = parseFloat(mrps[prod.name]) || 0;
        q += prod.qty;
        m += (currentMrp * prod.qty);
        s += prod.total;
      });
    }
    return { totalQty: q, totalMinAllowed: m, totalActualSold: s, totalSurplus: s - m };
  }, [reportData, mrps]);

  const getProductWiseStats = () => {
    if (!reportData || !productSearch) return { totalQty: 0, totalAmount: 0, hoQty: 0, hoAmount: 0, showroomQty: 0, showroomAmount: 0 };
    let totalQty = 0, totalAmount = 0, hoQty = 0, hoAmount = 0, showroomQty = 0, showroomAmount = 0;

    Object.values(reportData.productStats).forEach(stat => {
      if (stat.name && stat.name.toLowerCase() === productSearch.toLowerCase()) {
        totalQty += stat.qty;
        totalAmount += stat.total;
        if (stat.house === 'Head Office') { hoQty += stat.qty; hoAmount += stat.total; } 
        else if (stat.house === 'Showroom') { showroomQty += stat.qty; showroomAmount += stat.total; }
      }
    });
    return { totalQty, totalAmount, hoQty, hoAmount, showroomQty, showroomAmount };
  };

  const productWiseStats = getProductWiseStats();

  const getReportTitle = () => {
    if (reportType === 'summary') return "Grand Sales Summary Statement";
    if (reportType === 'house') return "Sales Breakdown Statement (HO vs Showroom)";
    if (reportType === 'product') return "Product Sales Statement";
    if (reportType === 'customer') return "Customer Purchase Statement";
    if (reportType === 'product_wise') return `Product Sales Statement - ${productSearch}`;
    if (reportType === 'ledger_report') {
      const prefix = ledgerTab === 'ho' ? 'Head Office' : ledgerTab === 'showroom' ? 'Showroom' : 'Overall';
      return ledgerSearch ? `${ledgerSearch} - ${prefix} Ledger Statement` : `${prefix} Inventory Ledger Statement`;
    }
    if (reportType === 'serial_history') return "Inverter Serial & Service History Statement";
    return "Financial Sales Statement";
  };

  const getCategoryOrder = (cat) => {
    const c = (cat || '').toLowerCase().trim();
    if (c.includes('12v')) return 1;
    if (c.includes('24v')) return 2;
    if (c.includes('solar panel')) return 3;
    if (c.includes('hybrid')) return 4;
    if (c.includes('on grid') || c.includes('on-grid') || c.includes('ongrid')) return 5;
    if (c.includes('inverter')) return 6;
    return 100;
  };

  const sortedCombinedProductStats = useMemo(() => {
    if (!reportData || !reportData.combinedProductStats) return [];
    return Object.values(reportData.combinedProductStats).sort((a, b) => {
      const catA = getCategoryOrder(a.category);
      const catB = getCategoryOrder(b.category);
      if (catA !== catB) return catA - catB;

      const brandA = a.brand || '';
      const brandB = b.brand || '';
      const brandComp = brandA.localeCompare(brandB, undefined, { sensitivity: 'base' });
      if (brandComp !== 0) return brandComp;

      const modelA = a.model || '';
      const modelB = b.model || '';
      return modelA.localeCompare(modelB, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [reportData]);

  // 🔴 ওপেনিং ও ক্লোজিং স্টক ক্যালকুলেশনের মূল ফাংশন (প্রকৃত ট্রানজেকশন ভিত্তিক ফরোয়ার্ড হিসাব)
  const getLedgerSummary = () => {
    const summaryMap = new Map();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const shouldReconcileSelectedProduct = Boolean(ledgerSearch) && endDate >= today;

    rawProducts.forEach(p => {
      const fullName = `${p.name || ''} - ${p.model || ''}`.trim();
      const key = getStandardKey(fullName);
      if (!summaryMap.has(key)) {
        summaryMap.set(key, { 
          product: fullName, 
          brand: p.name ? p.name.trim() : '',
          model: p.model ? p.model.trim() : '',
          category: p.category ? p.category.trim() : '',
          // Past (Opening calculation before startDate)
          pastHoIn: 0, pastHoOut: 0,
          pastShowIn: 0, pastShowOut: 0,
          // Period (Movement between startDate and endDate)
          totalIn: 0, totalOut: 0,
          hoIn: 0, hoOut: 0,
          showIn: 0, showOut: 0,
          totalSold: 0, hoSold: 0, showSold: 0,
          stocks: { 'Head Office': 0, 'Showroom': 0 } 
        });
      }
      const houseName = normalizeHouse(p.house);
      if (summaryMap.get(key).stocks[houseName] !== undefined) {
        summaryMap.get(key).stocks[houseName] += parseInt(p.stock_quantity) || 0;
      }
    });

    allTransactions.forEach(t => {
      if (!t.product) return;
      const key = getStandardKey(t.product);
      if (!summaryMap.has(key)) {
        const match = rawProducts.find(p => getStandardKey(`${p.name || ''} - ${p.model || ''}`) === key);
        summaryMap.set(key, { 
          product: t.product, 
          brand: t.product.split(' - ')[0] ? t.product.split(' - ')[0].trim() : '',
          model: t.product.split(' - ')[1] ? t.product.split(' - ')[1].trim() : '',
          category: match && match.category ? match.category.trim() : '',
          pastHoIn: 0, pastHoOut: 0,
          pastShowIn: 0, pastShowOut: 0,
          totalIn: 0, totalOut: 0,
          hoIn: 0, hoOut: 0,
          showIn: 0, showOut: 0,
          totalSold: 0, hoSold: 0, showSold: 0,
          stocks: { 'Head Office': 0, 'Showroom': 0 } 
        });
      }
      
      const tHouseNorm = normalizeHouse(t.house);
      const isHo = tHouseNorm === 'Head Office';
      const isShow = tHouseNorm === 'Showroom';
      const isSale = t.type === 'out' && t.id.startsWith('sale_');
      const txDate = t.date ? t.date.split('T')[0] : (t.timestamp ? t.timestamp.split('T')[0] : '');

      const isPast = txDate < startDate;
      const isFuture = txDate > endDate;
      const isPeriod = !isPast && !isFuture;

      if (isPast) {
        if (t.type === 'in') {
          if (isHo) summaryMap.get(key).pastHoIn += t.quantity;
          if (isShow) summaryMap.get(key).pastShowIn += t.quantity;
        } else if (t.type === 'out') {
          if (isHo) summaryMap.get(key).pastHoOut += t.quantity;
          if (isShow) summaryMap.get(key).pastShowOut += t.quantity;
        }
      } else if (isPeriod) {
        if (t.type === 'in') {
          summaryMap.get(key).totalIn += t.quantity;
          if (isHo) summaryMap.get(key).hoIn += t.quantity;
          if (isShow) summaryMap.get(key).showIn += t.quantity;
        } else if (t.type === 'out') {
          summaryMap.get(key).totalOut += t.quantity;
          if (isHo) summaryMap.get(key).hoOut += t.quantity;
          if (isShow) summaryMap.get(key).showOut += t.quantity;

          if (isSale) {
            summaryMap.get(key).totalSold += t.quantity;
            if (isHo) summaryMap.get(key).hoSold += t.quantity;
            if (isShow) summaryMap.get(key).showSold += t.quantity;
          }
        }
      }
    });

    const list = Array.from(summaryMap.values()).map(item => {
      // Showroom Stock
      const historicalShowOpening = item.pastShowIn - item.pastShowOut;
      const historicalShowClosing = historicalShowOpening + item.showIn - item.showOut;

      // HO Stock
      const historicalHoOpening = item.pastHoIn - item.pastHoOut;
      const historicalHoClosing = historicalHoOpening + item.hoIn - item.hoOut;

      // Total Stock
      const currentStock = item.stocks['Head Office'] + item.stocks['Showroom'];
      const isSelectedProduct = shouldReconcileSelectedProduct && getStandardKey(item.product) === getStandardKey(ledgerSearch);
      const reconcileShowroom = isSelectedProduct && (ledgerTab === 'showroom' || ledgerTab === 'total');
      const reconcileHeadOffice = isSelectedProduct && (ledgerTab === 'ho' || ledgerTab === 'total');
      const showClosing = reconcileShowroom ? item.stocks['Showroom'] : historicalShowClosing;
      const hoClosing = reconcileHeadOffice ? item.stocks['Head Office'] : historicalHoClosing;
      const showOpening = reconcileShowroom ? showClosing - item.showIn + item.showOut : historicalShowOpening;
      const hoOpening = reconcileHeadOffice ? hoClosing - item.hoIn + item.hoOut : historicalHoOpening;
      const openingStock = showOpening + hoOpening;
      const closingStock = (reconcileShowroom || reconcileHeadOffice)
        ? showClosing + hoClosing
        : openingStock + item.totalIn - item.totalOut;

      return { 
        ...item, 
        currentStock, openingStock, closingStock,
        hoOpening, hoClosing,
        showOpening, showClosing
      };
    });

    return list
      .filter(item => item.totalIn > 0 || item.totalOut > 0 || item.openingStock !== 0 || item.closingStock !== 0 || item.hoOpening !== 0 || item.showOpening !== 0 || item.hoClosing !== 0 || item.showClosing !== 0)
      .sort((a, b) => {
        const catA = getCategoryOrder(a.category);
        const catB = getCategoryOrder(b.category);
        if (catA !== catB) return catA - catB;

        const brandA = a.brand || '';
        const brandB = b.brand || '';
        const brandComp = brandA.localeCompare(brandB, undefined, { sensitivity: 'base' });
        if (brandComp !== 0) return brandComp;

        const modelA = a.model || '';
        const modelB = b.model || '';
        return modelA.localeCompare(modelB, undefined, { numeric: true, sensitivity: 'base' });
      });
  };

  const ledgerSummaryList = useMemo(() => {
    return getLedgerSummary();
    // getLedgerSummary is a synchronous calculator driven by these state inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawProducts, allTransactions, startDate, endDate, ledgerSearch, ledgerTab]);

  const uniqueBrands = useMemo(() => {
    const brands = rawProducts.map(p => p.name).filter(Boolean);
    return [...new Set(brands)].sort();
  }, [rawProducts]);

  const displayedLedgerSummaryList = useMemo(() => {
    if (!selectedBrand) return ledgerSummaryList;
    return ledgerSummaryList.filter(item => item.brand === selectedBrand);
  }, [ledgerSummaryList, selectedBrand]);

  const selectedSummary = useMemo(() => {
    return ledgerSummaryList.find(s => s.product === ledgerSearch);
  }, [ledgerSummaryList, ledgerSearch]);

  const combinedLedgerHistory = useMemo(() => {
    if (!ledgerSearch) return [];
    const targetKey = getStandardKey(ledgerSearch);
    return allTransactions
      .filter(t => {
        if (getStandardKey(t.product) !== targetKey) return false;
        const txDate = t.date ? t.date.split('T')[0] : (t.timestamp ? t.timestamp.split('T')[0] : '');
        return txDate >= startDate && txDate <= endDate;
      }) 
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }, [allTransactions, ledgerSearch, startDate, endDate]);

  // 🔴 বর্তমান সাব-ট্যাব অনুযায়ী ডাটা ফিল্টার
  const filteredLedgerHistory = useMemo(() => {
    return combinedLedgerHistory.filter(t => {
      if (ledgerTab === 'total') return true;
      const tHouseNorm = normalizeHouse(t.house);
      if (ledgerTab === 'ho') return tHouseNorm === 'Head Office';
      if (ledgerTab === 'showroom') return tHouseNorm === 'Showroom';
      return true;
    });
  }, [combinedLedgerHistory, ledgerTab]);

  const getActiveTabValues = (item) => {
    if (!item) return { open: 0, inp: 0, out: 0, sold: 0, close: 0 };
    if (ledgerTab === 'ho') return { open: item.hoOpening, inp: item.hoIn, out: item.hoOut, sold: item.hoSold, close: item.hoClosing };
    if (ledgerTab === 'showroom') return { open: item.showOpening, inp: item.showIn, out: item.showOut, sold: item.showSold, close: item.showClosing };
    return { open: item.openingStock, inp: item.totalIn, out: item.totalOut, sold: item.totalSold, close: item.closingStock };
  };

  const filteredCustomers = useMemo(() => {
    const searchStr = String(customerSearch || '').trim().toLocaleLowerCase();
    const reportCustomers = Object.values(reportData?.customerStats || {});
    const reportCustomersByIdentity = new Map(reportCustomers.map(customer => [
      `${String(customer.name || '').toLocaleLowerCase()}_${String(customer.phone || '').toLocaleLowerCase()}`,
      customer
    ]));
    const searchedCustomers = searchStr.length >= 2
      ? customerSuggestions.map(customer => {
        const identity = `${String(customer.name || '').toLocaleLowerCase()}_${String(customer.phone || '').toLocaleLowerCase()}`;
        return reportCustomersByIdentity.get(identity) || {
          ...customer,
          amount: 0,
          items: [],
          bills: []
        };
      })
      : [];
    const customers = [...new Map([...reportCustomers, ...searchedCustomers].map(customer => [
      `${String(customer.name || '').toLocaleLowerCase()}_${String(customer.phone || '').toLocaleLowerCase()}`,
      customer
    ])).values()];

    return customers
      .filter(c => {
        const nameStr = String(c.name || '').toLocaleLowerCase();
        const addressStr = String(c.address || '').toLocaleLowerCase();
        const phoneStr = String(c.phone || '').toLocaleLowerCase();
        return nameStr.includes(searchStr) || addressStr.includes(searchStr) || phoneStr.includes(searchStr);
      })
      .sort((a, b) => b.amount - a.amount);
  }, [reportData, customerSearch, customerSuggestions]);

  useEffect(() => {
    generateReport();
    // Report refresh is intentionally tied to the selected date range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate]); 

  useEffect(() => subscribeToDatabaseChanges(
    'reports-live-data',
    [
      { table: 'chalans' },
      { table: 'chalan_items' },
      { table: 'ledger' },
      { table: 'stock_out' },
      { table: 'products' },
      { table: 'inv_sl' },
      { table: 'customers' }
    ],
    () => void generateReportRef.current?.(),
    700
  ), [startDate, endDate]);
// LAZY LOADING
   useEffect(() => {
     if ((reportType === 'ledger_report' || reportType === 'product_wise') && rawProducts.length === 0) fetchAllProducts();
   }, [reportType, rawProducts.length]);
  // REALTIME SERIAL SEARCH WITH DEBOUNCE
  useEffect(() => {
    if (reportType !== 'serial_history') return;

    const query = serialSearch.trim();
    if (query.length < 2) {
      return;
    }

    const delayDebounce = setTimeout(async () => {
      setLoadingSerials(true);
      try {
        const { data, error } = await supabase
          .from('inv_sl')
          .select('*')
          .ilike('sl_no', `%${query}%`)
          .order('created_at', { ascending: false })
          .limit(100);
        if (!error && data) {
          setInvSerials(data);
        }
      } catch (err) {
        console.error(err);
      }
      setLoadingSerials(false);
    }, 300);

    return () => clearTimeout(delayDebounce);
  }, [serialSearch, reportType]);

  async function fetchAllProducts() {
    const { data } = await supabase.from('products').select('id, name, model, category, house, stock_quantity').order('name', { ascending: true });
    if (data) {
      setRawProducts(data);
      const uniqueProds = [];
      const keys = new Set();
      data.forEach(p => {
        const fullName = `${p.category || ''} ${p.model || ''} ${p.name || ''}`.trim();
        if (!keys.has(fullName)) {
          keys.add(fullName);
          uniqueProds.push({ ...p, fullName });
        }
      });
      setAllProducts(uniqueProds);
    }
  }
const checkIsTransfer = (val) => {
     return val === true || String(val).toLowerCase() === 'true';
   };

    async function generateReport() {
      setLoading(true);
      try {
        let productsList = rawProducts;
        if (productsList.length === 0) {
          const { data: pData } = await supabase
            .from('products')
            .select('id, name, model, category, house, stock_quantity')
            .order('name', { ascending: true });
          if (pData) {
            productsList = pData;
            setRawProducts(pData);
            const uniqueProds = [];
            const keys = new Set();
            pData.forEach(p => {
              const fullName = `${p.category || ''} ${p.model || ''} ${p.name || ''}`.trim();
              if (!keys.has(fullName)) {
                keys.add(fullName);
                uniqueProds.push({ ...p, fullName });
              }
            });
            setAllProducts(uniqueProds);
          }
        }

        // Fetch all chalans in pages to eliminate the 1,000-row limit truncation
        const allChalans = [];
        let fromOffset = 0;
        const PAGE_SIZE = 1000;
        let hasMore = true;

        while (hasMore) {
          const { data: pageData, error: pageErr } = await supabase
            .from('chalans')
            .select(`*, customers(name, phone, address), chalan_items(*, products(name, model, category))`)
            .order('created_at', { ascending: false })
            .range(fromOffset, fromOffset + PAGE_SIZE - 1);

          if (pageErr) throw pageErr;

          if (pageData && pageData.length > 0) {
            allChalans.push(...pageData);
            if (pageData.length < PAGE_SIZE) {
              hasMore = false;
            } else {
              fromOffset += PAGE_SIZE;
            }
          } else {
            hasMore = false;
          }
        }
        
        const startDateTime = new Date(`${startDate}T00:00:00.000Z`).getTime();
        const endDateTime = new Date(`${endDate}T23:59:59.999Z`).getTime();
        const periodChalans = [];
        const extractedTrans = [];
        
        if (allChalans) {
          allChalans.forEach(ch => {
            const chTime = new Date(ch.created_at).getTime();
            const isPast = chTime < startDateTime;
            const isFuture = chTime > endDateTime;
            const isPeriod = !isPast && !isFuture;

            if (isPeriod) periodChalans.push(ch);
            if (!checkIsTransfer(ch.is_in_house) && ch.chalan_items) {
              const chHouse = normalizeHouse(ch.house);
              ch.chalan_items.forEach(item => {
                const pName = `${item.products?.name || ''} - ${item.products?.model || ''}`.trim();
                const cName = ch.customer_name || ch.customers?.name || 'Walk-in';
                if (ch.status === 'paid') {
                  extractedTrans.push({
                    id: `sale_${ch.id}_${item.id}`,
                    date: ch.created_at ? ch.created_at.split('T')[0] : '',
                    timestamp: ch.created_at,
                    product: pName,
                    type: 'out',
                    house: chHouse,
                    quantity: item.quantity,
                    source: item.is_replace ? `Replacement Out: ${cName}` : `Sold to: ${cName}`,
                    ref: `Bill: #${ch.bill_no || 'N/A'} ${ch.chalan_no && ch.chalan_no !== 'N/A' ? `(Chl: ${ch.chalan_no})` : ''}`,
                    isPast,
                    isFuture,
                    isPeriod
                  });
                } else if (ch.status === 'cancelled') {
                  // Cancelled (returned) bills also count as Out
                  // because return creates a ledger 'in' entry that balances this Out.
                  extractedTrans.push({
                    id: `sale_cancelled_${ch.id}_${item.id}`,
                    date: ch.created_at ? ch.created_at.split('T')[0] : '',
                    timestamp: ch.created_at,
                    product: pName,
                    type: 'out',
                    house: chHouse,
                    quantity: item.quantity,
                    source: `Cancelled Sale: ${cName}`,
                    ref: `Bill: #${ch.bill_no || 'N/A'} (Cancelled)`,
                    isPast,
                    isFuture,
                    isPeriod
                  });
                } else if (ch.status === 'hold') {
                  extractedTrans.push({
                    id: `sale_hold_${ch.id}_${item.id}`,
                    date: ch.created_at ? ch.created_at.split('T')[0] : '',
                    timestamp: ch.created_at,
                    product: pName,
                    type: 'out',
                    house: chHouse,
                    quantity: item.quantity,
                    source: `Challan Out: ${cName}`,
                    ref: `Chl: #${ch.chalan_no}`,
                    isPast,
                    isFuture,
                    isPeriod
                  });
                }
              });
            }
            if (checkIsTransfer(ch.is_in_house) && ch.chalan_items && ch.status === 'completed') {
              const fromHouse = normalizeHouse(ch.house);
              const toHouse = normalizeHouse(ch.transfer_to);
              ch.chalan_items.forEach(item => {
                const pName = `${item.products?.name || ''} - ${item.products?.model || ''}`.trim();
                extractedTrans.push({
                  id: `tr_out_${ch.id}_${item.id}`, 
                  date: ch.created_at ? ch.created_at.split('T')[0] : '', 
                  timestamp: ch.created_at, 
                  product: pName, 
                  type: 'out', 
                  house: fromHouse, 
                  quantity: item.quantity, 
                  source: `Transfer Out (To ${toHouse})`, 
                  ref: `Chl: #${ch.chalan_no}`, 
                  isPast, 
                  isFuture, 
                  isPeriod
                });
                extractedTrans.push({
                  id: `tr_in_${ch.id}_${item.id}`, 
                  date: ch.created_at ? ch.created_at.split('T')[0] : '', 
                  timestamp: ch.created_at, 
                  product: pName, 
                  type: 'in', 
                  house: toHouse, 
                  quantity: item.quantity, 
                  source: `Transfer In (From ${fromHouse})`, 
                  ref: `Chl: #${ch.chalan_no}`, 
                  isPast, 
                  isFuture, 
                  isPeriod
                });
              });
            }
          });
        }

        processReportData(periodChalans); 

        // Fetch manual additions from ledger (filter to 'in' type entries only)
        const { data: allLedger, error: ledgerErr } = await supabase
          .from('ledger')
          .select('*')
          .order('date', { ascending: false });

        if (!ledgerErr && allLedger) {
          allLedger.forEach(l => {
            if (l.type === 'out') return; // Exclude manual stock outs from ledger (since they are now fetched from stock_out)
            const isPast = l.date < startDate;
            const isFuture = l.date > endDate;
            const isPeriod = !isPast && !isFuture;

            let resolvedHouse = l.house ? normalizeHouse(l.house) : null;
            if (!resolvedHouse) {
              if (l.source) {
                const srcLower = l.source.toLowerCase();
                if (srcLower.includes('to: nawabpur') || srcLower.includes('to: showroom') || srcLower.includes('from: nawabpur') || srcLower.includes('from: showroom')) {
                  resolvedHouse = 'Showroom';
                } else if (srcLower.includes('to: head office') || srcLower.includes('from: head office')) {
                  resolvedHouse = 'Head Office';
                }
              }
            }
            if (!resolvedHouse && l.product) {
              const targetKey = getStandardKey(l.product);
              const matchingProducts = productsList.filter(p => {
                const fullName = `${p.name || ''} - ${p.model || ''}`.trim();
                return getStandardKey(fullName) === targetKey;
              });
              if (matchingProducts.length > 0) {
                const uniqueHouses = [...new Set(matchingProducts.map(p => normalizeHouse(p.house)).filter(Boolean))];
                if (uniqueHouses.length === 1) {
                  resolvedHouse = uniqueHouses[0];
                }
              }
            }
            if (!resolvedHouse) {
              resolvedHouse = 'Head Office';
            }

            const isCustomerReturn = l.source && l.source.toLowerCase().includes('return');

            extractedTrans.push({
              id: `leg_${l.id}`,
              dbId: l.id, 
              dbTable: 'ledger',
              date: l.date,
              timestamp: l.in || l.date,
              product: l.product,
              type: l.type || 'in',
              house: resolvedHouse,
              quantity: parseInt(l.quantity) || 0,
              source: l.source || 'Import / Manual Entry',
              ref: isCustomerReturn ? 'Customer Return' : 'Manual Entry',
              isPast,
              isFuture,
              isPeriod
            });
          });

          // Legacy partial returns reduced chalan_items.quantity, which made the
          // original paid sale appear smaller than it was. Restore those units to
          // Ledger Out only when the invoice totals confirm the items were reduced.
          // New return rows carry an item marker and keep the original item quantity,
          // so they must not be added a second time.
          const legacyReturnTotals = new Map();
          allLedger.forEach(row => {
            if (row.type !== 'in' || !row.source || /\[item:[^\]]+\]/i.test(row.source)) return;
            const invoiceRef = row.source.match(/Return from Inv: #(.+?)(?: \(To:|$)/i)?.[1]?.trim();
            if (!invoiceRef) return;
            const key = JSON.stringify([invoiceRef, getStandardKey(row.product), normalizeHouse(row.house)]);
            legacyReturnTotals.set(key, (legacyReturnTotals.get(key) || 0) + (Number(row.quantity) || 0));
          });

          allChalans.forEach(ch => {
            if (ch.status !== 'paid' || !ch.chalan_items?.length) return;
            const lineTotal = ch.chalan_items.reduce((sum, item) => {
              const lineAmount = Number(item.total_price);
              return sum + (Number.isFinite(lineAmount) ? lineAmount : (Number(item.quantity) || 0) * (Number(item.unit_price) || 0));
            }, 0);
            if (Math.abs(lineTotal - (Number(ch.total_amount) || 0)) > 0.01) return;

            const invoiceRefs = [ch.bill_no, ch.chalan_no].filter(ref => ref && ref !== 'N/A');
            ch.chalan_items.forEach(item => {
              const productName = `${item.products?.name || ''} - ${item.products?.model || ''}`.trim();
              const legacyReturnedQty = invoiceRefs.reduce((sum, ref) => {
                const key = JSON.stringify([ref, getStandardKey(productName), normalizeHouse(ch.house)]);
                return sum + (legacyReturnTotals.get(key) || 0);
              }, 0);

              if (legacyReturnedQty > 0) {
                const sale = extractedTrans.find(transaction => transaction.id === `sale_${ch.id}_${item.id}`);
                if (sale) sale.quantity += legacyReturnedQty;
              }
            });
          });

          // Older full cancellations could delete chalan_items. In that case the
          // return ledger still proves the returned product and quantity, but the
          // cancelled sale's Out is missing. Recreate that Out only when the
          // cancelled invoice has no matching item row, avoiding double counting.
          const cancelledByRef = new Map();
          allChalans.forEach(ch => {
            if (ch.status !== 'cancelled') return;
            [ch.bill_no, ch.chalan_no].filter(ref => ref && ref !== 'N/A').forEach(ref => {
              const matches = cancelledByRef.get(ref) || [];
              matches.push(ch);
              cancelledByRef.set(ref, matches);
            });
          });

          const recoveredCancelledOuts = new Map();
          allLedger.forEach(row => {
            if (row.type !== 'in' || !row.source || /\[item:[^\]]+\]/i.test(row.source)) return;
            const invoiceRef = row.source.match(/Return from Inv: #(.+?)(?: \(To:|$)/i)?.[1]?.trim();
            const candidates = invoiceRef ? cancelledByRef.get(invoiceRef) || [] : [];
            if (candidates.length !== 1) return;

            const ch = candidates[0];
            const productKey = getStandardKey(row.product);
            const house = normalizeHouse(ch.house);
            const itemStillExists = ch.chalan_items?.some(item => {
              const itemProduct = `${item.products?.name || ''} - ${item.products?.model || ''}`.trim();
              return getStandardKey(itemProduct) === productKey;
            });
            // Older ledger rows do not have a `house` column. Resolve their
            // warehouse from the return source before comparing with the
            // cancelled sale; otherwise missing house defaults to Head Office
            // and showroom cancellation Out movements are skipped.
            const returnHouse = normalizeHouse(row.house || row.source);
            if (itemStillExists || returnHouse !== house) return;

            const key = JSON.stringify([ch.id, productKey, house]);
            const recovered = recoveredCancelledOuts.get(key) || {
              ch,
              product: row.product,
              house,
              quantity: 0
            };
            recovered.quantity += Number(row.quantity) || 0;
            recoveredCancelledOuts.set(key, recovered);
          });

          recoveredCancelledOuts.forEach(({ ch, product, house, quantity }, key) => {
            const txDate = ch.created_at ? ch.created_at.split('T')[0] : '';
            const isPast = txDate < startDate;
            const isFuture = txDate > endDate;
            extractedTrans.push({
              id: `legacy_cancelled_return_out_${key}`,
              date: txDate,
              timestamp: ch.created_at,
              product,
              type: 'out',
              house,
              quantity,
              source: `Cancelled Sale: ${ch.customer_name || 'Walk-in'}`,
              ref: `Bill: #${ch.bill_no || ch.chalan_no} (Recovered from return record)`,
              isPast,
              isFuture,
              isPeriod: !isPast && !isFuture
            });
          });
        }

        // Fetch manual removals from stock_out
        const { data: allStockOut, error: stockOutErr } = await supabase
          .from('stock_out')
          .select('*');

        if (!stockOutErr && allStockOut) {
          allStockOut.forEach(s => {
            const isPast = s.date < startDate;
            const isFuture = s.date > endDate;
            const isPeriod = !isPast && !isFuture;

            let resolvedHouse = s.house ? normalizeHouse(s.house) : null;
            if (!resolvedHouse) {
              if (s.reason) {
                const reasonLower = s.reason.toLowerCase();
                if (reasonLower.includes('to: nawabpur') || reasonLower.includes('to: showroom') || reasonLower.includes('from: nawabpur') || reasonLower.includes('from: showroom')) {
                  resolvedHouse = 'Showroom';
                } else if (reasonLower.includes('to: head office') || reasonLower.includes('from: head office')) {
                  resolvedHouse = 'Head Office';
                }
              }
            }
            if (!resolvedHouse && s.type && s.model) {
              const targetKey = getStandardKey(`${s.type} - ${s.model}`);
              const matchingProducts = productsList.filter(p => {
                const fullName = `${p.name || ''} - ${p.model || ''}`.trim();
                return getStandardKey(fullName) === targetKey;
              });
              if (matchingProducts.length > 0) {
                const uniqueHouses = [...new Set(matchingProducts.map(p => normalizeHouse(p.house)).filter(Boolean))];
                if (uniqueHouses.length === 1) {
                  resolvedHouse = uniqueHouses[0];
                }
              }
            }
            if (!resolvedHouse) {
              resolvedHouse = 'Head Office';
            }

            extractedTrans.push({
              id: `stout_${s.id}`,
              dbId: s.id,
              dbTable: 'stock_out',
              date: s.date,
              timestamp: s.date,
              product: `${s.type} - ${s.model}`,
              type: 'out',
              house: resolvedHouse,
              quantity: parseInt(s.amount) || 0,
              source: s.reason || 'Manual Removal',
              ref: 'Manual Removal',
              isPast,
              isFuture,
              isPeriod
            });
          });
        }

        setAllTransactions(extractedTrans);

      } catch (error) {
        console.error(error);
        alert('রিপোর্ট জেনারেট করতে সমস্যা হয়েছে!');
      }
      setLoading(false);
    }

  generateReportRef.current = generateReport;

  const processReportData = (chalans) => {
    const data = {
      totalBills: 0, totalBillAmount: 0, totalChalans: 0, totalChalanAmount: 0,
      houseStats: { 'Head Office': { bills: 0, amount: 0, products: {} }, 'Showroom': { bills: 0, amount: 0, products: {} } },
      customerStats: {}, productStats: {}, combinedProductStats: {}, totalReplacementQty: 0
    };

    chalans.forEach(ch => {
      const isPaid = ch.status === 'paid';
      const amt = parseFloat(ch.total_amount) || 0;
      const house = ch.house || 'Head Office';

      if (isPaid) {
        data.totalBills += 1; data.totalBillAmount += amt;
        if (!data.houseStats[house]) data.houseStats[house] = { bills: 0, amount: 0, products: {} };
        data.houseStats[house].bills += 1; data.houseStats[house].amount += amt;
      } else if (ch.status === 'hold') {
        data.totalChalans += 1; data.totalChalanAmount += amt;
      }

      if (isPaid && ch.customers) {
        const custName = ch.customers.name || 'Walk-in';
        const custPhone = ch.customers.phone || '';
        const custAddress = ch.customers.address || '';
        const custKey = `${custName}_${custPhone}`; 

        if (!data.customerStats[custKey]) data.customerStats[custKey] = { name: custName, phone: custPhone, address: custAddress, amount: 0, items: [], bills: [] };
        data.customerStats[custKey].amount += amt;
        data.customerStats[custKey].bills.push(ch);
        
        if (ch.chalan_items) {
          ch.chalan_items.forEach(item => {
            if (item.is_replace) return;
            const pName = `${item.products?.category || ''} ${item.products?.model || ''}`.trim();
            data.customerStats[custKey].items.push(`${pName} (${item.quantity} pcs)`);
          });
        }
      }

      if (isPaid && ch.chalan_items) {
        ch.chalan_items.forEach(item => {
          if (item.is_replace) {
            data.totalReplacementQty += Number(item.quantity) || 0;
            return;
          }
          const pName = `${item.products?.category || ''} ${item.products?.model || ''} ${item.products?.name || ''}`.trim();
          const pKey = `${pName}_${house}`; 

          if (!data.productStats[pKey]) data.productStats[pKey] = { name: pName, house: house, qty: 0, total: 0 };
          data.productStats[pKey].qty += item.quantity;
          data.productStats[pKey].total += item.total_price;

          if (!data.combinedProductStats[pName]) {
            data.combinedProductStats[pName] = { 
              name: pName, 
              qty: 0, 
              total: 0,
              category: item.products?.category || '',
              brand: item.products?.name || '',
              model: item.products?.model || ''
            };
          }
          data.combinedProductStats[pName].qty += item.quantity;
          data.combinedProductStats[pName].total += item.total_price;

          if (!data.houseStats[house].products[pName]) data.houseStats[house].products[pName] = { name: pName, qty: 0, total: 0 };
          data.houseStats[house].products[pName].qty += item.quantity;
          data.houseStats[house].products[pName].total += item.total_price;
        });
      }
    });
    setReportData(data);
  };

  const handleCustomerSearch = async (e) => {
    const val = e.target.value;
    const query = val.trim();
    const requestId = ++customerSearchRequestRef.current;
    setCustomerSearch(val);
    if (query.length >= 2) {
      setCustomerSuggestions([]);
      const pattern = `%${query}%`;
      const [nameResult, addressResult, phoneResult] = await Promise.all([
        supabase.from('customers').select('id, name, phone, address').ilike('name', pattern).limit(10),
        supabase.from('customers').select('id, name, phone, address').ilike('address', pattern).limit(10),
        supabase.from('customers').select('id, name, phone, address').ilike('phone', pattern).limit(10)
      ]);
      if (requestId !== customerSearchRequestRef.current) return;
      const matches = [...(nameResult.data || []), ...(addressResult.data || []), ...(phoneResult.data || [])];
      setCustomerSuggestions([...new Map(matches.map(customer => [customer.id, customer])).values()].slice(0, 10));
      setShowSuggestions(true);
    } else if (requestId === customerSearchRequestRef.current) {
      setCustomerSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const selectCustomer = (cust) => { setCustomerSuggestions([cust]); setCustomerSearch(cust.name); setShowSuggestions(false); };

  const handleProductSearchAction = (e) => {
    const val = e.target.value;
    setProductSearch(val);
    if (val.length >= 1) {
      const filtered = allProducts.filter(p => p.fullName?.toLowerCase().includes(val.toLowerCase()));
      setProductSuggestions(filtered.slice(0, 10)); setShowProductSuggestions(true);
    } else setShowProductSuggestions(false);
  };

  const handleLedgerSearchAction = (e) => {
    const val = e.target.value;
    setLedgerSearch(val);
    if (val.length >= 1) {
      const filtered = displayedLedgerSummaryList.map(s => s.product).filter(name => name.toLowerCase().includes(val.toLowerCase()));
      setLedgerSuggestions(filtered.slice(0, 10)); setShowLedgerSuggestions(true);
    } else setShowLedgerSuggestions(false);
  };

  const downloadReportPDF = () => {
    const element = document.getElementById('formal-corporate-portrait-pdf');
    if (!element) return;
    setPdfLoading(true);
    const executeDownload = () => {
      const opt = { margin: 0, filename: `LAMS_POWER_${reportType}_Report_${startDate}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
      element.classList.remove('hidden');
      window.html2pdf().from(element).set(opt).save().then(() => { element.classList.add('hidden'); setPdfLoading(false); }).catch(() => { element.classList.add('hidden'); setPdfLoading(false); });
    };
    if (!window.html2pdf) {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
      script.onload = executeDownload;
      document.head.appendChild(script);
    } else executeDownload();
  };

  const downloadReportExcel = () => {
    let data = [];
    let filename = `LAMS_POWER_${reportType}_Report_${startDate}.xlsx`;
    let sheetName = "Report";

    const reportTitle = getReportTitle();

    if (reportType === 'summary') {
      sheetName = "Summary Report";
      if (sortedCombinedProductStats.length > 0) {
        data = sortedCombinedProductStats.map(prod => ({
          "Product Description": prod.name,
          "Volume (pcs)": prod.qty,
          "Actual Sold (৳)": prod.total
        }));
      }
    } else if (reportType === 'house') {
      sheetName = "House Sales";
      if (reportData && reportData.houseStats) {
        data = Object.keys(reportData.houseStats).map(house => ({
          "House Name": house,
          "Total Bills": reportData.houseStats[house].bills,
          "Gross Amount (৳)": reportData.houseStats[house].amount
        }));
      }
    } else if (reportType === 'product') {
      sheetName = "Product Sales";
      if (sortedCombinedProductStats.length > 0) {
        data = sortedCombinedProductStats.map(prod => {
          const currentMrp = parseFloat(mrps[prod.name]) || 0;
          const minVal = currentMrp * prod.qty;
          const surplus = prod.total - minVal;
          return {
            "Product Description": prod.name,
            "Qty Sold (pcs)": prod.qty,
            "MRP (Unit)": currentMrp,
            "Min Value (৳)": minVal || 0,
            "Actual Sold (৳)": prod.total,
            "Surplus (৳)": surplus || 0
          };
        });
      }
    } else if (reportType === 'customer') {
      sheetName = "Customer Purchase";
      data = filteredCustomers.map(cust => ({
        "Client Name": cust.name,
        "Address": cust.address || '',
        "Phone": cust.phone || '',
        "Total Purchase (৳)": cust.amount
      }));
    } else if (reportType === 'product_wise') {
      sheetName = "Product Wise Summary";
      data = [
        { "Statistic": "Product Searched", "Value": productSearch },
        { "Statistic": "Total Quantity (pcs)", "Value": productWiseStats.totalQty },
        { "Statistic": "Gross Revenue (৳)", "Value": productWiseStats.totalAmount },
        { "Statistic": "Head Office Qty (pcs)", "Value": productWiseStats.hoQty },
        { "Statistic": "Head Office Amount (৳)", "Value": productWiseStats.hoAmount },
        { "Statistic": "Showroom Qty (pcs)", "Value": productWiseStats.showroomQty },
        { "Statistic": "Showroom Amount (৳)", "Value": productWiseStats.showroomAmount }
      ];
    } else if (reportType === 'ledger_report') {
      if (!ledgerSearch) {
        sheetName = "Inventory Ledger";
        data = displayedLedgerSummaryList.map(item => {
          const vals = getActiveTabValues(item);
          return {
            "Inventory Stock Specification": item.product,
            "Opening Stock (pcs)": vals.open,
            "Gross Incoming (+) (pcs)": vals.inp,
            "Gross Outgoing (-) (pcs)": vals.out,
            "Total Sold (pcs)": vals.sold,
            "Closing Stock (pcs)": vals.close
          };
        });
      } else {
        sheetName = `${ledgerSearch.slice(0, 30)} Ledger`;
        data = filteredLedgerHistory.map(l => ({
          "Date": new Date(l.date).toLocaleDateString('bn-BD'),
          "House": l.house,
          "Transaction Type": l.type === 'in' ? 'STOCK IN' : 'SALES OUT',
          "Reference/Source": l.source,
          "Quantity (pcs)": l.quantity
        }));
      }
    } else if (reportType === 'serial_history') {
      sheetName = "Inverter Serials";
      data = invSerials.map(s => {
        const { count, lastDate } = getServiceDetails(s);
        return {
          "Model": s.inv_model || '',
          "Type": s.inv_type || 'Hybrid',
          "Serial Number": s.sl_no,
          "Customer Name": s.customer_name || '',
          "Address": s.address || '',
          "Entry Date": s.created_at ? new Date(s.created_at).toLocaleDateString('bn-BD') : '',
          "Total Service Count": count,
          "Last Service Date": lastDate
        };
      });
    }

    if (data.length === 0) {
      alert("এক্সপোর্ট করার জন্য কোনো ডাটা নেই!");
      return;
    }

    // Build title rows at the top of the spreadsheet
    const titleBlock = [
      ["LAMS POWER"],
      [reportTitle],
      [`Period: ${startDate} to ${endDate}`],
      [] // blank row spacing
    ];

    const ws = XLSX.utils.aoa_to_sheet(titleBlock);
    XLSX.utils.sheet_add_json(ws, data, { origin: "A5" });

    // Auto-fit columns
    const maxCols = Object.keys(data[0] || {}).length;
    const colWidths = Array(maxCols).fill({ wch: 15 });
    colWidths[0] = { wch: 30 }; // Description / Spec usually wide
    ws['!cols'] = colWidths;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, filename);
  };

  const getServiceDetails = (inv) => {
    let count = 0;
    let lastDate = 'N/A';
    for (let i = 1; i <= 10; i++) {
      const dateVal = inv[`serv_${i}_date`];
      if (dateVal && String(dateVal).trim() !== '' && String(dateVal).toLowerCase() !== 'null') {
        count++;
        lastDate = dateVal;
      }
    }
    return { count, lastDate };
  };

  return (
    <div className="w-full max-w-6xl mx-auto pb-12" style={{ fontFamily: "'Inter', 'Hind Siliguri', sans-serif" }}>
      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-5">
      <nav aria-label="Report sections" className="glass-nav rounded-2xl p-3 flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible lg:self-start lg:sticky lg:top-4">
        <p className="hidden lg:block text-[10px] font-black uppercase tracking-widest text-slate-400 px-3 py-2">Reports • Sections</p>
        <div className="flex lg:flex-col gap-2 min-w-max lg:min-w-0">
          {[
            { id: 'summary', label: 'সার্বিক হিসাব (Summary)' },
            { id: 'house', label: 'হাউজ রিপোর্ট (HO vs Showroom)' },
            { id: 'product', label: 'প্রোডাক্ট সেলস রিপোর্ট' },
            { id: 'customer', label: 'কাস্টোমার রিপোর্ট' },
            { id: 'product_wise', label: 'প্রোডাক্ট ওয়াইজ রিপোর্ট' },
            { id: 'ledger_report', label: 'লেজার রিপোর্ট (In & Out)' },
            { id: 'serial_history', label: 'ইনভার্টার সিরিয়াল' },
            { id: 'brand', label: 'প্রোডাক্ট ব্র্যান্ড' },
            { id: 'product_pdf', label: 'মাসিক রিপোর্ট' }
          ].map(tab => (
            <button 
              key={tab.id} onClick={() => { setReportType(tab.id); setCustomerSearch(''); setProductSearch(''); setLedgerSearch(''); setSelectedBrand(''); setSerialSearch(''); setLedgerTab('total'); }}
              className={`lg:w-full lg:text-left min-w-[145px] lg:min-w-0 py-3 px-3 rounded-xl font-bold text-[11px] transition-all ${reportType === tab.id ? 'bg-[#111827] text-white shadow-lg' : 'text-slate-600 hover:bg-white/70'}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      <div className="min-w-0 space-y-4">
      {reportType !== 'brand' && <div className="w-full min-w-0 bg-white p-4 md:p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
        <div className="min-w-0">
          <div className="mb-3">
            <h2 className="text-base font-black text-slate-800">{reportType === 'product_pdf' ? 'রিপোর্টের মাস' : 'রিপোর্টের তারিখের সীমা'}</h2>
            <p className="text-xs text-slate-500 mt-1">{reportType === 'product_pdf' ? 'বছর ও মাস নির্বাচন করুন।' : 'যে সময়ের রিপোর্ট দেখতে চান, শুরু ও শেষের তারিখ দিন।'}</p>
          </div>
          {reportType === 'product_pdf' ? <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-bold text-slate-600">বছর
              <select value={reportYear} onChange={e => selectReportMonth(Number(e.target.value), reportMonth)} className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base font-bold">
                {Array.from({ length: Math.max(10, date.getFullYear() - 2019) }, (_, i) => date.getFullYear() + 1 - i).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-600">মাস
              <select value={reportMonth} onChange={e => selectReportMonth(reportYear, Number(e.target.value))} className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base font-bold">
                {REPORT_MONTHS.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}
              </select>
            </label>
          </div> : <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
            <div className="min-w-0"><label className="text-xs font-bold text-slate-600 mb-1.5 block">শুরুর তারিখ <span className="text-slate-400 font-medium">(From)</span></label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="block w-full min-w-0 max-w-full p-3 text-base bg-white border border-slate-300 rounded-xl font-bold text-slate-800 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100" /></div>
            <div className="min-w-0"><label className="text-xs font-bold text-slate-600 mb-1.5 block">শেষের তারিখ <span className="text-slate-400 font-medium">(To)</span></label><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="block w-full min-w-0 max-w-full p-3 text-base bg-white border border-slate-300 rounded-xl font-bold text-slate-800 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100" /></div>
          </div>}
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
          {reportType !== 'product_pdf' && <button onClick={generateReport} disabled={loading} className="w-full sm:w-auto bg-[#00a3c7] text-white px-8 py-3 h-[48px] rounded-xl font-bold hover:bg-cyan-700 shadow-lg active:scale-95">{loading ? 'জেনারেট হচ্ছে...' : '📊 রিপোর্ট তৈরি'}</button>}
          {reportType !== 'product_pdf' && <>
          <button onClick={downloadReportPDF} disabled={pdfLoading} className="bg-slate-900 hover:bg-orange-600 text-white px-6 py-3 rounded-lg font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-md active:scale-95">
            {pdfLoading ? 'প্রিন্ট ফাইল রেডি হচ্ছে...' : '📥 Download Formal PDF'}
          </button>
          <button onClick={downloadReportExcel} className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-lg font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-md active:scale-95">
            📊 Export to Excel
          </button>
          </>}
        </div>
      </div>}

      {reportType === 'brand' && <ProductBrand />}
      {reportType === 'product_pdf' && <ProductDetailPdf {...monthBounds(reportYear, reportMonth)} />}

      {reportType !== 'brand' && reportType !== 'product_pdf' && reportData && !loading && (
        <div className="bg-white p-6 md:p-8 rounded-2xl border border-slate-200 shadow-sm">
          
          {reportType === 'summary' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-green-50 border p-5 rounded-xl">
                  <p className="text-green-600 font-black text-xs mb-1 uppercase">Total Bills (Paid)</p>
                  <p className="text-2xl font-black text-slate-900">{reportData.totalBills} টি বিল — <span className="text-green-700">{reportData.totalBillAmount} ৳</span></p>
                </div>
                <div className="bg-orange-50 border p-5 rounded-xl">
                  <p className="text-orange-600 font-black text-xs mb-1 uppercase">Total Hold Chalans</p>
                  <p className="text-2xl font-black text-slate-900">{reportData.totalChalans} টি চালান — <span className="text-orange-700">{reportData.totalChalanAmount} ৳</span></p>
                </div>
                <div className="bg-amber-50 border border-amber-200 p-5 rounded-xl">
                  <p className="text-amber-700 font-black text-xs mb-1 uppercase">Replacement • stock-out</p>
                  <p className="text-2xl font-black text-slate-900">{reportData.totalReplacementQty} pcs</p>
                </div>
              </div>
              <div className="border rounded-xl overflow-hidden mt-4">
                <div className="bg-slate-50 p-4 border-b font-black text-xs text-slate-600 uppercase">Head Office + Showroom প্রোডাক্ট সেলস ব্রেকডাউন</div>
                <table className="w-full text-left text-xs">
                  <thead><tr className="bg-white font-black text-slate-400 border-b uppercase"><th className="p-3">Product Model</th><th className="p-3 text-center">Total Quantity</th><th className="p-3 text-right">Total Amount</th></tr></thead>
                  <tbody className="divide-y font-bold">{sortedCombinedProductStats.map((prod, i) => (<tr key={i} className="hover:bg-slate-50"><td className="p-3">{prod.name}</td><td className="p-3 text-center text-blue-600">{prod.qty} pcs</td><td className="p-3 text-right text-slate-900">{prod.total} ৳</td></tr>))}</tbody>
                </table>
              </div>
            </div>
          )}

          {reportType === 'house' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {Object.keys(reportData.houseStats).map((house, idx) => (
                <div key={idx} className="border p-5 rounded-xl bg-slate-50/50 flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between items-center border-b pb-2 mb-3">
                      <h3 className="text-lg font-black text-slate-800">{house}</h3>
                      <span className="bg-blue-100 text-blue-700 font-black px-2 py-0.5 rounded text-[10px] uppercase">{reportData.houseStats[house].bills} Bills</span>
                    </div>
                    <div className="bg-white border rounded-xl overflow-hidden mb-4">
                      <table className="w-full text-left text-[11px] divide-y divide-slate-100">
                        <thead><tr className="bg-slate-50 font-black text-slate-400 uppercase"><th className="p-2">Product</th><th className="p-2 text-center">Qty</th><th className="p-2 text-right">Total</th></tr></thead>
                        <tbody className="divide-y font-bold text-slate-700">
                          {Object.values(reportData.houseStats[house].products).map((p, i) => (<tr key={i} className="hover:bg-slate-50"><td className="p-2 truncate max-w-[150px]">{p.name}</td><td className="p-2 text-center text-purple-600">{p.qty} pcs</td><td className="p-2 text-right">{p.total} ৳</td></tr>))}
                          {Object.keys(reportData.houseStats[house].products).length === 0 && (<tr><td colSpan="3" className="p-3 text-center text-slate-400 italic">কোনো মালামাল বিক্রয় হয়নি</td></tr>)}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <p className="text-sm font-black text-slate-800 flex justify-between border-t pt-2 mt-2"><span>মোট রেভিনিউ:</span> <span className="text-blue-600 text-base">{reportData.houseStats[house].amount} ৳</span></p>
                </div>
              ))}
            </div>
          )}

          {reportType === 'product' && (
            <div className="overflow-x-auto border rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 uppercase font-black text-slate-500 border-b"><th className="p-4">Product Description</th><th className="p-4 text-center">Qty Sold</th><th className="p-4 text-center w-32">MRP (Unit)</th><th className="p-4 text-right">Min Value</th><th className="p-4 text-right">Actual Sold</th><th className="p-4 text-right">Surplus</th></tr>
                </thead>
                <tbody className="divide-y">
                  {sortedCombinedProductStats.map((prod, idx) => {
                    const currentMrp = parseFloat(mrps[prod.name]) || 0;
                    const minVal = currentMrp * prod.qty;
                    const surplus = prod.total - minVal;
                    return (
                      <tr key={idx} className="hover:bg-slate-50/50">
                        <td className="p-4 font-bold text-slate-800">{prod.name}</td>
                        <td className="p-4 text-center font-black text-blue-600">{prod.qty} pcs</td>
                        <td className="p-4 text-center"><input type="number" value={mrps[prod.name] || ''} onChange={(e) => setMrps({ ...mrps, [prod.name]: e.target.value })} className="w-20 p-1 bg-slate-50 border text-center font-bold text-xs rounded" placeholder="0" /></td>
                        <td className="p-4 text-right font-semibold text-slate-500">{currentMrp > 0 ? `${minVal} ৳` : '—'}</td>
                        <td className="p-4 text-right font-black text-slate-900">{prod.total} ৳</td>
                        <td className="p-4 text-right font-black">{currentMrp > 0 ? <span className={surplus >= 0 ? 'text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded' : 'text-rose-600 bg-rose-50 px-2 py-0.5 rounded'}>{surplus >= 0 ? `+${surplus}` : surplus} ৳</span> : <span className="text-slate-400 italic">Set MRP</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {reportType === 'customer' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-slate-50 p-4 rounded-xl border">
                <div className="relative">
                  <label className="text-[10px] font-black text-slate-400 block mb-1 uppercase">🔍 কাস্টোমার সার্চ (নাম/ঠিকানা/মোবাইল)</label>
                  <input type="text" value={customerSearch} onChange={handleCustomerSearch} placeholder="নাম, ঠিকানা বা মোবাইলের অংশ লিখুন..." className="w-full p-3 bg-white border rounded-xl font-bold text-xs outline-none focus:border-blue-500" />
                  {showSuggestions && customerSuggestions.length > 0 && (
                    <div className="absolute left-0 w-full mt-1 bg-white border rounded-xl shadow-xl z-50 overflow-hidden max-h-48 overflow-y-auto text-xs font-bold">{customerSuggestions.map(c => (<div key={c.id} onClick={() => selectCustomer(c)} className="p-3 border-b hover:bg-blue-50/40 cursor-pointer"><span>{c.name || 'নাম নেই'} — {c.phone || 'মোবাইল নেই'}</span>{c.address && <span className="block mt-1 text-[10px] font-medium text-slate-500">{c.address}</span>}</div>))}</div>
                  )}
                </div>
              </div>
              <div className="border rounded-xl overflow-hidden bg-white shadow-sm">
                <div className="bg-slate-900 text-white font-black text-[10px] tracking-wider uppercase p-3.5">নির্ধারিত তারিখের কেনাকাটার তালিকা ({startDate} থেকে {endDate})</div>
                <div className="overflow-x-auto max-h-[500px] overflow-y-auto custom-scrollbar">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead><tr className="bg-slate-50 border-b font-black text-slate-400 uppercase"><th className="p-4">কাস্টোমারের নাম</th><th className="p-4">ঠিকানা</th><th className="p-4">মোবাইল নাম্বার</th><th className="p-4 text-right">মোট পারচেজ ভলিউম</th></tr></thead>
                    <tbody className="divide-y font-bold text-slate-700">
                      {filteredCustomers.map((cust, i) => (
                        <tr key={i} onClick={() => setSelectedCustomerBills(cust)} className="hover:bg-blue-50/40 cursor-pointer transition-colors group">
                          <td className="p-4 text-slate-900 font-black group-hover:text-blue-600 transition-colors flex items-center gap-2"><span>👤 {cust.name}</span><span className="text-[9px] font-black uppercase text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity ml-1">Detail ➔</span></td>
                          <td className="p-4 text-slate-500 max-w-[220px] truncate" title={cust.address}>{cust.address || '—'}</td>
                          <td className="p-4 text-slate-500 font-mono">{cust.phone || '—'}</td>
                          <td className="p-4 text-right text-emerald-600 font-black text-sm">{cust.amount} ৳</td>
                        </tr>
                      ))}
                      {filteredCustomers.length === 0 && (
                        <tr><td colSpan="4" className="p-8 text-center text-slate-400 italic">এই সময়ের মধ্যে কোনো কাস্টমার রেকর্ড নেই।</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {reportType === 'product_wise' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-slate-50 p-4 rounded-xl border">
                <div className="relative">
                  <label className="text-[10px] font-black text-slate-400 block mb-1 uppercase">🔍 প্রোডাক্ট সার্চ (নাম/মডেল)</label>
                  <input type="text" value={productSearch} onChange={handleProductSearchAction} onFocus={() => productSearch && setShowProductSuggestions(true)} onBlur={() => setTimeout(() => setShowProductSuggestions(false), 200)} placeholder="যেমন: Solar Panel..." className="w-full p-3 bg-white border rounded-xl font-bold text-xs outline-none focus:border-blue-500" />
                  {showProductSuggestions && productSuggestions.length > 0 && (
                    <div className="absolute left-0 w-full mt-1 bg-white border rounded-xl shadow-xl z-50 overflow-hidden max-h-48 overflow-y-auto text-xs font-bold">{productSuggestions.map((p, i) => (<div key={i} onClick={() => { setProductSearch(p.fullName); setShowProductSuggestions(false); }} className="p-3 border-b hover:bg-orange-50 cursor-pointer">📦 {p.fullName}</div>))}</div>
                  )}
                </div>
              </div>
              {productSearch ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-slate-900 text-white p-6 rounded-2xl flex flex-col justify-between"><p className="text-orange-400 font-black text-xs uppercase tracking-widest mb-1">মোট বিক্রয় ভলিউম (Total Quantity)</p><h3 className="text-3xl font-black">{productWiseStats.totalQty} pcs</h3></div>
                    <div className="bg-blue-600 text-white p-6 rounded-2xl flex flex-col justify-between"><p className="text-blue-100 font-black text-xs uppercase tracking-widest mb-1">মোট বিক্রয় মূল্য (Gross Revenue)</p><h3 className="text-3xl font-black">{productWiseStats.totalAmount} ৳</h3></div>
                  </div>
                  <div className="border rounded-2xl overflow-hidden bg-white shadow-sm">
                    <div className="bg-slate-100 p-4 border-b font-black text-xs text-slate-700 uppercase tracking-wider">🏢 হাউজ ভিত্তিক বিক্রয়ের বিবরণ (HO vs Showroom)</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x font-bold">
                      <div className="p-6 space-y-2"><p className="text-sm font-black text-slate-800 flex items-center gap-2">🏠 Head Office (HO)</p><p className="text-xs text-slate-500">বিক্রয় পরিমাণ: <span className="text-slate-800 font-black text-sm">{productWiseStats.hoQty} pcs</span></p><p className="text-xs text-slate-500">মোট মূল্য: <span className="text-blue-600 font-black text-sm">{productWiseStats.hoAmount} ৳</span></p></div>
                      <div className="p-6 space-y-2"><p className="text-sm font-black text-slate-800 flex items-center gap-2">🏪 Showroom</p><p className="text-xs text-slate-500">বিক্রয় পরিমাণ: <span className="text-slate-800 font-black text-sm">{productWiseStats.showroomQty} pcs</span></p><p className="text-xs text-slate-500">মোট মূল্য: <span className="text-blue-600 font-black text-sm">{productWiseStats.showroomAmount} ৳</span></p></div>
                    </div>
                  </div>
                </div>
              ) : (<div className="text-center py-16 border border-dashed rounded-2xl text-slate-400 font-medium italic text-xs">সার্চ করে প্রোডাক্ট সিলেক্ট করুন।</div>)}
            </div>
          )}

          {reportType === 'ledger_report' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-slate-50 p-4 rounded-xl border">
                <div>
                  <label className="text-[10px] font-black text-slate-400 block mb-1 uppercase">🏷️ ব্র্যান্ড ফিল্টার (Brand)</label>
                  <select value={selectedBrand} onChange={(e) => { setSelectedBrand(e.target.value); setLedgerSearch(''); }} className="w-full p-3 bg-white border rounded-xl font-bold text-xs text-slate-700 outline-none cursor-pointer focus:border-blue-500">
                    <option value="">সকল ব্র্যান্ড (All Brands)</option>
                    {uniqueBrands.map((brand, i) => (<option key={i} value={brand}>{brand}</option>))}
                  </select>
                </div>
                <div className="relative">
                  <label className="text-[10px] font-black text-slate-400 block mb-1 uppercase">🔍 ইনপুট প্রোডাক্ট সার্চ (লেজার)</label>
                  <input type="text" value={ledgerSearch} onChange={handleLedgerSearchAction} onFocus={() => ledgerSearch && setShowLedgerSuggestions(true)} onBlur={() => setTimeout(() => setShowLedgerSuggestions(false), 200)} placeholder="যেমন: Inhenergy..." className="w-full p-3 bg-white border rounded-xl font-bold text-xs outline-none focus:border-blue-500" />
                  {showLedgerSuggestions && ledgerSuggestions.length > 0 && (
                    <div className="absolute left-0 w-full mt-1 bg-white border rounded-xl shadow-xl z-50 overflow-hidden max-h-48 overflow-y-auto text-xs font-bold">{ledgerSuggestions.map((name, i) => (<div key={i} onClick={() => { setLedgerSearch(name); setShowLedgerSuggestions(false); }} className="p-3 border-b hover:bg-orange-50 cursor-pointer">📦 {name}</div>))}</div>
                  )}
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 block mb-1 uppercase">📋 লেজার ড্রপডাউন সিলেকশন</label>
                  <select value={ledgerSearch} onChange={(e) => setLedgerSearch(e.target.value)} className="w-full p-3 bg-white border rounded-xl font-bold text-xs text-slate-700 outline-none cursor-pointer focus:border-blue-500">
                    <option value="">লিস্টের সকল প্রোডাক্ট খতিয়ান সামারি (In & Out Summary)</option>
                    {displayedLedgerSummaryList.map((item, i) => (<option key={i} value={item.product}>{item.product}</option>))}
                  </select>
                </div>
              </div>

              {/* 🔴 নতুন যোগ করা ৩টি সাব-ট্যাব */}
              <div className="flex bg-slate-100 p-1 rounded-xl w-full md:w-fit mt-2 mb-4">
                <button onClick={() => setLedgerTab('total')} className={`flex-1 md:px-6 py-2.5 rounded-lg font-black text-[11px] uppercase tracking-wider transition-all ${ledgerTab === 'total' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>মোট স্টক (Total)</button>
                <button onClick={() => setLedgerTab('ho')} className={`flex-1 md:px-6 py-2.5 rounded-lg font-black text-[11px] uppercase tracking-wider transition-all ${ledgerTab === 'ho' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>হেড অফিস (HO)</button>
                <button onClick={() => setLedgerTab('showroom')} className={`flex-1 md:px-6 py-2.5 rounded-lg font-black text-[11px] uppercase tracking-wider transition-all ${ledgerTab === 'showroom' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>শোরুম</button>
              </div>

              {!ledgerSearch ? (
                <div className="border rounded-xl overflow-hidden bg-white shadow-sm">
                  <div className="bg-slate-900 text-white font-black text-[10px] tracking-wider uppercase p-3.5 flex justify-between">
                    <span>স্টক ইন-আউট সার্বিক খতিয়ান তালিকা ({startDate} থেকে {endDate}) • {ledgerTab === 'total' ? 'All' : ledgerTab === 'ho' ? 'Head Office' : 'Showroom'}</span>
                  </div>
                  <div className="overflow-x-auto max-h-[600px] overflow-y-auto custom-scrollbar">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 z-10 shadow-sm">
                        <tr className="bg-slate-50 border-b font-black text-slate-400 uppercase">
                          <th className="p-4 bg-slate-50">প্রোডাক্ট এর বিবরণ (নাম ও মডেল)</th>
                          <th className="p-4 text-center bg-slate-100 text-slate-600">ওপেনিং স্টক</th>
                          <th className="p-4 text-center w-32 text-emerald-600 bg-emerald-50">মোট ইন (+)</th>
                          <th className="p-4 text-center w-32 text-rose-600 bg-rose-50">মোট আউট (-)</th>
                          <th className="p-4 text-center w-32 text-orange-600 bg-orange-50">মোট বিক্রি</th>
                          <th className="p-4 text-center text-blue-600 bg-blue-50">ক্লোজিং স্টক</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y font-bold text-slate-700">
                        {displayedLedgerSummaryList.map((item, i) => {
                          const vals = getActiveTabValues(item);
                          return (
                            <tr key={i} onClick={() => setLedgerSearch(item.product)} className="hover:bg-orange-50/30 cursor-pointer transition-colors">
                              <td className="p-4 text-slate-900 font-black">📦 {item.product}</td>
                              <td className="p-4 text-center font-black text-slate-500">{vals.open} PCS</td>
                              <td className="p-4 text-center text-emerald-600">{vals.inp} PCS</td>
                              <td className="p-4 text-center text-rose-600">{vals.out} PCS</td>
                              <td className="p-4 text-center text-orange-600">{vals.sold} PCS</td>
                              <td className="p-4 text-center font-black text-blue-600">{vals.close} PCS</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-between items-center bg-orange-50 p-4 rounded-xl border border-orange-100">
                    <p className="text-xs font-black text-orange-700 flex flex-col md:flex-row md:items-center gap-1">
                      <span>🎯 খতিয়ান ট্র্যাক:</span> 
                      <span className="text-sm font-black text-slate-900 md:ml-1">{ledgerSearch}</span>
                    </p>
                    <button onClick={() => setLedgerSearch('')} className="text-xs font-bold text-slate-500 bg-white border border-slate-300 px-3 py-1.5 rounded-lg shadow-sm hover:bg-slate-50 active:scale-95 transition-all">← সার্বিক তালিকা</button>
                  </div>
                  
                  {selectedSummary && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4 mb-4">
                      {(() => {
                        const vals = getActiveTabValues(selectedSummary);
                        return (
                          <>
                            <div className="bg-slate-100 p-4 rounded-xl text-center border">
                              <p className="text-[10px] uppercase font-black text-slate-400 mb-1">শুরুর স্টক (Opening)</p>
                              <p className="text-xl font-black text-slate-800">{vals.open} PCS</p>
                            </div>
                            <div className="bg-emerald-50 p-4 rounded-xl text-center border border-emerald-100">
                              <p className="text-[10px] uppercase font-black text-emerald-600 mb-1">মোট ইন (+)</p>
                              <p className="text-xl font-black text-emerald-700">{vals.inp} PCS</p>
                            </div>
                            <div className="bg-rose-50 p-4 rounded-xl text-center border border-rose-100">
                              <p className="text-[10px] uppercase font-black text-rose-600 mb-1">মোট আউট (-)</p>
                              <p className="text-xl font-black text-rose-700">{vals.out} PCS</p>
                            </div>
                            <div className="bg-blue-50 p-4 rounded-xl text-center border border-blue-100">
                              <p className="text-[10px] uppercase font-black text-blue-600 mb-1">শেষ স্টক (Closing)</p>
                              <p className="text-xl font-black text-blue-700">{vals.close} PCS</p>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}

                  <div className="overflow-x-auto border rounded-xl bg-white">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                          <th className="p-4">তারিখ (Date)</th>
                          <th className="p-4 text-center">হাউজ (House)</th>
                          <th className="p-4 text-center">লেনদেনের ধরন</th>
                          <th className="p-4">রেফারেন্স / সোর্স (Ref/Source)</th>
                          <th className="p-4 text-right pr-8">পরিমাণ (Qty)</th>
                          <th className="p-4 text-center">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y font-bold text-slate-700">
                        {filteredLedgerHistory.map((l, i) => (
                          <tr key={i} className="hover:bg-slate-50 transition-colors">
                            <td className="p-4 whitespace-nowrap">📅 {new Date(l.date).toLocaleDateString('bn-BD')}</td>
                            <td className="p-4 text-center">
                              <span className={`px-2 py-1 rounded text-[9px] font-black uppercase ${l.house === 'Showroom' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                                {l.house}
                              </span>
                            </td>
                            <td className="p-4 text-center whitespace-nowrap">
                              <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase ${l.type === 'in' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                {l.type === 'in' ? 'স্টক ইন (+)' : 'স্টক আউট (-)'}
                              </span>
                            </td>
                            <td className="p-4">
                              <p className="text-slate-800">{l.source?.replace(/\s*\[item:[^\]]+\]/i, '') || l.source}</p>
                              {l.ref && <p className="text-[10px] text-slate-400 font-mono mt-0.5">{l.ref}</p>}
                            </td>
                            <td className="p-4 text-right pr-8 font-black text-sm whitespace-nowrap">
                              <span className={l.type === 'in' ? 'text-green-600' : 'text-red-600'}>
                                {l.type === 'in' ? `+${l.quantity}` : `-${l.quantity}`} PCS
                              </span>
                            </td>
                            <td className="p-4 text-center">
                              <button 
                                onClick={async () => {
                                  if (!l.dbId) return alert("চালান বা বিল থেকে আসা এন্ট্রিগুলো এখান থেকে ডিলিট করা যাবে না। 'পেমেন্ট ও চালান' সেকশন থেকে ডিলিট বা রিটার্ন করুন।");
                                  if (window.confirm("এই ম্যানুয়াল এন্ট্রিটি মুছে ফেললে ডাটাবেজ থেকে চিরতরে চলে যাবে। নিশ্চিত?")) {
                                    try {
                                      const tableName = l.dbTable || 'ledger';
                                      const { error } = await supabase.from(tableName).delete().eq('id', l.dbId);
                                      if (error) throw error;
                                      alert("রেকর্ড মুছে ফেলা হয়েছে!");
                                      generateReport();
                                    } catch { alert("মুছতে সমস্যা হয়েছে!"); }
                                  }
                                }}
                                className={`text-red-500 hover:text-red-700 font-black px-2 ${!l.dbId ? 'opacity-30 cursor-not-allowed' : ''}`}
                                disabled={!l.dbId}
                              >
                                🗑️ ডিলিট
                              </button>
                            </td>
                          </tr>
                        ))}
                        {filteredLedgerHistory.length === 0 && (<tr><td colSpan="6" className="p-8 text-center text-slate-400 italic">কোনো রেকর্ড পাওয়া যায়নি</td></tr>)}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
          
          {reportType === 'serial_history' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="bg-slate-50 p-4 rounded-xl border">
                <label className="text-[10px] font-black text-slate-400 block mb-1 uppercase">🔍 ইনভার্টার সিরিয়াল সার্চ</label>
                <input 
                  type="text" 
                  value={serialSearch} 
                  onChange={(e) => {
                    setSerialSearch(e.target.value);
                    if (e.target.value.trim().length < 2) setInvSerials([]);
                  }}
                  placeholder="সিরিয়ালের কিছু ডিজিট লিখুন..." 
                  className="w-full p-3 bg-white border rounded-xl font-bold text-xs outline-none focus:border-blue-500" 
                />
              </div>
              <div className="border rounded-xl overflow-hidden bg-white shadow-sm">
                <div className="bg-slate-900 text-white font-black text-[10px] tracking-wider uppercase p-3.5">
                  ইনভার্টার সিরিয়াল ও কাস্টমার রেকর্ড
                </div>
                <div className="overflow-x-auto max-h-[500px] overflow-y-auto custom-scrollbar">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b font-black text-slate-400 uppercase">
                        <th className="p-4">মডেল নাম</th>
                        <th className="p-4">সিরিয়াল নাম্বার</th>
                        <th className="p-4">কাস্টোমার নাম</th>
                        <th className="p-4">ঠিকানা</th>
                        <th className="p-4 text-center">এন্ট্রি তারিখ</th>
                        <th className="p-4 text-center">মোট সার্ভিস</th>
                        <th className="p-4 text-center">সর্বশেষ সার্ভিস</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y font-bold text-slate-700">
                      {serialSearch.trim().length < 2 ? (
                        <tr><td colSpan="7" className="p-8 text-center text-slate-400 italic">সিরিয়াল খুঁজতে কমপক্ষে ২ টি অক্ষর টাইপ করুন...</td></tr>
                      ) : loadingSerials ? (
                        <tr><td colSpan="7" className="p-8 text-center text-slate-400 italic">খোঁজা হচ্ছে...</td></tr>
                      ) : invSerials.length === 0 ? (
                        <tr><td colSpan="7" className="p-8 text-center text-slate-400 italic">কোনো সিরিয়াল পাওয়া যায়নি</td></tr>
                      ) : (
                        invSerials.map((s, i) => {
                          const { count, lastDate } = getServiceDetails(s);
                          return (
                            <tr key={i} className="hover:bg-slate-50 transition-colors">
                              <td className="p-4">
                                {s.inv_model || 'N/A'} 
                                <span className="text-[10px] text-slate-400 ml-1.5 uppercase font-black">({s.inv_type || 'Hybrid'})</span>
                              </td>
                              <td className="p-4 font-mono text-blue-600">{s.sl_no}</td>
                              <td className="p-4">{s.customer_name || 'N/A'}</td>
                              <td className="p-4 truncate max-w-[150px]" title={s.address}>{s.address || 'ঠিকানা নেই'}</td>
                              <td className="p-4 text-center text-slate-500">{s.created_at ? new Date(s.created_at).toLocaleDateString('bn-BD') : 'N/A'}</td>
                              <td className="p-4 text-center">
                                <span className={`px-3 py-1 rounded-lg text-[10px] uppercase tracking-widest ${count > 0 ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
                                  {count} বার
                                </span>
                              </td>
                              <td className="p-4 text-center text-slate-500">{lastDate}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

        </div>
      )}

      {/* 🏛️ ডাইনামিক এ৪ পোর্ট্রেট ফরমাল PDF লেআউট (Hidden) */}
      <div id="formal-corporate-portrait-pdf" className="hidden bg-white text-slate-900 mx-auto" style={{ width: '210mm', padding: '20mm 15mm', boxSizing: 'border-box', fontFamily: "Times New Roman, serif", lineHeight: '1.4' }}>
        <div className="pb-4 mb-6 flex justify-between items-start" style={{ borderBottom: '2px solid #0f172a' }}>
          <div><h1 className="text-3xl font-bold tracking-tight uppercase">LAMS POWER</h1><p className="text-[10px] text-slate-500 font-bold uppercase mt-0.5">Corporate Office: Alobdi Eidgah, Mirpur 12, Dhaka, Bangladesh</p></div>
          <div className="text-right"><div className="border border-slate-900 px-4 py-1 bg-slate-50 font-bold text-xs uppercase tracking-wider">{getReportTitle()}</div><p className="text-[10px] text-slate-700 mt-2 font-bold">Period: {startDate} to {endDate}</p></div>
        </div>
        <div className="border border-slate-300 py-3 my-4 grid grid-cols-3 text-center text-[10px] font-bold uppercase bg-slate-50">
          <div className="border-r"><span className="text-[9px] text-slate-400 block mb-0.5">Target Value (MRP)</span><span>{totals.totalMinAllowed} ৳</span></div>
          <div className="border-r"><span className="text-[9px] text-slate-400 block mb-0.5">Actual Realized Revenue</span><span>{totals.totalActualSold} ৳</span></div>
          <div><span className="text-[9px] text-slate-400 block mb-0.5">Net Margin Surplus</span><span>+{totals.totalSurplus} ৳</span></div>
        </div>
        <div className="mt-6">
          <table className="w-full text-left text-[10px] border-collapse">
            {(reportType === 'summary' || reportType === 'product') && (
              <>
                <thead><tr className="border-b border-slate-800 uppercase text-slate-500 font-bold"><th className="pb-2 w-2/5">Product Description Specification</th><th className="pb-2 text-center">Volume</th><th className="pb-2 text-right">Actual Sold</th></tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedCombinedProductStats.map((prod, idx) => (
                    <tr key={idx} className="hover:bg-slate-50"><td className="py-2 font-semibold">{prod.name}</td><td className="py-2 text-center font-bold">{prod.qty} pcs</td><td className="py-2 text-right font-bold">{prod.total} ৳</td></tr>
                  ))}
                </tbody>
              </>
            )}
            {reportType === 'house' && (
              <>
                <thead><tr className="border-b border-slate-800 uppercase text-slate-500 font-bold"><th className="pb-2">Source House Location</th><th className="pb-2 text-center">Total Document Bills</th><th className="pb-2 text-right">Gross Generated Revenue</th></tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {Object.keys(reportData?.houseStats || {}).map((house, idx) => (
                    <tr key={idx} className="hover:bg-slate-50"><td className="py-3 font-semibold">🏢 {house}</td><td className="py-3 text-center font-bold">{reportData?.houseStats?.[house]?.bills || 0} Bills</td><td className="py-3 text-right font-black text-blue-900">{reportData?.houseStats?.[house]?.amount || 0} ৳</td></tr>
                  ))}
                </tbody>
              </>
            )}
            {reportType === 'customer' && (
              <>
                <thead><tr className="border-b border-slate-800 uppercase text-slate-500 font-bold"><th className="pb-2">Client Identity Name</th><th className="pb-2">Address</th><th className="pb-2 text-center">Contact Mobile No</th><th className="pb-2 text-right">Cumulative Sales Volume</th></tr></thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredCustomers.map((cust, idx) => (
                    <tr key={idx} className="hover:bg-slate-50"><td className="py-2 font-semibold">👤 {cust.name}</td><td className="py-2">{cust.address || '—'}</td><td className="py-2 text-center font-mono">{cust.phone || '—'}</td><td className="py-2 text-right font-black text-emerald-700">{cust.amount} ৳</td></tr>
                  ))}
                </tbody>
              </>
            )}
            {reportType === 'ledger_report' && (
              <>
                {(!ledgerSearch) ? (
                  <>
                    <thead><tr className="border-b border-slate-800 uppercase text-slate-500 font-bold"><th className="pb-2">Inventory Stock Specification</th><th className="pb-2 text-center">Opening Stock</th><th className="pb-2 text-center">Gross Incoming (+)</th><th className="pb-2 text-center">Gross Outgoing (-)</th><th className="pb-2 text-center">Total Sold</th><th className="pb-2 text-center">Closing Stock</th></tr></thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayedLedgerSummaryList.map((item, idx) => {
                        const vals = getActiveTabValues(item);
                        return (
                          <tr key={idx} className="hover:bg-slate-50"><td className="py-2 font-semibold">📦 {item.product}</td><td className="py-2 text-center text-slate-500 font-bold">{vals.open} PCS</td><td className="py-2 text-center text-green-600 font-bold">{vals.inp} PCS</td><td className="py-2 text-center text-red-600 font-bold">{vals.out} PCS</td><td className="py-2 text-center text-orange-600 font-bold">{vals.sold} PCS</td><td className="py-2 text-center text-blue-600 font-bold">{vals.close} PCS</td></tr>
                        );
                      })}
                    </tbody>
                  </>
                ) : (
                  <>
                    <thead><tr className="border-b border-slate-800 uppercase text-slate-500 font-bold"><th className="pb-2">Transaction Timestamp</th><th className="pb-2 text-center">Movement Type</th><th className="pb-2 text-center">Reference Log Info</th><th className="pb-2 text-right">Volume</th></tr></thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredLedgerHistory.map((l, idx) => (
                        <tr key={idx} className="hover:bg-slate-50"><td className="py-2">📅 {new Date(l.date).toLocaleDateString('bn-BD')}</td><td className="py-2 text-center uppercase font-bold">{l.type === 'in' ? 'STOCK IN' : 'SALES OUT'}</td><td className="py-2 text-center text-slate-500">{l.source?.replace(/\s*\[item:[^\]]+\]/i, '') || l.source}</td><td className="py-2 text-right font-bold">{l.type === 'in' ? `+${l.quantity}` : `-${l.quantity}`} PCS</td></tr>
                      ))}
                    </tbody>
                  </>
                )}
              </>
            )}
            <tfoot>
              <tr className="border-t border-b border-slate-800 font-bold text-slate-900 uppercase bg-slate-100">
                <td className="py-2 text-right font-bold" colSpan={reportType === 'ledger_report' && !ledgerSearch ? 5 : (reportType === 'ledger_report' && ledgerSearch ? 3 : (reportType === 'customer' ? 3 : 2))}>Grand Valuation Totals:</td>
                <td className="py-2 text-right font-bold text-blue-900">
                  {reportType === 'ledger_report' ? (ledgerSearch ? `${filteredLedgerHistory.reduce((s,c)=>s+c.quantity, 0)} PCS` : `-`) : `${totals.totalActualSold} ৳`}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="mt-20 grid grid-cols-3 gap-8 text-center text-[8px] uppercase tracking-wider text-slate-400 font-bold">
          <div><div className="border-t border-slate-300 pt-1.5 mx-4">Prepared By (Accounts)</div></div>
          <div><div className="border-t border-slate-300 pt-1.5 mx-4">Verified By (Auditor)</div></div>
          <div><div className="border-t border-slate-900 pt-1.5 mx-4 text-slate-900 font-bold">Authorized Approval (CEO)</div></div>
        </div>
      </div>

      {selectedCustomerBills && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-[2.5rem] p-6 md:p-8 w-full max-w-4xl max-h-[90vh] shadow-2xl flex flex-col animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-slate-100">
              <div><p className="text-[10px] font-black text-blue-500 uppercase tracking-widest mb-1">কাস্টোমার অর্ডার হিস্ট্রি</p><h3 className="text-2xl font-black text-slate-800">👤 {selectedCustomerBills.name}</h3><p className="text-sm font-bold text-slate-500 mt-1">📞 {selectedCustomerBills.phone}{selectedCustomerBills.address ? ` • ${selectedCustomerBills.address}` : ''}</p></div>
              <div className="flex flex-col items-end gap-2"><button onClick={() => setSelectedCustomerBills(null)} className="w-10 h-10 bg-slate-100 rounded-full hover:bg-red-500 hover:text-white font-bold flex items-center justify-center">✕</button><span className="text-xs font-black text-green-600 bg-green-50 px-3 py-1 rounded-md">Total Paid: {selectedCustomerBills.amount} ৳</span></div>
            </div>
            <div className="overflow-y-auto pr-2 custom-scrollbar flex-1 space-y-6">
              {selectedCustomerBills.bills.map((bill, i) => (
                <div key={i} className="bg-slate-50 border border-slate-200 p-5 md:p-6 rounded-3xl">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-4">
                    <div><div className="flex items-center gap-2 mb-1"><span className="bg-green-600 text-white text-[8px] font-black uppercase px-2 py-0.5 rounded-full">Paid</span><p className="font-black text-slate-900 text-lg">#{bill.bill_no || 'N/A'}</p></div><p className="text-[10px] font-bold text-slate-400 uppercase">Ref Chalan: {bill.chalan_no}</p></div>
                    <div className="md:text-right"><p className="font-black text-slate-800 text-xl">{bill.total_amount} ৳</p><p className="text-[10px] font-bold text-slate-400 uppercase">{new Date(bill.created_at).toLocaleDateString()} • via {bill.payment_method}</p></div>
                  </div>
                  <table className="w-full text-left text-xs bg-white border border-slate-100 rounded-2xl overflow-hidden">
                    <thead className="bg-slate-100/50 text-[10px] uppercase font-black text-slate-400"><tr><th className="p-3">Item Details</th><th className="p-3 text-center">Qty</th><th className="p-3 text-right">Total</th></tr></thead>
                    <tbody className="divide-y divide-slate-50 font-bold">
                      {bill.chalan_items?.map((item, j) => (
                        <tr key={j}><td className="p-3 text-slate-700">{item.products?.name} <span className="text-[10px] font-bold text-slate-400 block">{item.products?.model} ({item.products?.category})</span></td><td className="p-3 text-center text-blue-600">{item.quantity} pcs</td><td className="p-3 text-right text-slate-900">{item.total_price} ৳</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
    </div>
  );
};

export default Reports;
