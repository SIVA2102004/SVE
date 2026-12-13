import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { formatINR, formatDate } from '../utils/formatters';
import { Loan } from '../types';
import {
  Plus,
  RefreshCw,
  X,
  ArrowRight,
  Trash2,
  History,
} from 'lucide-react';

const Loans: React.FC = () => {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeLoanSchedule, setActiveLoanSchedule] = useState<Loan | null>(null);
  const [logModalLoan, setLogModalLoan] = useState<Loan | null>(null);
  const [payEmiModal, setPayEmiModal] = useState<{ loan: Loan; installment: any } | null>(null);

  // New Loan Form
  const [newLoanModal, setNewLoanModal] = useState(false);
  const [bankName, setBankName] = useState('');
  const [loanType, setLoanType] = useState('Business Expansion Loan');
  const [principalRupees, setPrincipalRupees] = useState('');
  const [interestRate, setInterestRate] = useState('11.5');
  const [tenureMonths, setTenureMonths] = useState('36');
  const [frequency, setFrequency] = useState('MONTHLY');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [firstEmiDate, setFirstEmiDate] = useState('');
  const [intimationDate, setIntimationDate] = useState('');
  const [remindDays, setRemindDays] = useState('3');
  const [dueDayOfMonth, setDueDayOfMonth] = useState('5');

  // Pay EMI form
  const [selectedAcc, setSelectedAcc] = useState('');
  const [payMode, setPayMode] = useState('BANK_TRANSFER');
  const [saving, setSaving] = useState(false);

  const normalizeLoans = (raw: any): Loan[] => {
    const list = Array.isArray(raw) ? raw : raw?.loans || [];
    return list.map((l: any) => ({
      ...l,
      bankName: l.bankName || l.lender || l.loanName || 'Lender',
      loanType: l.loanType || l.loanName || 'Business Loan',
      emiAmount: l.monthlyEmi || l.emiAmount || 0,
      dueDayOfMonth: l.dueDayOfMonth || (l.nextEmiDate ? new Date(l.nextEmiDate).getDate() : 5),
    }));
  };

  const fetchLoans = async () => {
    try {
      setLoading(true);
      const [lRes, aRes] = await Promise.all([api.get('/loans'), api.get('/payment-accounts')]);
      const normalized = normalizeLoans(lRes.data);
      setLoans(normalized);
      const accList = Array.isArray(aRes.data) ? aRes.data : aRes.data?.accounts || [];
      setAccounts(accList);
      if (accList.length > 0) setSelectedAcc((prev) => prev || accList[0].id);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLoans();
  }, []);

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/loans', {
        loanName: `${bankName} (${loanType})`,
        lender: bankName,
        bankName,
        loanType,
        principalAmountRupees: parseFloat(principalRupees),
        interestRate: parseFloat(interestRate),
        tenureMonths: parseInt(tenureMonths, 10),
        frequency,
        startDate: startDate || new Date().toISOString().split('T')[0],
        firstEmiDate: firstEmiDate || undefined,
        intimationDate: intimationDate || undefined,
        remindDays: parseInt(remindDays, 10) || 3,
        dueDayOfMonth: parseInt(dueDayOfMonth, 10),
      });
      setNewLoanModal(false);
      setBankName('');
      setPrincipalRupees('');
      setFirstEmiDate('');
      setIntimationDate('');
      await fetchLoans();
    } catch (err: any) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Failed to create loan');
    } finally {
      setSaving(false);
    }
  };

  const handlePayEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payEmiModal) return;
    setSaving(true);
    try {
      await api.post(`/loans/installments/${payEmiModal.installment.id}/pay`, {
        paymentMethodAccountId: selectedAcc || undefined,
        paymentMethod: payMode,
      });
      alert('EMI installment recorded successfully!');
      setPayEmiModal(null);
      const refreshed = await api.get('/loans');
      const normalized = normalizeLoans(refreshed.data);
      setLoans(normalized);
      if (activeLoanSchedule) {
        const updated = normalized.find((l) => l.id === payEmiModal.loan.id);
        if (updated) setActiveLoanSchedule(updated);
      }
    } catch (err: any) {
      alert(err.response?.data?.message || err.response?.data?.error || 'Failed to pay EMI');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLoan = async (loan: Loan) => {
    const label = loan.loanName || loan.bankName || 'this loan';
    if (!window.confirm(`Delete "${label}" and all its installment schedule? This cannot be undone.`)) {
      return;
    }
    try {
      await api.delete(`/loans/${loan.id}`);
      if (activeLoanSchedule?.id === loan.id) setActiveLoanSchedule(null);
      await fetchLoans();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete loan');
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">Loans, EMIs & Liabilities</h2>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Bank loans, vehicle financing, EMI amortization schedules, and payment tracking
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setNewLoanModal(true)}
            className="flex items-center space-x-1.5 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl shadow-md transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Loan</span>
          </button>
        </div>
      </div>

      {/* Loans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          <div className="col-span-full py-16 text-center text-slate-400 flex flex-col items-center justify-center space-y-2">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-600" />
            <span>Loading loans...</span>
          </div>
        ) : loans.length === 0 ? (
          <div className="col-span-full py-16 text-center text-slate-400 font-medium bg-white rounded-2xl border border-slate-200/80">
            No active loans recorded. Click "+ Add Loan" to set up bank financing.
          </div>
        ) : (
          loans.map((loan) => {
            const paidPrincipal = Math.max(0, loan.principalAmount - (loan.remainingAmount ?? loan.principalAmount));
            const progressPct = loan.principalAmount > 0 ? Math.min(100, Math.round((paidPrincipal / loan.principalAmount) * 100)) : 0;
            const paidEmis = loan.installments?.filter((i) => i.status === 'PAID').length || 0;
            const totalEmis = loan.installments?.length || loan.tenureMonths;
            return (
            <div
              key={loan.id}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 flex flex-col justify-between hover:shadow-md transition-shadow"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-slate-800 text-base">{loan.lender || loan.bankName}</h3>
                    <p className="text-xs text-brand-600 font-semibold">{loan.loanName || loan.loanType}</p>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        loan.status === 'CLOSED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {loan.status}
                    </span>
                    <button
                      onClick={() => handleDeleteLoan(loan)}
                      title="Delete Loan"
                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">Principal</span>
                    <p className="font-bold text-slate-700">{formatINR(loan.principalAmount)}</p>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400">EMI Amount</span>
                    <p className="font-bold text-rose-600">{formatINR(loan.emiAmount)}</p>
                  </div>
                  <div className="mt-2">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Remaining</span>
                    <p className="font-bold text-amber-700">{formatINR(loan.remainingAmount ?? loan.principalAmount)}</p>
                  </div>
                  <div className="mt-2">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Interest / Tenure</span>
                    <p className="font-bold text-slate-700">{loan.interestRate}% • {loan.tenureMonths}m</p>
                  </div>
                </div>

                {/* Repayment Progress Bar */}
                <div className="mt-3">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-500 mb-1">
                    <span>Paid: {paidEmis}/{totalEmis} EMIs</span>
                    <span>{progressPct}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${progressPct}%` }} />
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 truncate">
                  {loan.nextEmiDate ? `Next: ${formatDate(loan.nextEmiDate)}` : `Due day: ${loan.dueDayOfMonth}th`}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => setLogModalLoan(loan)}
                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center space-x-1"
                  >
                    <History className="w-3.5 h-3.5 text-indigo-600" />
                    <span>View Log</span>
                  </button>
                  <button
                    onClick={() => setActiveLoanSchedule(loan)}
                    className="px-3 py-1.5 bg-brand-50 hover:bg-brand-100 text-brand-700 font-semibold rounded-xl text-xs transition-colors flex items-center space-x-1"
                  >
                    <span>Schedule</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
            );
          })
        )}
      </div>

      {/* AMORTIZATION SCHEDULE MODAL */}
      {activeLoanSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-base text-slate-800">
                  EMI Schedule – {activeLoanSchedule.bankName} ({activeLoanSchedule.loanType})
                </h3>
                <p className="text-xs text-slate-500">
                  EMI Amount: {formatINR(activeLoanSchedule.emiAmount)} / Month
                </p>
              </div>
              <button onClick={() => setActiveLoanSchedule(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-600 font-bold uppercase">
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Due Date</th>
                    <th className="py-2.5 px-3">Principal</th>
                    <th className="py-2.5 px-3">Interest</th>
                    <th className="py-2.5 px-3 text-right">EMI Amount</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeLoanSchedule.installments?.map((inst) => (
                    <tr key={inst.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-500">
                        #{inst.installmentNumber ?? inst.installmentNo}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">{formatDate(inst.dueDate)}</td>
                      <td className="py-2.5 px-3 text-slate-600">{formatINR(inst.principalComponent)}</td>
                      <td className="py-2.5 px-3 text-slate-600">{formatINR(inst.interestComponent)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-800">
                        {formatINR(inst.emiAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            inst.status === 'PAID'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {inst.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {inst.status !== 'PAID' && (
                          <button
                            onClick={() =>
                              setPayEmiModal({ loan: activeLoanSchedule, installment: inst })
                            }
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px]"
                          >
                            Pay EMI
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAY EMI MODAL */}
      {payEmiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-emerald-50">
              <h3 className="font-bold text-base text-emerald-950">Pay EMI Installment</h3>
              <button onClick={() => setPayEmiModal(null)}>
                <X className="w-5 h-5 text-emerald-800" />
              </button>
            </div>
            <form onSubmit={handlePayEmi} className="p-6 space-y-4">
              <div className="p-4 bg-slate-50 rounded-xl space-y-1 text-xs">
                <p>
                  <strong>Loan:</strong> {payEmiModal.loan.lender || payEmiModal.loan.bankName}
                </p>
                <p>
                  <strong>Installment #:</strong> {payEmiModal.installment.installmentNumber ?? payEmiModal.installment.installmentNo}
                </p>
                <p className="text-base font-black text-rose-600 pt-1">
                  Amount: {formatINR(payEmiModal.installment.emiAmount)}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Payment Mode
                </label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                >
                  <option value="BANK_TRANSFER">Bank Transfer / Auto-Debit</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Pay From Account
                </label>
                <select
                  value={selectedAcc}
                  onChange={(e) => setSelectedAcc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} (Balance: {formatINR(acc.currentBalance ?? acc.balance ?? 0)})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Processing...' : 'Confirm EMI Payment'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* NEW LOAN MODAL */}
      {newLoanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-800">Add Bank Loan / EMI</h3>
              <button onClick={() => setNewLoanModal(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateLoan} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Lender Bank / NBFC *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. HDFC Bank, SBI, Bajaj Finance"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Principal Amount (₹) *
                </label>
                <input
                  type="number"
                  required
                  placeholder="e.g. 500000"
                  value={principalRupees}
                  onChange={(e) => setPrincipalRupees(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-brand-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Interest Rate (% p.a.)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={interestRate}
                    onChange={(e) => setInterestRate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Tenure (Total Months) *
                  </label>
                  <input
                    type="number"
                    required
                    value={tenureMonths}
                    onChange={(e) => setTenureMonths(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Repayment Frequency / Interval *
                </label>
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-brand-500"
                >
                  <option value="MONTHLY">Every 1 Month (Monthly EMI)</option>
                  <option value="TWO_MONTHS">Every 2 Months (Bi-Monthly)</option>
                  <option value="QUARTERLY">Every 3 Months (Quarterly)</option>
                  <option value="HALF_YEARLY">Every 6 Months (Half Yearly)</option>
                  <option value="YEARLY">Every 1 Year (Yearly)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Loan Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    First EMI Due Date
                  </label>
                  <input
                    type="date"
                    value={firstEmiDate}
                    onChange={(e) => setFirstEmiDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              {/* Intimation & Reminder Notice Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-amber-50/70 rounded-xl border border-amber-200/80">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-amber-900 mb-1">
                    First Intimation Date
                  </label>
                  <input
                    type="date"
                    value={intimationDate}
                    onChange={(e) => setIntimationDate(e.target.value)}
                    className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-amber-500"
                  />
                  <span className="text-[10px] text-amber-700 mt-0.5 block">Start reminding before payment date</span>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-amber-900 mb-1">
                    Reminder Notice Advance
                  </label>
                  <select
                    value={remindDays}
                    onChange={(e) => setRemindDays(e.target.value)}
                    className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-amber-500 font-semibold"
                  >
                    <option value="3">3 Days Before Due Date</option>
                    <option value="5">5 Days Before Due Date</option>
                    <option value="7">7 Days Before Due Date (1 Week)</option>
                    <option value="15">15 Days Before Due Date</option>
                  </select>
                  <span className="text-[10px] text-amber-700 mt-0.5 block">Pre-due notification alert interval</span>
                </div>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-sm disabled:opacity-50"
              >
                {saving ? 'Calculating Amortization...' : 'Create Loan & Schedule'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EMI PAYMENT LOG MODAL */}
      {logModalLoan && (() => {
        const paidList = (logModalLoan.installments || []).filter((i) => i.status === 'PAID');
        const totalPaid = paidList.reduce((sum, i) => sum + (i.paidAmount || i.emiAmount), 0);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
            <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="font-bold text-base text-slate-800">EMI Payment Log</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{logModalLoan.loanName}</p>
                </div>
                <button onClick={() => setLogModalLoan(null)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 bg-indigo-50 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-indigo-700">EMI</span>
                    <p className="text-sm font-black text-indigo-900 mt-0.5">{formatINR(logModalLoan.emiAmount)}</p>
                  </div>
                  <div className="p-2.5 bg-emerald-50 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-emerald-700">Paid ({paidList.length})</span>
                    <p className="text-sm font-black text-emerald-900 mt-0.5">{formatINR(totalPaid)}</p>
                  </div>
                  <div className="p-2.5 bg-slate-100 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-slate-600">Tenure</span>
                    <p className="text-sm font-black text-slate-800 mt-0.5">{logModalLoan.tenureMonths}M</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Paid EMIs ({paidList.length})
                  </h4>
                  {paidList.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center bg-slate-50 rounded-xl">
                      No EMI payments recorded yet.
                    </p>
                  ) : (
                    paidList.map((inst) => (
                      <div key={inst.id} className="p-3 bg-slate-50 rounded-xl flex items-center justify-between text-xs border border-slate-200/70">
                        <div>
                          <p className="font-bold text-slate-800">
                            EMI #{inst.installmentNumber} • Due {formatDate(inst.dueDate)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Paid {inst.paidDate ? formatDate(inst.paidDate) : '-'} • {(inst as any).paymentMethod || 'BANK'}
                          </p>
                        </div>
                        <span className="font-black text-emerald-700">
                          {formatINR(inst.paidAmount || inst.emiAmount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default Loans;
