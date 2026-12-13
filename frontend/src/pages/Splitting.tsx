import React, { useEffect, useMemo, useState } from 'react';
import api from '../api/client';
import { formatINR } from '../utils/formatters';
import { useScope } from '../context/ScopeContext';
import { useSocket } from '../context/SocketContext';
import {
  PieChart,
  RefreshCw,
  CheckCircle2,
  Trash2,
  Wallet,
  CreditCard,
  Shield,
  Building2,
  PiggyBank,
  Home,
  Plus,
  UserCheck,
} from 'lucide-react';

type SplitPeriod = 'DAY' | 'MONTH' | 'HALF_YEARLY' | 'YEARLY';

const PERIOD_OPTIONS: { key: SplitPeriod; label: string; hint: string }[] = [
  { key: 'DAY', label: 'Day', hint: 'Daily collection reserve' },
  { key: 'MONTH', label: 'Month', hint: 'Monthly obligation target' },
  { key: 'HALF_YEARLY', label: 'Half Yearly', hint: '6-month obligation target' },
  { key: 'YEARLY', label: 'Yearly', hint: 'Annual obligation target' },
];

interface SplitSummaryResponse {
  period: SplitPeriod;
  targets: {
    emiTarget: number;
    insuranceTarget: number;
    dealerTarget: number;
    rentTarget: number;
    staffTarget: number;
    totalObligationTarget: number;
  };
  reserves: {
    totalCollected: number;
    totalEmiReserved: number;
    totalInsuranceReserved: number;
    totalDealerReserved: number;
    totalRentReserved: number;
    totalStaffReserved: number;
    totalSavingsReserved: number;
  };
  breakdown: {
    emis: Array<{ id: string; name: string; baseAmount: number; periodTarget: number; nextDueDate: string | null }>;
    insurance: Array<{ id: string; name: string; frequency: string; baseAmount: number; periodTarget: number; nextDueDate: string | null }>;
    dealers: Array<{ id: string; name: string; baseAmount: number; periodTarget: number; nextDueDate: string | null }>;
    fixedBills?: Array<{ id: string; name: string; scope: string; baseAmount: number; periodTarget: number }>;
    staff?: Array<{ id: string; name: string; baseAmount: number; periodTarget: number }>;
  };
  history: Array<{
    id: string;
    createdAt: string;
    period: SplitPeriod;
    collectionAmount: number;
    cashAmount?: number;
    accountAmount?: number;
    emiAmount: number;
    insuranceAmount: number;
    dealerAmount: number;
    rentAmount?: number;
    savingsAmount: number;
    notes: string;
    accountName: string | null;
  }>;
}

const Splitting: React.FC = () => {
  const { scope } = useScope();
  const { lastEvent } = useSocket();

  const [period, setPeriod] = useState<SplitPeriod>('DAY');
  const [data, setData] = useState<SplitSummaryResponse | null>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Calculator State
  const [cashRupees, setCashRupees] = useState('2000');
  const [accountRupees, setAccountRupees] = useState('3000');
  const [splitMode, setSplitMode] = useState<'AUTO' | 'PERCENT'>('AUTO');
  const [emiPct, setEmiPct] = useState('20');
  const [insurancePct, setInsurancePct] = useState('10');
  const [dealerPct, setDealerPct] = useState('30');
  const [rentPct, setRentPct] = useState('10');
  const [staffPct, setStaffPct] = useState('10');
  const [billName, setBillName] = useState('Shop Rent');
  const [billMonthlyRupees, setBillMonthlyRupees] = useState('');
  const [selectedCashAcc, setSelectedCashAcc] = useState('');
  const [selectedAcc, setSelectedAcc] = useState('');
  const [depositToAccount, setDepositToAccount] = useState(false);
  const [notes, setNotes] = useState('');
  const [activeTab, setActiveTab] = useState<'OBLIGATIONS' | 'HISTORY'>('OBLIGATIONS');

  const fetchSummary = async () => {
    try {
      setLoading(true);
      const [sRes, aRes] = await Promise.all([
        api.get(`/splitting/summary?period=DAY&scope=${scope}`),
        api.get('/payment-accounts'),
      ]);
      setData(sRes.data);
      const accs = Array.isArray(aRes.data) ? aRes.data : aRes.data?.accounts || [];
      setAccounts(accs);
      if (accs.length > 0) {
        if (!selectedCashAcc) {
          const cashFirst = accs.find((a: any) => a.type === 'CASH') || accs[0];
          setSelectedCashAcc(cashFirst.id);
        }
        if (!selectedAcc) {
          const bankFirst = accs.find((a: any) => a.type !== 'CASH') || accs[0];
          setSelectedAcc(bankFirst.id);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, [scope]);

  useEffect(() => {
    if (lastEvent) fetchSummary();
  }, [lastEvent]);

  const computedView = useMemo(() => {
    if (!data) {
      return {
        targets: { emiTarget: 0, insuranceTarget: 0, dealerTarget: 0, rentTarget: 0, staffTarget: 0, totalObligationTarget: 0 },
        breakdown: { emis: [], insurance: [], dealers: [], fixedBills: [], staff: [] },
      };
    }

    const INS_MULT: Record<string, number> = {
      MONTHLY: 12,
      TWO_MONTHS: 6,
      QUARTERLY: 4,
      HALF_YEARLY: 2,
      YEARLY: 1,
      SINGLE: 1,
    };

    const emis = (data.breakdown?.emis || []).map((l) => {
      const m = l.baseAmount;
      const periodTarget =
        period === 'DAY' ? Math.round(m / 30) : period === 'MONTH' ? m : period === 'HALF_YEARLY' ? m * 6 : m * 12;
      return { ...l, periodTarget };
    });

    const insurance = (data.breakdown?.insurance || []).map((p) => {
      const annual = p.baseAmount * (INS_MULT[p.frequency] || 1);
      const periodTarget =
        period === 'DAY'
          ? Math.round(annual / 365)
          : period === 'MONTH'
          ? Math.round(annual / 12)
          : period === 'HALF_YEARLY'
          ? Math.round(annual / 2)
          : annual;
      return { ...p, periodTarget };
    });

    const nowMs = Date.now();
    const dealers = (data.breakdown?.dealers || []).map((d) => {
      const daysUntilVisit = d.nextDueDate
        ? Math.max(1, Math.min(30, Math.ceil((new Date(d.nextDueDate).getTime() - nowMs) / 86400000)))
        : 7;
      const periodTarget =
        period === 'DAY'
          ? Math.round(d.baseAmount / daysUntilVisit)
          : period === 'MONTH'
          ? d.baseAmount
          : period === 'HALF_YEARLY'
          ? d.baseAmount * 6
          : d.baseAmount * 12;
      return { ...d, periodTarget };
    });

    const fixedBills = (data.breakdown?.fixedBills || []).map((b) => {
      const m = b.baseAmount;
      const periodTarget =
        period === 'DAY' ? Math.round(m / 30) : period === 'MONTH' ? m : period === 'HALF_YEARLY' ? m * 6 : m * 12;
      return { ...b, periodTarget };
    });

    const staff = (data.breakdown?.staff || []).map((s) => {
      const m = s.baseAmount;
      const periodTarget =
        period === 'DAY' ? Math.round(m / 30) : period === 'MONTH' ? m : period === 'HALF_YEARLY' ? m * 6 : m * 12;
      return { ...s, periodTarget };
    });

    const emiTarget = emis.reduce((s, i) => s + i.periodTarget, 0);
    const insuranceTarget = insurance.reduce((s, i) => s + i.periodTarget, 0);
    const dealerTarget = dealers.reduce((s, i) => s + i.periodTarget, 0);
    const rentTarget = fixedBills.reduce((s, i) => s + i.periodTarget, 0);
    const staffTarget = staff.reduce((s, i) => s + i.periodTarget, 0);

    return {
      targets: {
        emiTarget,
        insuranceTarget,
        dealerTarget,
        rentTarget,
        staffTarget,
        totalObligationTarget: emiTarget + insuranceTarget + dealerTarget + rentTarget + staffTarget,
      },
      breakdown: { emis, insurance, dealers, fixedBills, staff },
    };
  }, [data, period]);

  const allPeriodTotals = useMemo(() => {
    if (!data) return { day: 0, month: 0, halfYearly: 0, yearly: 0 };
    const INS_MULT: Record<string, number> = {
      MONTHLY: 12,
      TWO_MONTHS: 6,
      QUARTERLY: 4,
      HALF_YEARLY: 2,
      YEARLY: 1,
      SINGLE: 1,
    };
    const nowMs = Date.now();
    const sumFor = (p: SplitPeriod) => {
      const emi = (data.breakdown?.emis || []).reduce((s, l) => {
        const m = l.baseAmount;
        return s + (p === 'DAY' ? Math.round(m / 30) : p === 'MONTH' ? m : p === 'HALF_YEARLY' ? m * 6 : m * 12);
      }, 0);
      const ins = (data.breakdown?.insurance || []).reduce((s, item) => {
        const ann = item.baseAmount * (INS_MULT[item.frequency] || 1);
        return s + (p === 'DAY' ? Math.round(ann / 365) : p === 'MONTH' ? Math.round(ann / 12) : p === 'HALF_YEARLY' ? Math.round(ann / 2) : ann);
      }, 0);
      const dlr = (data.breakdown?.dealers || []).reduce((s, d) => {
        const days = d.nextDueDate ? Math.max(1, Math.min(30, Math.ceil((new Date(d.nextDueDate).getTime() - nowMs) / 86400000))) : 7;
        return s + (p === 'DAY' ? Math.round(d.baseAmount / days) : p === 'MONTH' ? d.baseAmount : p === 'HALF_YEARLY' ? d.baseAmount * 6 : d.baseAmount * 12);
      }, 0);
      const rent = (data.breakdown?.fixedBills || []).reduce((s, b) => {
        const m = b.baseAmount;
        return s + (p === 'DAY' ? Math.round(m / 30) : p === 'MONTH' ? m : p === 'HALF_YEARLY' ? m * 6 : m * 12);
      }, 0);
      const stf = (data.breakdown?.staff || []).reduce((s, st) => {
        const m = st.baseAmount;
        return s + (p === 'DAY' ? Math.round(m / 30) : p === 'MONTH' ? m : p === 'HALF_YEARLY' ? m * 6 : m * 12);
      }, 0);
      return emi + ins + dlr + rent + stf;
    };
    return {
      day: sumFor('DAY'),
      month: sumFor('MONTH'),
      halfYearly: sumFor('HALF_YEARLY'),
      yearly: sumFor('YEARLY'),
    };
  }, [data]);

  const cashPaise = Math.max(0, Math.round((parseFloat(cashRupees) || 0) * 100));
  const accountPaise = Math.max(0, Math.round((parseFloat(accountRupees) || 0) * 100));
  const collectionPaise = cashPaise + accountPaise;

  const splitResult = useMemo(() => {
    const targets = computedView.targets;

    if (collectionPaise <= 0) {
      return { emi: 0, insurance: 0, dealer: 0, rent: 0, staff: 0, savings: 0 };
    }

    if (splitMode === 'PERCENT') {
      const eP = Math.max(0, parseFloat(emiPct) || 0);
      const iP = Math.max(0, parseFloat(insurancePct) || 0);
      const dP = Math.max(0, parseFloat(dealerPct) || 0);
      const rP = Math.max(0, parseFloat(rentPct) || 0);
      const sP = Math.max(0, parseFloat(staffPct) || 0);
      const totalP = eP + iP + dP + rP + sP;
      const factor = totalP > 100 ? 100 / totalP : 1;

      const emi = Math.round(collectionPaise * ((eP * factor) / 100));
      const insurance = Math.round(collectionPaise * ((iP * factor) / 100));
      const dealer = Math.round(collectionPaise * ((dP * factor) / 100));
      const rent = Math.round(collectionPaise * ((rP * factor) / 100));
      const staff = Math.round(collectionPaise * ((sP * factor) / 100));
      const savings = Math.max(0, collectionPaise - (emi + insurance + dealer + rent + staff));
      return { emi, insurance, dealer, rent, staff, savings };
    }

    // AUTO mode: reserve exact period targets; if collection < total target, scale proportionally
    const totalNeed = targets.totalObligationTarget;
    if (totalNeed <= 0) {
      return { emi: 0, insurance: 0, dealer: 0, rent: 0, staff: 0, savings: collectionPaise };
    }

    if (collectionPaise >= totalNeed) {
      const emi = targets.emiTarget;
      const insurance = targets.insuranceTarget;
      const dealer = targets.dealerTarget;
      const rent = targets.rentTarget;
      const staff = targets.staffTarget;
      const savings = collectionPaise - (emi + insurance + dealer + rent + staff);
      return { emi, insurance, dealer, rent, staff, savings };
    }

    const ratio = collectionPaise / totalNeed;
    const emi = Math.round(targets.emiTarget * ratio);
    const insurance = Math.round(targets.insuranceTarget * ratio);
    const dealer = Math.round(targets.dealerTarget * ratio);
    const rent = Math.round(targets.rentTarget * ratio);
    const staff = Math.max(0, collectionPaise - emi - insurance - dealer - rent);
    return { emi, insurance, dealer, rent, staff, savings: 0 };
  }, [collectionPaise, computedView, splitMode, emiPct, insurancePct, dealerPct, rentPct, staffPct]);

  const pctOf = (part: number) =>
    collectionPaise > 0 ? `${((part / collectionPaise) * 100).toFixed(1)}%` : '0%';

  const handleSaveSplit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (collectionPaise <= 0) {
      alert('Please enter a valid collection amount.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/splitting/record', {
        collectionRupees: collectionPaise / 100,
        cashRupees: cashPaise / 100,
        accountRupees: accountPaise / 100,
        period,
        emiRupees: splitResult.emi / 100,
        insuranceRupees: splitResult.insurance / 100,
        dealerRupees: splitResult.dealer / 100,
        rentRupees: splitResult.rent / 100,
        staffRupees: splitResult.staff / 100,
        savingsRupees: splitResult.savings / 100,
        cashAccountId: selectedCashAcc || undefined,
        paymentAccountId: selectedAcc || undefined,
        depositToAccount,
        notes,
      });
      setNotes('');
      await fetchSummary();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to save split entry');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFixedBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(billMonthlyRupees);
    if (!billName.trim() || !amt || amt <= 0) return;
    try {
      await api.post('/splitting/fixed-bills', {
        name: billName.trim(),
        monthlyRupees: amt,
        scope: scope === 'PERSONAL' ? 'PERSONAL' : 'BUSINESS',
      });
      setBillMonthlyRupees('');
      await fetchSummary();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to add monthly fixed bill');
    }
  };

  const handleDeleteFixedBill = async (id: string) => {
    try {
      await api.delete(`/splitting/fixed-bills/${id}`);
      await fetchSummary();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete fixed bill');
    }
  };

  const handleDeleteEntry = async (id: string) => {
    if (!window.confirm('Delete this split record?')) return;
    try {
      await api.delete(`/splitting/${id}`);
      await fetchSummary();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete split entry');
    }
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-12">
      {/* Top Header + Period Selector */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <div className="flex items-center space-x-2">
            <PieChart className="w-6 h-6 text-brand-600" />
            <h2 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">
              Splitting &amp; Reserve Buckets
            </h2>
          </div>
          <p className="text-xs text-slate-500 font-medium mt-1">
            Auto-split your collections into EMIs, Insurance, Dealers &amp; Pure Savings by Day, Month, Half Yearly, or Yearly
          </p>
        </div>

        {/* Period Selector */}
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start md:self-auto">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setPeriod(opt.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                period === opt.key
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center space-y-2 bg-white rounded-2xl border border-slate-200/80">
          <RefreshCw className="w-8 h-8 animate-spin text-brand-600" />
          <span>Calculating reserve targets...</span>
        </div>
      ) : (
        <>
          {/* Live Calculator & Split Result */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Collection Input & Save Form */}
            <form
              onSubmit={handleSaveSplit}
              className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                  1. Enter {PERIOD_OPTIONS.find((p) => p.key === period)?.label} Collection
                </h3>
                <div className="flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setSplitMode('AUTO')}
                    className={`px-2.5 py-1 rounded-md ${
                      splitMode === 'AUTO' ? 'bg-white text-brand-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Smart Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode('PERCENT')}
                    className={`px-2.5 py-1 rounded-md ${
                      splitMode === 'PERCENT' ? 'bg-white text-brand-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Custom %
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Cash Collection (₹)
                  </label>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={cashRupees}
                    onChange={(e) => setCashRupees(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="e.g. 2000"
                    className="no-spinner w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-black text-slate-900 focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Account / UPI (₹)
                  </label>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={accountRupees}
                    onChange={(e) => setAccountRupees(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    placeholder="e.g. 3000"
                    className="no-spinner w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-black text-slate-900 focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="px-3.5 py-2 bg-slate-900 text-white rounded-xl flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">Combined Total (Cash + Account):</span>
                <span className="text-base font-black text-emerald-400">{formatINR(collectionPaise)}</span>
              </div>

              {splitMode === 'PERCENT' && (
                <div className="grid grid-cols-4 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200/70">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">EMI %</label>
                    <input
                      type="number"
                      step="any"
                      value={emiPct}
                      onChange={(e) => setEmiPct(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      className="no-spinner w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Insurance %</label>
                    <input
                      type="number"
                      step="any"
                      value={insurancePct}
                      onChange={(e) => setInsurancePct(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      className="no-spinner w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Dealer %</label>
                    <input
                      type="number"
                      step="any"
                      value={dealerPct}
                      onChange={(e) => setDealerPct(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      className="no-spinner w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Rent %</label>
                    <input
                      type="number"
                      step="any"
                      value={rentPct}
                      onChange={(e) => setRentPct(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      className="no-spinner w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Cash Account
                    </label>
                    <select
                      value={selectedCashAcc}
                      onChange={(e) => setSelectedCashAcc(e.target.value)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl text-xs font-medium bg-white"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({formatINR(acc.balance ?? acc.currentBalance ?? 0)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                      Bank / UPI Account
                    </label>
                    <select
                      value={selectedAcc}
                      onChange={(e) => setSelectedAcc(e.target.value)}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl text-xs font-medium bg-white"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({formatINR(acc.balance ?? acc.currentBalance ?? 0)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={depositToAccount}
                    onChange={(e) => setDepositToAccount(e.target.checked)}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span>
                    Credit Cash ({formatINR(cashPaise)}) &amp; Bank ({formatINR(accountPaise)}) balances
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Sunday evening collection"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={saving || collectionPaise <= 0}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-xs shadow-md disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Split to Reserve Buckets'}</span>
              </button>

              {/* Total Required Reserve Across All Categories (Day, Month, Half Yearly, Yearly) */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  Total Required Reserve (EMI + Ins + Dealer + Rent + Staff)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Day</span>
                    <span className="font-black text-slate-900">{formatINR(allPeriodTotals.day)}</span>
                  </div>
                  <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Month</span>
                    <span className="font-black text-indigo-700">{formatINR(allPeriodTotals.month)}</span>
                  </div>
                  <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Half Yearly</span>
                    <span className="font-black text-sky-700">{formatINR(allPeriodTotals.halfYearly)}</span>
                  </div>
                  <div className="p-2 bg-slate-50 rounded-xl border border-slate-200/70">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Yearly</span>
                    <span className="font-black text-emerald-700">{formatINR(allPeriodTotals.yearly)}</span>
                  </div>
                </div>
              </div>
            </form>

            {/* Right: 4 Live Split Buckets + Cumulative Saved */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white p-4 rounded-2xl border border-indigo-200/80 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-indigo-500" />
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span className="flex items-center gap-1">
                      <CreditCard className="w-3.5 h-3.5 text-indigo-500" /> EMI Reserve
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px]">
                      {pctOf(splitResult.emi)}
                    </span>
                  </div>
                  <p className="text-2xl font-black text-indigo-700 mt-1">{formatINR(splitResult.emi)}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {period} Target: {formatINR(computedView.targets.emiTarget)}
                  </p>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-sky-200/80 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-sky-500" />
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span className="flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5 text-sky-500" /> Insurance Reserve
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[10px]">
                      {pctOf(splitResult.insurance)}
                    </span>
                  </div>
                  <p className="text-2xl font-black text-sky-700 mt-1">{formatINR(splitResult.insurance)}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {period} Target: {formatINR(computedView.targets.insuranceTarget)}
                  </p>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-amber-200/80 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500" />
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span className="flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-amber-600" /> Dealer Reserve
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px]">
                      {pctOf(splitResult.dealer)}
                    </span>
                  </div>
                  <p className="text-2xl font-black text-amber-700 mt-1">{formatINR(splitResult.dealer)}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {period} Target: {formatINR(computedView.targets.dealerTarget)}
                  </p>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-purple-200/80 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-purple-500" />
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span className="flex items-center gap-1">
                      <Home className="w-3.5 h-3.5 text-purple-600" /> Shop Rent &amp; Bills
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 text-[10px]">
                      {pctOf(splitResult.rent)}
                    </span>
                  </div>
                  <p className="text-2xl font-black text-purple-700 mt-1">{formatINR(splitResult.rent)}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {period} Target: {formatINR(computedView.targets.rentTarget)}
                  </p>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-teal-200/80 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-teal-500" />
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span className="flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-teal-600" /> Staff Salaries
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 text-[10px]">
                      {pctOf(splitResult.staff)}
                    </span>
                  </div>
                  <p className="text-2xl font-black text-teal-700 mt-1">{formatINR(splitResult.staff)}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {period} Target: {formatINR(computedView.targets.staffTarget)}
                  </p>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-sm relative overflow-hidden">
                  <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                    <span className="flex items-center gap-1">
                      <PiggyBank className="w-3.5 h-3.5 text-emerald-600" /> Pure Savings
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px]">
                      {pctOf(splitResult.savings)}
                    </span>
                  </div>
                  <p className="text-2xl font-black text-emerald-600 mt-1">{formatINR(splitResult.savings)}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Remaining after all reserves</p>
                </div>
              </div>

              {/* Cash vs Account Keeping Guide */}
              {(() => {
                const bankNeeded = splitResult.emi + splitResult.insurance;
                const cashTransferNeeded = Math.max(0, bankNeeded - accountPaise);
                const keepInAccount = Math.min(accountPaise, bankNeeded);
                const extraInAccount = Math.max(0, accountPaise - bankNeeded);
                const keepInCash = Math.max(0, cashPaise - cashTransferNeeded);
                return (
                  <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Where To Keep (Cash vs Account Guide)
                      </span>
                      <span className="text-[11px] font-bold text-indigo-700">
                        Bank Need (EMI + Ins): {formatINR(bankNeeded)}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                        <span className="text-[10px] font-bold uppercase text-slate-500">Keep in Bank / Account</span>
                        <p className="text-sm font-black text-indigo-700 mt-0.5">{formatINR(keepInAccount + extraInAccount)}</p>
                        <p className="text-[11px] text-slate-500">
                          {cashTransferNeeded > 0
                            ? `Deposit ${formatINR(cashTransferNeeded)} from Cash to cover EMI + Insurance`
                            : `${formatINR(keepInAccount)} reserved for EMI + Ins`}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
                        <span className="text-[10px] font-bold uppercase text-slate-500">Keep in Cash (Hand)</span>
                        <p className="text-sm font-black text-emerald-700 mt-0.5">{formatINR(keepInCash)}</p>
                        <p className="text-[11px] text-slate-500">
                          For Dealers ({formatINR(splitResult.dealer)}) &amp; Cash Savings
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Cumulative Saved Reserve Totals */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-brand-600" />
                    Cumulative Saved Reserve Buckets (All Recorded Splits)
                  </span>
                  <span className="text-xs font-bold text-slate-500">
                    Total Split: {formatINR(data?.reserves.totalCollected || 0)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  <div className="p-2.5 bg-indigo-50/70 rounded-xl">
                    <span className="text-[10px] font-bold text-indigo-700 uppercase">EMI Saved</span>
                    <p className="text-sm font-black text-indigo-900 mt-0.5">
                      {formatINR(data?.reserves.totalEmiReserved || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-sky-50/70 rounded-xl">
                    <span className="text-[10px] font-bold text-sky-700 uppercase">Insurance Saved</span>
                    <p className="text-sm font-black text-sky-900 mt-0.5">
                      {formatINR(data?.reserves.totalInsuranceReserved || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-amber-50/70 rounded-xl">
                    <span className="text-[10px] font-bold text-amber-800 uppercase">Dealer Saved</span>
                    <p className="text-sm font-black text-amber-900 mt-0.5">
                      {formatINR(data?.reserves.totalDealerReserved || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-purple-50/70 rounded-xl">
                    <span className="text-[10px] font-bold text-purple-800 uppercase">Rent Saved</span>
                    <p className="text-sm font-black text-purple-900 mt-0.5">
                      {formatINR(data?.reserves.totalRentReserved || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-teal-50/70 rounded-xl">
                    <span className="text-[10px] font-bold text-teal-800 uppercase">Staff Saved</span>
                    <p className="text-sm font-black text-teal-900 mt-0.5">
                      {formatINR(data?.reserves.totalStaffReserved || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 bg-emerald-50/70 rounded-xl col-span-2 sm:col-span-1">
                    <span className="text-[10px] font-bold text-emerald-700 uppercase">Pure Savings</span>
                    <p className="text-sm font-black text-emerald-900 mt-0.5">
                      {formatINR(data?.reserves.totalSavingsReserved || 0)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Tabs: Obligations Breakdown vs Split History */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('OBLIGATIONS')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeTab === 'OBLIGATIONS'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Obligations Breakdown ({period})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('HISTORY')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeTab === 'HISTORY'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Saved Split History ({data?.history.length || 0})
                </button>
              </div>
            </div>

            {activeTab === 'OBLIGATIONS' ? (
              <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="space-y-2">
                  <h4 className="font-bold text-purple-800 uppercase text-[11px] flex items-center justify-between">
                    <span>Shop Rent &amp; Fixed Bills ({computedView.breakdown.fixedBills.length})</span>
                  </h4>
                  <form onSubmit={handleAddFixedBill} className="flex gap-1.5">
                    <input
                      type="text"
                      value={billName}
                      onChange={(e) => setBillName(e.target.value)}
                      placeholder="Shop Rent"
                      className="flex-1 min-w-0 px-2 py-1.5 border border-slate-300 rounded-lg text-[11px]"
                    />
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={billMonthlyRupees}
                      onChange={(e) => setBillMonthlyRupees(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      placeholder="₹/mo"
                      className="no-spinner w-20 px-2 py-1.5 border border-slate-300 rounded-lg text-[11px] font-bold"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg shrink-0"
                      title="Add Monthly Fixed Bill"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </form>
                  {computedView.breakdown.fixedBills.length === 0 ? (
                    <p className="text-slate-400">Add your monthly Shop Rent above</p>
                  ) : (
                    computedView.breakdown.fixedBills.map((item) => (
                      <div key={item.id} className="p-2.5 bg-purple-50/60 rounded-xl flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-medium text-slate-700 truncate block">{item.name}</span>
                          <span className="text-[10px] text-slate-400">{formatINR(item.baseAmount)}/mo</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-bold text-purple-700">{formatINR(item.periodTarget)}</span>
                          <button
                            type="button"
                            onClick={() => handleDeleteFixedBill(item.id)}
                            className="text-slate-400 hover:text-rose-600"
                            title="Remove"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="space-y-2">
                  <h4 className="font-bold text-teal-800 uppercase text-[11px]">
                    Active Staff Salaries ({computedView.breakdown.staff.length})
                  </h4>
                  {computedView.breakdown.staff.length === 0 ? (
                    <p className="text-slate-400">No active staff</p>
                  ) : (
                    computedView.breakdown.staff.map((item) => (
                      <div key={item.id} className="p-2.5 bg-teal-50/60 rounded-xl flex justify-between gap-2">
                        <span className="font-medium text-slate-700 truncate">{item.name}</span>
                        <span className="font-bold text-teal-700 shrink-0">{formatINR(item.periodTarget)}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-bold text-indigo-800 uppercase text-[11px]">
                    Active EMIs ({computedView.breakdown.emis.length})
                  </h4>
                  {computedView.breakdown.emis.length === 0 ? (
                    <p className="text-slate-400">No active EMIs</p>
                  ) : (
                    computedView.breakdown.emis.map((item) => (
                      <div key={item.id} className="p-2.5 bg-slate-50 rounded-xl flex justify-between gap-2">
                        <span className="font-medium text-slate-700 truncate">{item.name}</span>
                        <span className="font-bold text-indigo-700 shrink-0">{formatINR(item.periodTarget)}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-bold text-sky-800 uppercase text-[11px]">
                    Active Insurance ({computedView.breakdown.insurance.length})
                  </h4>
                  {computedView.breakdown.insurance.length === 0 ? (
                    <p className="text-slate-400">No active insurance policies</p>
                  ) : (
                    computedView.breakdown.insurance.map((item) => (
                      <div key={item.id} className="p-2.5 bg-slate-50 rounded-xl flex justify-between gap-2">
                        <span className="font-medium text-slate-700 truncate">{item.name}</span>
                        <span className="font-bold text-sky-700 shrink-0">{formatINR(item.periodTarget)}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-bold text-amber-800 uppercase text-[11px]">
                    Pending Dealers ({computedView.breakdown.dealers.length})
                  </h4>
                  {computedView.breakdown.dealers.length === 0 ? (
                    <p className="text-slate-400">No pending dealer balances</p>
                  ) : (
                    computedView.breakdown.dealers.map((item) => (
                      <div key={item.id} className="p-2.5 bg-slate-50 rounded-xl flex justify-between gap-2">
                        <span className="font-medium text-slate-700 truncate">{item.name}</span>
                        <span className="font-bold text-amber-700 shrink-0">{formatINR(item.periodTarget)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {(data?.history || []).length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-400">No splits recorded yet.</p>
                ) : (
                  data?.history.map((h) => (
                    <div key={h.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-800">{formatINR(h.collectionAmount)}</span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                            {h.period}
                          </span>
                          <span className="text-slate-400">
                            {new Date(h.createdAt).toLocaleDateString('en-IN')}
                          </span>
                        </div>
                        <p className="text-slate-500 mt-0.5">
                          EMI: <strong>{formatINR(h.emiAmount)}</strong> • Insurance:{' '}
                          <strong>{formatINR(h.insuranceAmount)}</strong> • Dealer:{' '}
                          <strong>{formatINR(h.dealerAmount)}</strong> • Savings:{' '}
                          <strong className="text-emerald-700">{formatINR(h.savingsAmount)}</strong>
                          {h.notes ? ` — ${h.notes}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(h.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg self-end sm:self-center"
                        title="Delete Split Entry"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default Splitting;
