import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { formatINR, formatDate } from '../utils/formatters';
import { Dealer } from '../types';
import { useSocket } from '../context/SocketContext';
import {
  Building2,
  Search,
  Plus,
  ArrowUpRight,
  Phone,
  CreditCard,
  RefreshCw,
  X,
  Edit2,
  Trash2,
  Calendar,
  UserCheck,
  History,
  FileText,
  CheckCircle2,
  FileSpreadsheet,
} from 'lucide-react';

const Dealers: React.FC = () => {
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [newDealerModal, setNewDealerModal] = useState(false);
  const [editModalDealer, setEditModalDealer] = useState<Dealer | null>(null);
  const [paymentModalDealer, setPaymentModalDealer] = useState<Dealer | null>(null);
  const [billModalDealer, setBillModalDealer] = useState<Dealer | null>(null);
  const [logModalDealer, setLogModalDealer] = useState<Dealer | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PAYABLE' | 'CLEARED'>('ALL');

  // Edit Dealer Form
  const [editName, setEditName] = useState('');
  const [editCompanyName, setEditCompanyName] = useState('');
  const [editCollectorName, setEditCollectorName] = useState('');
  const [editCollectionDay, setEditCollectionDay] = useState('');
  const [editCollectionDate, setEditCollectionDate] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editGstin, setEditGstin] = useState('');
  const [editPendingRupees, setEditPendingRupees] = useState('');

  // New Dealer Form
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [collectorName, setCollectorName] = useState('');
  const [collectionDay, setCollectionDay] = useState('');
  const [collectionDate, setCollectionDate] = useState('');
  const [contactPerson, setContactPerson] = useState('');

  // Calculate upcoming date for a day of the week (YYYY-MM-DD)
  const getNextWeekdayDate = (dayName: string): string => {
    if (!dayName) return '';
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const targetIdx = days.findIndex((d) => d.toLowerCase() === dayName.trim().toLowerCase());
    if (targetIdx === -1) return '';

    const today = new Date();
    const currentIdx = today.getDay();
    let diff = targetIdx - currentIdx;
    if (diff < 0) {
      diff += 7; // next week
    }
    const target = new Date();
    target.setDate(today.getDate() + diff);

    const year = target.getFullYear();
    const month = String(target.getMonth() + 1).padStart(2, '0');
    const day = String(target.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const handleCollectionDayChange = (selectedDay: string) => {
    setCollectionDay(selectedDay);
    if (selectedDay) {
      const calculatedDate = getNextWeekdayDate(selectedDay);
      if (calculatedDate) {
        setCollectionDate(calculatedDate);
      }
    }
  };

  const handleEditCollectionDayChange = (selectedDay: string) => {
    setEditCollectionDay(selectedDay);
    if (selectedDay) {
      const calculatedDate = getNextWeekdayDate(selectedDay);
      if (calculatedDate) {
        setEditCollectionDate(calculatedDate);
      }
    }
  };
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [bankDetails, setBankDetails] = useState('');
  const [initialDueAmount, setInitialDueAmount] = useState('');
  const [initialBillNo, setInitialBillNo] = useState('');
  const [initialDueDate, setInitialDueDate] = useState('');

  // Payment Form
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [payFile, setPayFile] = useState<File | null>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedAcc, setSelectedAcc] = useState('');
  const [payMode, setPayMode] = useState<'CASH' | 'BANK' | 'UPI'>('BANK');
  const [notes, setNotes] = useState('');

  // New Purchase Bill Form
  const [billNo, setBillNo] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDesc, setBillDesc] = useState('');
  const [billDueDate, setBillDueDate] = useState('');
  const [billFile, setBillFile] = useState<File | null>(null);

  const [saving, setSaving] = useState(false);
  const { lastEvent } = useSocket();

  const fetchDealers = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [dRes, aRes] = await Promise.all([api.get('/dealers'), api.get('/payment-accounts')]);
      const dealerList = Array.isArray(dRes.data) ? dRes.data : dRes.data?.dealers || [];
      const accList = Array.isArray(aRes.data) ? aRes.data : aRes.data?.accounts || [];
      setDealers(dealerList);
      setAccounts(accList);
      if (accList.length > 0) setSelectedAcc((prev) => prev || accList[0].id);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchDealers();
  }, []);

  // Instant real-time auto sync across all devices
  useEffect(() => {
    if (lastEvent) {
      fetchDealers(true);
    }
  }, [lastEvent]);

  const handleCreateDealer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const formData = new FormData();
      formData.append('name', name);
      formData.append('companyName', companyName || name);
      if (collectorName) formData.append('collectorName', collectorName);
      if (collectionDay) formData.append('collectionDay', collectionDay);
      if (collectionDate) formData.append('collectionDate', collectionDate);
      if (contactPerson) formData.append('contactPerson', contactPerson);
      formData.append('phone', phone);
      if (email) formData.append('email', email);
      if (gstin) formData.append('gstin', gstin);
      if (bankDetails) formData.append('bankDetails', bankDetails);
      if (initialDueAmount) formData.append('initialPayableAmountRupees', initialDueAmount);
      if (initialBillNo) formData.append('initialPayableInvoice', initialBillNo);
      if (initialDueDate) formData.append('dueDate', initialDueDate);
      if (billFile) formData.append('file', billFile);

      await api.post('/dealers', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setNewDealerModal(false);
      setName('');
      setCompanyName('');
      setCollectorName('');
      setCollectionDay('');
      setCollectionDate('');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setGstin('');
      setBankDetails('');
      setInitialDueAmount('');
      setInitialBillNo('');
      setInitialDueDate('');
      setBillFile(null);
      await fetchDealers();
    } catch (err: any) {
      alert(err.response?.data?.error || err.response?.data?.message || 'Failed to create dealer');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (dealer: Dealer) => {
    setEditModalDealer(dealer);
    setEditName(dealer.name);
    setEditCompanyName(dealer.companyName || dealer.name);
    setEditCollectorName(dealer.collectorName || dealer.contactPerson || '');
    setEditCollectionDay(dealer.collectionDay || '');
    setEditCollectionDate(
      dealer.collectionDate ? new Date(dealer.collectionDate).toISOString().split('T')[0] : ''
    );
    setEditPhone(dealer.phone || '');
    setEditGstin(dealer.gstin || '');
    setEditPendingRupees((dealer.pendingBalance / 100).toString());
  };

  const handleUpdateDealer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalDealer) return;
    setSaving(true);
    try {
      await api.put(`/dealers/${editModalDealer.id}`, {
        name: editName,
        companyName: editCompanyName || editName,
        collectorName: editCollectorName || null,
        collectionDay: editCollectionDay || null,
        collectionDate: editCollectionDate || null,
        contactPerson: editCollectorName || undefined,
        phone: editPhone,
        mobile: editPhone,
        gstin: editGstin,
        pendingBalanceRupees: parseFloat(editPendingRupees) || 0,
      });
      setEditModalDealer(null);
      await fetchDealers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update dealer');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDealer = async (dealerId: string, dealerName: string) => {
    if (!window.confirm(`Are you sure you want to delete supplier "${dealerName}"? All associated payables will also be removed.`)) {
      return;
    }
    try {
      await api.delete(`/dealers/${dealerId}`);
      await fetchDealers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete dealer');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalDealer) return;
    setSaving(true);

    try {
      const formData = new FormData();
      formData.append('amountRupees', payAmount);
      formData.append('paymentMethodAccountId', selectedAcc);
      formData.append('paymentMethod', payMode);
      formData.append('paymentDate', payDate);
      formData.append('notes', notes);
      if (payFile) {
        formData.append('file', payFile);
      }

      await api.post(`/dealers/${paymentModalDealer.id}/payment`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      alert(`Payment of ₹${payAmount} to ${paymentModalDealer.name} recorded!`);
      setPaymentModalDealer(null);
      setPayAmount('');
      setPayDate(new Date().toISOString().split('T')[0]);
      setPayFile(null);
      setNotes('');
      await fetchDealers();
    } catch (err: any) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Failed to record dealer payment');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billModalDealer) return;
    setSaving(true);

    try {
      const formData = new FormData();
      formData.append('invoiceNumber', billNo || '');
      formData.append('totalAmountRupees', billAmount);
      formData.append('notes', billDesc || '');
      if (billDueDate) formData.append('dueDate', billDueDate);
      if (billFile) formData.append('file', billFile);

      await api.post(`/dealers/${billModalDealer.id}/payables`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setBillModalDealer(null);
      setBillNo('');
      setBillAmount('');
      setBillDesc('');
      setBillDueDate('');
      setBillFile(null);
      await fetchDealers();
    } catch (err: any) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Failed to add dealer bill');
    } finally {
      setSaving(false);
    }
  };

  const filtered = dealers.filter((d) => {
    const matchesSearch =
      d.name.toLowerCase().includes(search.toLowerCase()) ||
      d.phone.includes(search) ||
      (d.gstin && d.gstin.toLowerCase().includes(search.toLowerCase()));
    if (!matchesSearch) return false;
    if (statusFilter === 'PAYABLE') return d.pendingBalance > 0;
    if (statusFilter === 'CLEARED') return d.pendingBalance <= 0;
    return true;
  });

  const totalBilledDealers = dealers.reduce((s, d) => s + (d.totalPayable || 0), 0);
  const totalPaidDealers = dealers.reduce((s, d) => s + (d.totalPaid || 0), 0);
  const totalPendingDealers = dealers.reduce((s, d) => s + (d.pendingBalance || 0), 0);

  const exportDealersCSV = () => {
    if (filtered.length === 0) return alert('No dealers to export');
    let csv = 'Name,Company,Phone,Total Billed (INR),Total Paid (INR),Pending Payable (INR),Visit Day\n';
    filtered.forEach((d) => {
      csv += `${d.name.replace(/,/g, ' ')},${(d.companyName || '').replace(/,/g, ' ')},${d.phone},${(d.totalPayable || 0) / 100},${(d.totalPaid || 0) / 100},${(d.pendingBalance || 0) / 100},${d.collectionDay || ''}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SVE_Dealers_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">Dealers & Payables</h2>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Track suppliers you owe, record payments, and manage purchase bills
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={exportDealersCSV}
            className="flex items-center space-x-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>CSV</span>
          </button>
          <button
            onClick={() => setNewDealerModal(true)}
            className="flex items-center space-x-1.5 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl shadow-md transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Dealer</span>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-slate-400">Total Bills Received</span>
          <p className="text-lg font-black text-slate-800 mt-0.5">{formatINR(totalBilledDealers)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-emerald-700">Total Paid to Suppliers</span>
          <p className="text-lg font-black text-emerald-600 mt-0.5">{formatINR(totalPaidDealers)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-rose-200/80 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-rose-700">Total Pending Payable</span>
          <p className="text-lg font-black text-rose-600 mt-0.5">{formatINR(totalPendingDealers)}</p>
        </div>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search dealer by company name, contact, phone, GSTIN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl">
          {(['ALL', 'PAYABLE', 'CLEARED'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                statusFilter === tab ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab === 'ALL' ? `All (${dealers.length})` : tab === 'PAYABLE' ? 'Pending Payable' : 'Cleared'}
            </button>
          ))}
        </div>
      </div>

      {/* Dealers List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          <div className="col-span-full py-16 text-center text-slate-400 flex flex-col items-center justify-center space-y-2">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-600" />
            <span>Loading dealers...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="col-span-full py-16 text-center text-slate-400 font-medium bg-white rounded-2xl border border-slate-200/80">
            No dealers found. Click "+ Add Dealer" to add one.
          </div>
        ) : (
          filtered.map((dealer) => (
            <div
              key={dealer.id}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between hover:shadow-md transition-shadow"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-slate-800 text-base">{dealer.name}</h3>
                    {dealer.companyName && dealer.companyName !== dealer.name && (
                      <p className="text-xs font-semibold text-brand-600">{dealer.companyName}</p>
                    )}
                    <div className="flex items-center text-xs text-slate-500 mt-1">
                      <Phone className="w-3.5 h-3.5 mr-1 text-slate-400" />
                      <span>{dealer.phone}</span>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        dealer.pendingBalance > 0
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {dealer.pendingBalance > 0 ? 'Payable' : 'Cleared'}
                    </span>
                    <button
                      onClick={() => openEditModal(dealer)}
                      title="Edit Dealer / Balance"
                      className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteDealer(dealer.id, dealer.name)}
                      title="Delete Dealer"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Amount Collector & Weekly Visit Information */}
                {(dealer.collectorName || dealer.collectionDay || dealer.collectionDate) && (
                  <div className="mt-2.5 p-2 bg-amber-50/70 border border-amber-200/60 rounded-xl space-y-1 text-xs">
                    {dealer.collectorName && (
                      <div className="flex items-center text-amber-900 font-medium">
                        <UserCheck className="w-3.5 h-3.5 mr-1.5 text-amber-700 flex-shrink-0" />
                        <span>Collector: <b>{dealer.collectorName}</b></span>
                      </div>
                    )}
                    {(dealer.collectionDay || dealer.collectionDate) && (
                      <div className="flex items-center text-amber-800 text-[11px]">
                        <Calendar className="w-3.5 h-3.5 mr-1.5 text-amber-700 flex-shrink-0" />
                        <span>
                          Visits: {dealer.collectionDay ? `Every ${dealer.collectionDay}` : ''}
                          {dealer.collectionDate ? ` (Next: ${new Date(dealer.collectionDate).toLocaleDateString('en-IN')})` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {dealer.gstin && (
                  <p className="text-[11px] font-mono text-slate-400 mt-2">GSTIN: {dealer.gstin}</p>
                )}

                <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Total Billed</span>
                    <p className="text-xs font-bold text-slate-700">{formatINR(dealer.totalPayable)}</p>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-emerald-600">Total Paid</span>
                    <p className="text-xs font-bold text-emerald-600">{formatINR(dealer.totalPaid || 0)}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-rose-600">Pending</span>
                    <p className="text-sm font-black text-rose-600">{formatINR(dealer.pendingBalance)}</p>
                  </div>
                </div>

                {/* View Log Link Button */}
                <div className="mt-2.5 flex items-center justify-between px-1">
                  <span className="text-[11px] text-slate-400 font-medium">
                    {dealer.payments?.length || 0} payment(s) recorded
                  </span>
                  <button
                    onClick={() => setLogModalDealer(dealer)}
                    className="text-[11px] font-bold text-brand-600 hover:text-brand-700 hover:underline flex items-center space-x-1"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>View Log</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  onClick={() => openEditModal(dealer)}
                  className="py-2 px-2.5 bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center space-x-1"
                  title="Edit Supplier / Due Amount"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  onClick={() => setBillModalDealer(dealer)}
                  className="flex-1 py-2 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors"
                >
                  + Add Bill
                </button>
                <button
                  onClick={() => setPaymentModalDealer(dealer)}
                  className="flex-1 py-2 px-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs transition-colors flex items-center justify-center space-x-1"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Pay Now</span>
                </button>
                <button
                  onClick={() => handleDeleteDealer(dealer.id, dealer.name)}
                  title="Delete Supplier"
                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* CREATE DEALER MODAL */}
      {newDealerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-800">Add New Dealer / Supplier</h3>
              <button onClick={() => setNewDealerModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateDealer} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Supplier / Company Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. XYZ Auto Bearings Pvt Ltd"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Contact Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. 9845123456"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Company Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ABC Manufacturing"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Amount Collector Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rajesh Kumar"
                    value={collectorName}
                    onChange={(e) => setCollectorName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Collection Visit Day
                  </label>
                  <select
                    value={collectionDay}
                    onChange={(e) => handleCollectionDayChange(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  >
                    <option value="">Select Visit Day</option>
                    <option value="Monday">Monday</option>
                    <option value="Tuesday">Tuesday</option>
                    <option value="Wednesday">Wednesday</option>
                    <option value="Thursday">Thursday</option>
                    <option value="Friday">Friday</option>
                    <option value="Saturday">Saturday</option>
                    <option value="Sunday">Sunday</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Next Visit Date
                  </label>
                  <input
                    type="date"
                    value={collectionDate}
                    onChange={(e) => setCollectionDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>
              {collectionDay && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2 text-xs text-emerald-800">
                  <span className="text-sm">🔄</span>
                  <div>
                    <span className="font-semibold">Auto-recurring reminder:</span> If pending balance remains, reminder will automatically repeat every <strong>{collectionDay}</strong> until balance is ₹0!
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="29AAAAA0000A1Z5"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Contact Person (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Suresh Rep"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              {/* Initial Opening Due / Payable Amount Section */}
              <div className="pt-2 border-t border-slate-200">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-rose-600 mb-2">
                  Opening Due / Pending Bill (Optional)
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Due Amount (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. 50000"
                      value={initialDueAmount}
                      onChange={(e) => setInitialDueAmount(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Payment Due Date
                    </label>
                    <input
                      type="date"
                      value={initialDueDate}
                      onChange={(e) => setInitialDueDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                </div>
                <div className="mt-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Bill / Invoice Reference # (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. OPENING-BILL-101"
                    value={initialBillNo}
                    onChange={(e) => setInitialBillNo(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Upload Bill Photo / Invoice PDF (Optional)
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100"
                  />
                  {billFile && (
                    <button
                      type="button"
                      onClick={() => setBillFile(null)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      title="Remove file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {billFile && (
                  <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                    ✓ Attached: {billFile.name} ({(billFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Dealer'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* RECORD DEALER PAYMENT MODAL */}
      {paymentModalDealer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-rose-50">
              <div>
                <h3 className="font-bold text-base text-rose-950">Pay Dealer</h3>
                <p className="text-xs text-rose-700 mt-0.5">To: {paymentModalDealer.name}</p>
              </div>
              <button onClick={() => setPaymentModalDealer(null)}>
                <X className="w-5 h-5 text-rose-800" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-6 space-y-4">
              <div className="p-3 bg-slate-50 rounded-xl text-xs flex justify-between font-semibold">
                <span className="text-slate-500">Total Pending Bill:</span>
                <span className="text-rose-600 font-bold">{formatINR(paymentModalDealer.pendingBalance)}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Amount to Pay (₹) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="e.g. 25000"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Pay From Account
                </label>
                <select
                  value={selectedAcc}
                  onChange={(e) => setSelectedAcc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} (Balance: {formatINR(acc.currentBalance ?? acc.balance ?? 0)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Notes / Reference / UTR
                </label>
                <input
                  type="text"
                  placeholder="e.g. NEFT UTR #982138 or Chq #44321"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Upload Payment Receipt / Screen / PDF (Optional)
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setPayFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-rose-50 file:text-rose-700 hover:file:bg-rose-100"
                  />
                  {payFile && (
                    <button
                      type="button"
                      onClick={() => setPayFile(null)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      title="Remove file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {payFile && (
                  <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                    ✓ Attached: {payFile.name} ({(payFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Processing...' : 'Confirm Dealer Payment'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* CREATE DEALER BILL MODAL */}
      {billModalDealer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-base text-slate-800">Add Purchase Bill / Credit</h3>
                <p className="text-xs text-slate-500 mt-0.5">From: {billModalDealer.name}</p>
              </div>
              <button onClick={() => setBillModalDealer(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateBill} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Purchase Bill / Invoice #
                </label>
                <input
                  type="text"
                  placeholder="e.g. BILL-98234"
                  value={billNo}
                  onChange={(e) => setBillNo(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Bill Amount (₹) *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="e.g. 50000"
                  value={billAmount}
                  onChange={(e) => setBillAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Description / Items
                </label>
                <input
                  type="text"
                  placeholder="e.g. 50 Boxes Oil Filters & Gaskets"
                  value={billDesc}
                  onChange={(e) => setBillDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Payment Due Date
                </label>
                <input
                  type="date"
                  value={billDueDate}
                  onChange={(e) => setBillDueDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Upload Bill Photo / Invoice PDF (Optional)
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100"
                  />
                  {billFile && (
                    <button
                      type="button"
                      onClick={() => setBillFile(null)}
                      className="p-1 text-slate-400 hover:text-rose-600"
                      title="Remove file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {billFile && (
                  <p className="text-[11px] text-emerald-600 font-semibold mt-1">
                    ✓ Attached: {billFile.name} ({(billFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Creating...' : 'Add Bill to Payables'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EDIT DEALER MODAL */}
      {editModalDealer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-800">Edit Dealer & Due Balance</h3>
              <button onClick={() => setEditModalDealer(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleUpdateDealer} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Supplier / Company Name *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Company Name
                  </label>
                  <input
                    type="text"
                    value={editCompanyName}
                    onChange={(e) => setEditCompanyName(e.target.value)}
                    placeholder="e.g. ABC Manufacturing"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Amount Collector Name
                  </label>
                  <input
                    type="text"
                    value={editCollectorName}
                    onChange={(e) => setEditCollectorName(e.target.value)}
                    placeholder="e.g. Rajesh Kumar"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Collection Visit Day
                  </label>
                  <select
                    value={editCollectionDay}
                    onChange={(e) => handleEditCollectionDayChange(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  >
                    <option value="">Select Visit Day</option>
                    <option value="Monday">Monday</option>
                    <option value="Tuesday">Tuesday</option>
                    <option value="Wednesday">Wednesday</option>
                    <option value="Thursday">Thursday</option>
                    <option value="Friday">Friday</option>
                    <option value="Saturday">Saturday</option>
                    <option value="Sunday">Sunday</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Next Visit Date
                  </label>
                  <input
                    type="date"
                    value={editCollectionDate}
                    onChange={(e) => setEditCollectionDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>
              {editCollectionDay && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2 text-xs text-emerald-800">
                  <span className="text-sm">🔄</span>
                  <div>
                    <span className="font-semibold">Auto-recurring reminder:</span> If pending balance remains, reminder will automatically repeat every <strong>{editCollectionDay}</strong> until balance is ₹0!
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  GSTIN
                </label>
                <input
                  type="text"
                  value={editGstin}
                  onChange={(e) => setEditGstin(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm uppercase font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-rose-700 mb-1">
                  Correct Due / Pending Payable (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={editPendingRupees}
                  onChange={(e) => setEditPendingRupees(e.target.value)}
                  placeholder="e.g. 55912"
                  className="w-full px-3 py-2 border border-rose-300 bg-rose-50/50 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Enter exact rupees here (e.g. 55912). This will immediately correct the pending balance.
                </p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50 transition-all shadow-md"
              >
                {saving ? 'Updating...' : 'Save & Update Dealer'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* VIEW DEALER PAYMENT & BILL LOG MODAL */}
      {logModalDealer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-base text-slate-800 flex items-center space-x-2">
                  <span>{logModalDealer.name}</span>
                  <span className="text-xs font-normal text-slate-500">
                    ({logModalDealer.companyName || 'Supplier'})
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Payment History & Purchase Log
                </p>
              </div>
              <button
                onClick={() => setLogModalDealer(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Financial Summary Strip */}
            <div className="p-4 bg-slate-100/70 border-b border-slate-200 grid grid-cols-3 gap-3 text-center">
              <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Billed</span>
                <span className="text-sm font-black text-slate-800">
                  {formatINR(logModalDealer.totalPayable)}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-emerald-600 block">Total Paid</span>
                <span className="text-sm font-black text-emerald-600">
                  {formatINR(logModalDealer.totalPaid || 0)}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-slate-200/80 shadow-xs">
                <span className="text-[10px] uppercase font-bold text-rose-600 block">Pending Balance</span>
                <span className="text-sm font-black text-rose-600">
                  {formatINR(logModalDealer.pendingBalance)}
                </span>
              </div>
            </div>

            {/* Content Tabs / Lists */}
            <div className="p-5 overflow-y-auto space-y-6">
              {/* Payment History List */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center space-x-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Payments Paid History ({logModalDealer.payments?.length || 0})</span>
                  </h4>
                  <button
                    onClick={() => {
                      const d = logModalDealer;
                      setLogModalDealer(null);
                      setPaymentModalDealer(d);
                    }}
                    className="text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center space-x-1"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>+ Make New Payment</span>
                  </button>
                </div>

                {!logModalDealer.payments || logModalDealer.payments.length === 0 ? (
                  <div className="p-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    No payment transactions recorded yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {logModalDealer.payments.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between hover:border-slate-300 transition-colors"
                      >
                        <div className="flex items-center space-x-3">
                          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-xs">
                            PAY
                          </div>
                          <div>
                            <div className="flex items-center space-x-2">
                              <span className="text-xs font-bold text-slate-800">{p.receiptNumber}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-slate-100 text-slate-600">
                                {p.paymentMethod}
                              </span>
                              {p.paymentMethodAccount && (
                                <span className="text-[10px] text-slate-400">
                                  ({p.paymentMethodAccount.name})
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {new Date(p.date).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                              {p.notes ? ` • ${p.notes}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="text-right flex items-center space-x-2">
                          <div>
                            <span className="text-sm font-black text-emerald-600 block">
                              - {formatINR(p.amount)}
                            </span>
                          </div>
                          {(p as any).receiptUrl && (
                            <a
                              href={
                                (p as any).receiptUrl.startsWith('http://') || (p as any).receiptUrl.startsWith('https://')
                                  ? (p as any).receiptUrl
                                  : `https://sve-filx.onrender.com${(p as any).receiptUrl}`
                              }
                              target="_blank"
                              rel="noreferrer"
                              title="View Uploaded Receipt Document"
                              className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-bold inline-flex items-center space-x-1"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>View File</span>
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Purchase Bills List */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center space-x-1.5">
                    <FileText className="w-4 h-4 text-brand-600" />
                    <span>Purchase Bills Log ({logModalDealer.payables?.length || 0})</span>
                  </h4>
                  <button
                    onClick={() => {
                      const d = logModalDealer;
                      setLogModalDealer(null);
                      setBillModalDealer(d);
                    }}
                    className="text-xs font-bold text-brand-600 hover:text-brand-700"
                  >
                    + Add Bill
                  </button>
                </div>

                {!logModalDealer.payables || logModalDealer.payables.length === 0 ? (
                  <div className="p-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    No individual purchase bills attached. (Opening balance tracked on supplier profile)
                  </div>
                ) : (
                  <div className="space-y-2">
                    {logModalDealer.payables.map((b: any) => (
                      <div
                        key={b.id}
                        className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center space-x-2">
                            <span className="text-xs font-bold text-slate-800">
                              {b.invoiceNumber || b.billNo || 'Bill'}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-bold uppercase ${
                                b.status === 'PAID'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Date: {new Date(b.purchaseDate || b.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                            {b.notes ? ` • ${b.notes}` : ''}
                          </p>
                        </div>
                        <div className="text-right flex items-center space-x-2">
                          <div>
                            <span className="text-xs font-bold text-slate-700 block">
                              Total: {formatINR(b.totalAmount)}
                            </span>
                            <span className="text-[11px] font-semibold text-rose-600 block">
                              Due: {formatINR(b.pendingAmount)}
                            </span>
                          </div>
                          {b.receiptUrl && (
                            <a
                              href={
                                b.receiptUrl.startsWith('http://') || b.receiptUrl.startsWith('https://')
                                  ? b.receiptUrl
                                  : `https://sve-filx.onrender.com${b.receiptUrl}`
                              }
                              target="_blank"
                              rel="noreferrer"
                              title="View Uploaded Bill / Invoice"
                              className="p-1.5 bg-brand-50 hover:bg-brand-100 text-brand-700 rounded-lg text-xs font-bold inline-flex items-center space-x-1"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>View Bill</span>
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end">
              <button
                onClick={() => setLogModalDealer(null)}
                className="py-2 px-5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dealers;
