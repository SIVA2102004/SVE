import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { formatINR, formatDate } from '../utils/formatters';
import { Customer } from '../types';
import { useSocket } from '../context/SocketContext';
import {
  Users,
  Search,
  Plus,
  ArrowDownRight,
  Phone,
  FileText,
  Share2,
  RefreshCw,
  X,
  Printer,
  Edit2,
  Trash2,
  QrCode,
  Upload,
  Calendar,
  ExternalLink,
  History,
  FileSpreadsheet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { QRCodeSVG } from 'qrcode.react';

const Customers: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [newCustModal, setNewCustModal] = useState(false);
  const [editModalCust, setEditModalCust] = useState<Customer | null>(null);
  const [paymentModalCust, setPaymentModalCust] = useState<Customer | null>(null);
  const [billModalCust, setBillModalCust] = useState<Customer | null>(null);
  const [logModalCust, setLogModalCust] = useState<Customer | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'CLEARED'>('ALL');

  // Edit Customer Form
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editPendingRupees, setEditPendingRupees] = useState('');
  const [editWeeklyReminderDay, setEditWeeklyReminderDay] = useState('');

  // New Customer Form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [weeklyReminderDay, setWeeklyReminderDay] = useState('');
  const [creditLimitRupees, setCreditLimitRupees] = useState('50000');
  const [initialDueAmount, setInitialDueAmount] = useState('');
  const [initialInvoiceNo, setInitialInvoiceNo] = useState('');
  const [initialDueDate, setInitialDueDate] = useState('');

  // Payment Form
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedAcc, setSelectedAcc] = useState('');
  const [payMode, setPayMode] = useState<'CASH' | 'BANK' | 'UPI'>('CASH');
  const [notes, setNotes] = useState('');

  // New Bill Form
  const [billInvoiceNo, setBillInvoiceNo] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDesc, setBillDesc] = useState('');
  const [billDueDate, setBillDueDate] = useState('');
  const [billFile, setBillFile] = useState<File | null>(null);

  // Dynamic QR Code Modal
  const [qrModalCust, setQrModalCust] = useState<Customer | null>(null);
  const [shopUpiId, setShopUpiId] = useState('');
  const [shopName, setShopName] = useState('SVE Store');

  const [saving, setSaving] = useState(false);
  const { lastEvent } = useSocket();

  const fetchCustomers = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [cRes, aRes, sRes] = await Promise.all([
        api.get('/customers'),
        api.get('/payment-accounts'),
        api.get('/settings').catch(() => ({ data: { settings: {} } })),
      ]);
      const custList = Array.isArray(cRes.data) ? cRes.data : cRes.data?.customers || [];
      const accList = Array.isArray(aRes.data) ? aRes.data : aRes.data?.accounts || [];
      setCustomers(custList);
      setAccounts(accList);
      if (accList.length > 0) setSelectedAcc((prev) => prev || accList[0].id);

      if (sRes.data?.settings) {
        setShopUpiId(sRes.data.settings.upiId || '');
        setShopName(sRes.data.settings.shopName || 'SVE Store');
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  // Instant real-time auto sync across all devices
  useEffect(() => {
    if (lastEvent) {
      fetchCustomers(true);
    }
  }, [lastEvent]);

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/customers', {
        name,
        phone,
        email,
        address,
        weeklyReminderDay: weeklyReminderDay || undefined,
        creditLimitRupees: parseFloat(creditLimitRupees) || 0,
        initialReceivableAmountRupees: initialDueAmount ? parseFloat(initialDueAmount) : 0,
        initialReceivableInvoice: initialInvoiceNo || undefined,
        dueDate: initialDueDate || undefined,
      });
      setNewCustModal(false);
      setName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setWeeklyReminderDay('');
      setInitialDueAmount('');
      setInitialInvoiceNo('');
      setInitialDueDate('');
      await fetchCustomers();
    } catch (err: any) {
      alert(err.response?.data?.error || err.response?.data?.message || 'Failed to create customer');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (cust: Customer) => {
    setEditModalCust(cust);
    setEditName(cust.name);
    setEditPhone(cust.phone || '');
    setEditAddress(cust.address || '');
    setEditWeeklyReminderDay(cust.weeklyReminderDay || '');
    setEditPendingRupees((cust.pendingBalance / 100).toString());
  };

  const handleUpdateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalCust) return;
    setSaving(true);
    try {
      await api.put(`/customers/${editModalCust.id}`, {
        name: editName,
        phone: editPhone,
        mobile: editPhone,
        address: editAddress,
        weeklyReminderDay: editWeeklyReminderDay || null,
        pendingBalanceRupees: parseFloat(editPendingRupees) || 0,
      });
      setEditModalCust(null);
      await fetchCustomers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to update customer');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomer = async (custId: string, custName: string) => {
    if (!window.confirm(`Are you sure you want to delete customer "${custName}"? All receivables and payments will also be removed.`)) {
      return;
    }
    try {
      await api.delete(`/customers/${custId}`);
      await fetchCustomers();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete customer');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalCust) return;
    setSaving(true);

    try {
      const res = await api.post(`/customers/${paymentModalCust.id}/payment`, {
        amountRupees: parseFloat(payAmount),
        paymentMethodAccountId: selectedAcc,
        paymentMethod: payMode,
        paymentDate: payDate,
        notes,
      });

      const receiptNo =
        res.data?.data?.receiptNumber ||
        res.data?.data?.transaction?.reference ||
        res.data?.transaction?.transactionNo ||
        `REC-${Date.now().toString().slice(-5)}`;

      // Ask to generate PDF or WhatsApp share
      if (confirm(`Payment of ₹${payAmount} recorded successfully!\nWould you like to download the payment receipt PDF?`)) {
        generateReceiptPDF(paymentModalCust.name, paymentModalCust.phone, payAmount, receiptNo, notes);
      }

      setPaymentModalCust(null);
      setPayAmount('');
      setPayDate(new Date().toISOString().split('T')[0]);
      setNotes('');
      await fetchCustomers();
    } catch (err: any) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Failed to record customer payment');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billModalCust) return;
    setSaving(true);

    try {
      const formData = new FormData();
      formData.append('invoiceNumber', billInvoiceNo || '');
      formData.append('totalAmountRupees', billAmount);
      formData.append('notes', billDesc || '');
      if (billDueDate) formData.append('dueDate', billDueDate);
      if (billFile) formData.append('file', billFile);

      await api.post(`/customers/${billModalCust.id}/receivables`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setBillModalCust(null);
      setBillInvoiceNo('');
      setBillAmount('');
      setBillDesc('');
      setBillDueDate('');
      setBillFile(null);
      await fetchCustomers();
    } catch (err: any) {
      alert(err.response?.data?.error || err.response?.data?.message || 'Failed to add customer bill');
    } finally {
      setSaving(false);
    }
  };

  const generateReceiptPDF = (custName: string, custPhone: string, amt: string, txNo: string, remarks: string) => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text('SVE RETAIL & FINANCE', 14, 20);
    doc.setFontSize(10);
    doc.text('Official Payment Receipt / Acknowledgement', 14, 28);
    doc.line(14, 32, 196, 32);

    autoTable(doc, {
      startY: 40,
      head: [['Field', 'Details']],
      body: [
        ['Receipt / Txn Number', txNo],
        ['Date', new Date().toLocaleDateString('en-IN')],
        ['Customer Name', custName],
        ['Phone Number', custPhone],
        ['Amount Received', `₹${parseFloat(amt).toLocaleString('en-IN')}`],
        ['Payment Method', payMode],
        ['Remarks / Purpose', remarks || 'Payment towards outstanding bill balance'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [16, 185, 129] },
    });

    doc.text('Thank you for your business!', 14, (doc as any).lastAutoTable.finalY + 20);
    doc.save(`Receipt_${txNo}.pdf`);
  };

  const openWhatsAppShare = (cust: Customer) => {
    const pendingRupees = (cust.pendingBalance / 100).toFixed(2).replace(/\.00$/, '');
    let msg = `Dear ${cust.name},\nThis is a gentle payment reminder from ${shopName}.\n\nOutstanding Due Amount: ₹${Number(pendingRupees).toLocaleString('en-IN')}`;

    if (cust.weeklyReminderDay) {
      msg += `\nScheduled Weekly Payment Day: ${cust.weeklyReminderDay}`;
    }

    if (shopUpiId) {
      const upiUrl = `upi://pay?pa=${encodeURIComponent(shopUpiId)}&pn=${encodeURIComponent(shopName)}&am=${pendingRupees}&cu=INR&tn=${encodeURIComponent(`Due payment for ${cust.name}`)}`;
      msg += `\n\nPay Instantly via UPI:\n${upiUrl}\n\n(Click the link above on your phone or scan our shop QR code to pay instantly via Google Pay, PhonePe, or Paytm)`;
    }

    msg += `\n\nPlease clear the balance at your earliest convenience. Thank you!`;

    const cleanPhone = cust.phone.replace(/[^0-9]/g, '');
    const url = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  const filtered = customers.filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.phone.includes(search) ||
      (c.address && c.address.toLowerCase().includes(search.toLowerCase()));
    if (!matchesSearch) return false;
    if (statusFilter === 'PENDING') return c.pendingBalance > 0;
    if (statusFilter === 'CLEARED') return c.pendingBalance <= 0;
    return true;
  });

  const totalPendingReceivable = customers.reduce((s, c) => s + (c.pendingBalance || 0), 0);
  const totalCollectedAll = customers.reduce((s, c) => s + (c.totalReceived || 0), 0);
  const totalBilledAll = customers.reduce((s, c) => s + (c.totalReceivable || 0), 0);

  const exportCustomersCSV = () => {
    if (filtered.length === 0) return alert('No customers to export');
    let csv = 'Name,Phone,Total Billed (INR),Total Received (INR),Pending Balance (INR),Reminder Day\n';
    filtered.forEach((c) => {
      csv += `${c.name.replace(/,/g, ' ')},${c.phone},${(c.totalReceivable || 0) / 100},${(c.totalReceived || 0) / 100},${(c.pendingBalance || 0) / 100},${c.weeklyReminderDay || ''}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `SVE_Customers_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">Customers & Receivables</h2>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Track money customers owe your shop, record payments, and send WhatsApp reminders
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={exportCustomersCSV}
            className="flex items-center space-x-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>CSV</span>
          </button>
          <button
            onClick={() => setNewCustModal(true)}
            className="flex items-center space-x-1.5 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl shadow-md transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-slate-400">Total Billed</span>
          <p className="text-lg font-black text-slate-800 mt-0.5">{formatINR(totalBilledAll)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-emerald-700">Total Collected</span>
          <p className="text-lg font-black text-emerald-600 mt-0.5">{formatINR(totalCollectedAll)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-rose-200/80 shadow-xs">
          <span className="text-[10px] font-bold uppercase text-rose-700">Total Pending Receivable</span>
          <p className="text-lg font-black text-rose-600 mt-0.5">{formatINR(totalPendingReceivable)}</p>
        </div>
      </div>

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search customer by name, mobile number, address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl">
          {(['ALL', 'PENDING', 'CLEARED'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                statusFilter === tab ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab === 'ALL' ? `All (${customers.length})` : tab === 'PENDING' ? 'Pending Due' : 'Cleared'}
            </button>
          ))}
        </div>
      </div>

      {/* Customer List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          <div className="col-span-full py-16 text-center text-slate-400 flex flex-col items-center justify-center space-y-2">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-600" />
            <span>Loading customers...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="col-span-full py-16 text-center text-slate-400 font-medium bg-white rounded-2xl border border-slate-200/80">
            No customers found. Click "+ Add Customer" to create one.
          </div>
        ) : (
          filtered.map((cust) => (
            <div
              key={cust.id}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between hover:shadow-md transition-shadow"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-slate-800 text-base">{cust.name}</h3>
                    <div className="flex items-center text-xs text-slate-500 mt-1">
                      <Phone className="w-3.5 h-3.5 mr-1 text-slate-400" />
                      <span>{cust.phone}</span>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        cust.pendingBalance > 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {cust.pendingBalance > 0 ? 'Pending' : 'Cleared'}
                    </span>
                    <button
                      onClick={() => openEditModal(cust)}
                      title="Edit Customer / Due"
                      className="p-1.5 text-slate-400 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteCustomer(cust.id, cust.name)}
                      title="Delete Customer"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {cust.address && (
                  <p className="text-xs text-slate-400 mt-2 truncate">{cust.address}</p>
                )}

                {cust.weeklyReminderDay && (
                  <div className="flex items-center text-[11px] font-semibold text-emerald-700 bg-emerald-50/80 px-2.5 py-1 rounded-lg mt-2 w-fit">
                    <Calendar className="w-3 h-3 mr-1" />
                    <span>Weekly Reminder: {cust.weeklyReminderDay}</span>
                  </div>
                )}

                <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Total Billed</span>
                    <p className="text-xs font-bold text-slate-700">{formatINR(cust.totalReceivable)}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-emerald-600">Pending Due</span>
                    <p className="text-sm font-black text-rose-600">{formatINR(cust.pendingBalance)}</p>
                  </div>
                </div>

                {/* View Log Link */}
                <div className="mt-2.5 flex items-center justify-between px-1">
                  <span className="text-[11px] text-slate-400 font-medium">
                    {(cust.payments?.length || 0)} payment(s) • {(cust.receivables?.length || 0)} bill(s)
                  </span>
                  <button
                    onClick={() => setLogModalCust(cust)}
                    className="text-[11px] font-bold text-brand-600 hover:text-brand-700 hover:underline flex items-center space-x-1"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>View Log</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-1.5 flex-wrap">
                <button
                  onClick={() => openEditModal(cust)}
                  className="py-2 px-2.5 bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-700 font-bold rounded-xl text-xs transition-colors flex items-center justify-center space-x-1"
                  title="Edit Customer / Due Amount"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  onClick={() => setBillModalCust(cust)}
                  className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors"
                >
                  + Add Bill
                </button>
                <button
                  onClick={() => setPaymentModalCust(cust)}
                  className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs transition-colors flex items-center justify-center space-x-1"
                >
                  <ArrowDownRight className="w-3.5 h-3.5" />
                  <span>Receive</span>
                </button>
                {cust.pendingBalance > 0 && (
                  <>
                    <button
                      onClick={() => setQrModalCust(cust)}
                      title="Show Payment UPI QR Code"
                      className="p-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl transition-colors"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => openWhatsAppShare(cust)}
                      title="Send WhatsApp payment reminder"
                      className="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl transition-colors"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  onClick={() => handleDeleteCustomer(cust.id, cust.name)}
                  title="Delete Customer"
                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* CREATE CUSTOMER MODAL */}
      {newCustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-800">Add New Customer</h3>
              <button onClick={() => setNewCustModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Kumar"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="e.g. 9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Address / City (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Market Road, Shop #12"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Weekly Reminder Day (WhatsApp)
                </label>
                <select
                  value={weeklyReminderDay}
                  onChange={(e) => setWeeklyReminderDay(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="">No automatic day</option>
                  <option value="Monday">Monday</option>
                  <option value="Tuesday">Tuesday</option>
                  <option value="Wednesday">Wednesday</option>
                  <option value="Thursday">Thursday</option>
                  <option value="Friday">Friday</option>
                  <option value="Saturday">Saturday</option>
                  <option value="Sunday">Sunday</option>
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  Selected day to send WhatsApp reminders only if due balance remains.
                </p>
              </div>

              {/* Initial Opening Due / Receivable Section */}
              <div className="pt-2 border-t border-slate-200">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-2">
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
                      placeholder="e.g. 25000"
                      value={initialDueAmount}
                      onChange={(e) => setInitialDueAmount(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Expected Return Date
                    </label>
                    <input
                      type="date"
                      value={initialDueDate}
                      onChange={(e) => setInitialDueDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
                <div className="mt-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Invoice / Bill # (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. OLD-BILL-202"
                    value={initialInvoiceNo}
                    onChange={(e) => setInitialInvoiceNo(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Customer'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* RECORD CUSTOMER PAYMENT MODAL */}
      {paymentModalCust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-emerald-50">
              <div>
                <h3 className="font-bold text-base text-emerald-950">Receive Payment</h3>
                <p className="text-xs text-emerald-700 mt-0.5">From: {paymentModalCust.name}</p>
              </div>
              <button onClick={() => setPaymentModalCust(null)}>
                <X className="w-5 h-5 text-emerald-800" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-6 space-y-4">
              <div className="p-3 bg-slate-50 rounded-xl text-xs flex justify-between font-semibold">
                <span className="text-slate-500">Current Due:</span>
                <span className="text-rose-600 font-bold">{formatINR(paymentModalCust.pendingBalance)}</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Amount Received (₹) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="e.g. 5000"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Received Into Account
                </label>
                <select
                  value={selectedAcc}
                  onChange={(e) => setSelectedAcc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.type}) - Balance: {formatINR(acc.currentBalance ?? acc.balance ?? 0)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Notes / Bill Ref
                </label>
                <input
                  type="text"
                  placeholder="e.g. Cleared bill #104"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Processing...' : 'Confirm Payment & Print Receipt'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* CREATE NEW BILL MODAL */}
      {billModalCust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-base text-slate-800">Add Customer Bill / Debit</h3>
                <p className="text-xs text-slate-500 mt-0.5">For: {billModalCust.name}</p>
              </div>
              <button onClick={() => setBillModalCust(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateBill} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Invoice / Bill No
                </label>
                <input
                  type="text"
                  placeholder="e.g. INV-2026-089"
                  value={billInvoiceNo}
                  onChange={(e) => setBillInvoiceNo(e.target.value)}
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
                  placeholder="e.g. 15000"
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
                  placeholder="e.g. Spare bearings & lubricant batch"
                  value={billDesc}
                  onChange={(e) => setBillDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Due Date (Optional)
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
                  Upload Bill Photo / PDF (Optional)
                </label>
                <div className="flex items-center space-x-2">
                  <label className="flex-1 flex items-center justify-center space-x-2 px-3 py-2 border-2 border-dashed border-slate-300 hover:border-brand-500 rounded-xl cursor-pointer bg-slate-50 hover:bg-brand-50/30 transition-colors">
                    <Upload className="w-4 h-4 text-slate-500" />
                    <span className="text-xs font-medium text-slate-600 truncate">
                      {billFile ? billFile.name : 'Choose Bill Photo or PDF...'}
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => setBillFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                  {billFile && (
                    <button
                      type="button"
                      onClick={() => setBillFile(null)}
                      className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg text-xs"
                      title="Clear file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Creating...' : 'Add Bill to Receivables'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EDIT CUSTOMER MODAL */}
      {editModalCust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-800">Edit Customer & Due Balance</h3>
              <button onClick={() => setEditModalCust(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleUpdateCustomer} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Phone Number *
                </label>
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Address / City
                </label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Weekly Reminder Day (WhatsApp)
                </label>
                <select
                  value={editWeeklyReminderDay}
                  onChange={(e) => setEditWeeklyReminderDay(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="">No automatic day</option>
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
                <label className="block text-xs font-bold uppercase tracking-wider text-emerald-700 mb-1">
                  Correct Due / Pending Receivable (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={editPendingRupees}
                  onChange={(e) => setEditPendingRupees(e.target.value)}
                  placeholder="e.g. 15000"
                  className="w-full px-3 py-2 border border-emerald-300 bg-emerald-50/50 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Enter exact rupees here (e.g. 5000). This will immediately correct the customer's due balance.
                </p>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50 transition-all shadow-md"
              >
                {saving ? 'Updating...' : 'Save & Update Customer'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* DYNAMIC UPI QR CODE MODAL */}
      {qrModalCust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 overflow-hidden text-center p-6 space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-800">Scan to Pay via UPI</h3>
              <button onClick={() => setQrModalCust(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-700">{qrModalCust.name}</p>
              <p className="text-xs text-slate-400">Total Outstanding Due</p>
              <p className="text-2xl font-black text-rose-600 mt-1">
                {formatINR(qrModalCust.pendingBalance)}
              </p>
            </div>

            <div className="flex justify-center p-4 bg-slate-50 border border-slate-200 rounded-2xl">
              {shopUpiId ? (
                <QRCodeSVG
                  value={`upi://pay?pa=${shopUpiId}&pn=${encodeURIComponent(shopName)}&am=${(
                    qrModalCust.pendingBalance / 100
                  ).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Payment by ${qrModalCust.name}`)}`}
                  size={190}
                  level="H"
                  includeMargin={true}
                />
              ) : (
                <div className="py-8 px-4 text-xs text-amber-700 bg-amber-50 rounded-xl">
                  Shop UPI ID not configured yet. Please configure it in <b>Settings</b>.
                </div>
              )}
            </div>

            {shopUpiId && (
              <p className="text-[11px] font-mono font-medium text-slate-500">
                UPI ID: {shopUpiId}
              </p>
            )}

            <div className="pt-2 flex flex-col gap-2">
              <button
                onClick={() => {
                  openWhatsAppShare(qrModalCust);
                  setQrModalCust(null);
                }}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow-sm"
              >
                <Share2 className="w-4 h-4" />
                <span>Send Payment Link on WhatsApp</span>
              </button>
              <button
                onClick={() => setQrModalCust(null)}
                className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER BILLS & PAYMENTS LOG MODAL */}
      {logModalCust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-800">{logModalCust.name} — Payment & Bill Log</h3>
                  <p className="text-xs text-slate-500">{logModalCust.phone}</p>
                </div>
              </div>
              <button onClick={() => setLogModalCust(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 grid grid-cols-3 gap-2 text-xs text-center">
              <div className="p-2 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Billed</span>
                <span className="font-bold text-slate-800">{formatINR(logModalCust.totalReceivable)}</span>
              </div>
              <div className="p-2 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-emerald-600 block">Received</span>
                <span className="font-bold text-emerald-600">{formatINR(logModalCust.totalReceived || 0)}</span>
              </div>
              <div className="p-2 bg-white rounded-xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-rose-600 block">Pending Due</span>
                <span className="font-black text-rose-600">{formatINR(logModalCust.pendingBalance)}</span>
              </div>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-5">
              {/* Payments Received */}
              <div>
                <h4 className="font-bold text-xs uppercase tracking-wider text-slate-600 mb-2">
                  Payments Received ({logModalCust.payments?.length || 0})
                </h4>
                {!logModalCust.payments || logModalCust.payments.length === 0 ? (
                  <p className="text-xs text-slate-400 bg-slate-50 p-4 rounded-xl text-center">
                    No payments recorded from this customer yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {logModalCust.payments.map((p: any) => (
                      <div key={p.id} className="p-3 bg-emerald-50/40 border border-emerald-100 rounded-xl flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-slate-800">
                            {p.receiptNumber} • <span className="text-emerald-700">{p.paymentMethod}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {formatDate(p.date)} {p.notes ? `— ${p.notes}` : ''}
                          </div>
                        </div>
                        <span className="font-black text-emerald-700 text-sm">+{formatINR(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bills / Receivables */}
              <div>
                <h4 className="font-bold text-xs uppercase tracking-wider text-slate-600 mb-2">
                  Customer Bills ({logModalCust.receivables?.length || 0})
                </h4>
                {!logModalCust.receivables || logModalCust.receivables.length === 0 ? (
                  <p className="text-xs text-slate-400 bg-slate-50 p-4 rounded-xl text-center">No bills recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {logModalCust.receivables.map((b: any) => {
                      const proofUrl = b.receiptUrl
                        ? b.receiptUrl.startsWith('http')
                          ? b.receiptUrl
                          : `https://sve-filx.onrender.com${b.receiptUrl}`
                        : null;
                      return (
                        <div key={b.id} className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                          <div>
                            <div className="font-bold text-slate-800">
                              {b.invoiceNumber || b.invoiceNo || 'Invoice'}{' '}
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-[10px] font-bold text-slate-700 ml-1">
                                {b.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {b.notes || b.description || 'Bill'} {b.dueDate ? `• Due ${formatDate(b.dueDate)}` : ''}
                            </div>
                            {proofUrl && (
                              <a
                                href={proofUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center space-x-1 text-[11px] font-bold text-brand-600 hover:underline mt-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>View Bill Document</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          <div className="text-right">
                            <span className="font-black text-slate-800 block">{formatINR(b.totalAmount)}</span>
                            <span className="text-[10px] text-rose-600 font-bold">
                              Due: {formatINR(b.pendingAmount ?? b.pendingBalance ?? 0)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-100 text-right">
              <button
                onClick={() => setLogModalCust(null)}
                className="py-1.5 px-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-xl text-xs"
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

export default Customers;
