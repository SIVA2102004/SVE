import React, { useEffect, useRef, useState } from 'react';
import api from '../api/client';
import { formatINR } from '../utils/formatters';
import { useSocket } from '../context/SocketContext';
import { useScope } from '../context/ScopeContext';
import {
  Shield,
  Plus,
  RefreshCw,
  X,
  Calendar,
  CheckCircle,
  Edit2,
  Trash2,
  Search,
  ArrowUpDown,
  ChevronDown,
  History,
} from 'lucide-react';

interface InsurancePolicy {
  id: string;
  scope: string;
  insuranceType: string;
  policyName: string;
  company: string;
  policyNumber: string;
  policyHolder?: string;
  nominee?: string;
  sumAssured: number;
  premiumAmount: number;
  frequency: string;
  startDate: string;
  expiryDate: string;
  maturityDate?: string;
  nextPaymentDate?: string;
  nextIntimationDate?: string;
  reminderDays?: number;
  vehicleOrAsset?: string;
  status: string;
  notes?: string;
  paymentLogs?: Array<{
    id: string;
    amount: number;
    date: string;
    paymentMethod: string;
    description?: string | null;
  }>;
}

function addDaysStr(dateStr: string, days: number): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addCycleMonthsStr(dateStr: string, freq: string): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return '';
  const monthsMap: Record<string, number> = {
    MONTHLY: 1,
    TWO_MONTHS: 2,
    QUARTERLY: 3,
    HALF_YEARLY: 6,
    YEARLY: 12,
  };
  const step = monthsMap[freq];
  if (!step) return dateStr;

  const anchorDay = d.getDate();
  const targetMonth = d.getMonth() + step;
  const targetYear = d.getFullYear() + Math.floor(targetMonth / 12);
  const normMonth = ((targetMonth % 12) + 12) % 12;
  const maxDay = new Date(targetYear, normMonth + 1, 0).getDate();
  const finalDay = Math.min(anchorDay, maxDay);

  return `${targetYear}-${String(normMonth + 1).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
}

const FREQUENCY_LABELS: Record<string, string> = {
  MONTHLY: 'Every 1 Month (Monthly)',
  TWO_MONTHS: 'Every 2 Months (Bi-Monthly)',
  QUARTERLY: 'Every 3 Months (Quarterly)',
  HALF_YEARLY: 'Every 6 Months (Half Yearly)',
  YEARLY: 'Every 1 Year (Yearly)',
  SINGLE: 'Single One-Time Payment',
};

function formatFrequencyLabel(freq: string): string {
  return FREQUENCY_LABELS[freq] || freq;
}

const INSURANCE_MONTHS_MAP: Record<string, number> = {
  MONTHLY: 1,
  TWO_MONTHS: 2,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

function addMonthsUTCClient(baseDate: Date, monthsToAdd: number): Date {
  const anchorDay = baseDate.getUTCDate();
  const targetYear = baseDate.getUTCFullYear();
  const targetMonth = baseDate.getUTCMonth() + monthsToAdd;
  const normalizedYear = targetYear + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const maxDayInTargetMonth = new Date(Date.UTC(normalizedYear, normalizedMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(normalizedYear, normalizedMonth, Math.min(anchorDay, maxDayInTargetMonth)));
}

function toUTCDateOnly(dateInput?: string | null): Date | null {
  if (!dateInput) return null;
  const iso = dateInput.slice(0, 10);
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function computePolicyPaymentTotals(p: InsurancePolicy) {
  const isCompletedPolicy = p.status === 'COMPLETED' || p.status === 'PAID';
  const premium = Math.max(0, Number(p.premiumAmount) || 0);

  if (p.frequency === 'SINGLE') {
    const paidInstallments = isCompletedPolicy ? 1 : 0;
    const remainingInstallments = 1 - paidInstallments;
    return {
      totalInstallments: 1,
      paidInstallments,
      remainingInstallments,
      totalAmount: premium,
      paidAmount: paidInstallments * premium,
      remainingAmount: remainingInstallments * premium,
    };
  }

  const start = toUTCDateOnly(p.startDate) || toUTCDateOnly(p.nextPaymentDate) || toUTCDateOnly(p.expiryDate);
  const end = toUTCDateOnly(p.expiryDate) || start;
  const nextDue = toUTCDateOnly(p.nextPaymentDate) || end;

  if (!start || !end) {
    return {
      totalInstallments: 1,
      paidInstallments: isCompletedPolicy ? 1 : 0,
      remainingInstallments: isCompletedPolicy ? 0 : 1,
      totalAmount: premium,
      paidAmount: isCompletedPolicy ? premium : 0,
      remainingAmount: isCompletedPolicy ? 0 : premium,
    };
  }

  const stepMonths = INSURANCE_MONTHS_MAP[p.frequency] || 12;
  const scheduleDates: Date[] = [];
  for (let k = 0; k < 600; k++) {
    const d = addMonthsUTCClient(start, k * stepMonths);
    if (d > end) break;
    scheduleDates.push(d);
  }
  if (scheduleDates.length === 0) scheduleDates.push(start);

  const totalInstallments = scheduleDates.length;
  const paidInstallments = isCompletedPolicy
    ? totalInstallments
    : Math.min(totalInstallments, scheduleDates.filter((d) => (nextDue ? d < nextDue : false)).length);
  const remainingInstallments = Math.max(0, totalInstallments - paidInstallments);

  return {
    totalInstallments,
    paidInstallments,
    remainingInstallments,
    totalAmount: totalInstallments * premium,
    paidAmount: paidInstallments * premium,
    remainingAmount: remainingInstallments * premium,
  };
}

const MONTH_OPTIONS = [
  { index: 0, short: 'Jan', full: 'January' },
  { index: 1, short: 'Feb', full: 'February' },
  { index: 2, short: 'Mar', full: 'March' },
  { index: 3, short: 'Apr', full: 'April' },
  { index: 4, short: 'May', full: 'May' },
  { index: 5, short: 'Jun', full: 'June' },
  { index: 6, short: 'Jul', full: 'July' },
  { index: 7, short: 'Aug', full: 'August' },
  { index: 8, short: 'Sep', full: 'September' },
  { index: 9, short: 'Oct', full: 'October' },
  { index: 10, short: 'Nov', full: 'November' },
  { index: 11, short: 'Dec', full: 'December' },
];

function getPolicyUpcomingDueMonths(p: InsurancePolicy): Set<number> {
  const months = new Set<number>();
  if (p.status === 'COMPLETED' || p.status === 'PAID') return months;

  const nextDue = toUTCDateOnly(p.nextPaymentDate) || toUTCDateOnly(p.expiryDate);
  if (p.frequency === 'SINGLE') {
    if (nextDue) months.add(nextDue.getUTCMonth());
    return months;
  }

  const start = toUTCDateOnly(p.startDate) || nextDue;
  const end = toUTCDateOnly(p.expiryDate) || nextDue;
  if (!start || !end) return months;

  const stepMonths = INSURANCE_MONTHS_MAP[p.frequency] || 12;
  for (let k = 0; k < 600; k++) {
    const d = addMonthsUTCClient(start, k * stepMonths);
    if (d > end) break;
    if (!nextDue || d >= nextDue) {
      months.add(d.getUTCMonth());
    }
    if (months.size === 12) break;
  }
  if (months.size === 0 && nextDue) {
    months.add(nextDue.getUTCMonth());
  }
  return months;
}

const Insurance: React.FC = () => {
  const [policies, setPolicies] = useState<InsurancePolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<InsurancePolicy | null>(null);
  const [payModalPolicy, setPayModalPolicy] = useState<InsurancePolicy | null>(null);
  const [logModalPolicy, setLogModalPolicy] = useState<InsurancePolicy | null>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedAcc, setSelectedAcc] = useState('');
  const [payMode, setPayMode] = useState('BANK');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'BY_MONTH' | 'OVERDUE' | 'COMPLETED'>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [monthDropdownOpen, setMonthDropdownOpen] = useState(false);
  const monthDropdownRef = useRef<HTMLDivElement | null>(null);
  const [startDateOrder, setStartDateOrder] = useState<'desc' | 'asc'>('desc');

  // Form State
  const { scope } = useScope();
  const [formScope, setFormScope] = useState<'PERSONAL' | 'BUSINESS'>(
    scope === 'BUSINESS' ? 'BUSINESS' : 'PERSONAL'
  );
  const [policyName, setPolicyName] = useState('');
  const [company, setCompany] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [policyHolder, setPolicyHolder] = useState('');
  const [nominee, setNominee] = useState('');
  const [insuranceType, setInsuranceType] = useState('Health Insurance');
  const [sumAssuredRupees, setSumAssuredRupees] = useState('');
  const [premiumAmountRupees, setPremiumAmountRupees] = useState('');
  const [frequency, setFrequency] = useState('YEARLY');
  const [startDate, setStartDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [maturityDate, setMaturityDate] = useState('');
  const [nextPaymentDate, setNextPaymentDate] = useState('');
  const [intimationDate, setIntimationDate] = useState('');
  const [remindDays, setRemindDays] = useState('5');
  const [vehicleOrAsset, setVehicleOrAsset] = useState('');
  const [notes, setNotes] = useState('');

  const { lastEvent } = useSocket();

  const fetchPolicies = async () => {
    try {
      setLoading(true);
      const [pRes, aRes] = await Promise.all([
        api.get('/insurance'),
        api.get('/payment-accounts'),
      ]);
      const list = Array.isArray(pRes.data) ? pRes.data : pRes.data?.policies || [];
      const accs = Array.isArray(aRes.data) ? aRes.data : aRes.data?.accounts || [];
      setPolicies(list);
      setAccounts(accs);
      if (accs.length > 0) setSelectedAcc(accs[0].id);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPolicies();
  }, []);

  useEffect(() => {
    if (lastEvent) fetchPolicies();
  }, [lastEvent]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (monthDropdownRef.current && !monthDropdownRef.current.contains(e.target as Node)) {
        setMonthDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const resetForm = () => {
    setEditingPolicy(null);
    setPolicyName('');
    setCompany('');
    setPolicyNumber('');
    setPolicyHolder('');
    setNominee('');
    setInsuranceType('Health Insurance');
    setSumAssuredRupees('');
    setPremiumAmountRupees('');
    setFrequency('YEARLY');
    setStartDate('');
    setExpiryDate('');
    setMaturityDate('');
    setNextPaymentDate('');
    setIntimationDate('');
    setRemindDays('5');
    setVehicleOrAsset('');
    setNotes('');
  };

  const handleFrequencyChange = (newFreq: string) => {
    setFrequency(newFreq);
    const adv = parseInt(remindDays, 10) || 0;
    if (newFreq === 'SINGLE') {
      const baseDue = expiryDate || nextPaymentDate;
      if (baseDue) {
        setNextPaymentDate(baseDue);
        setIntimationDate(addDaysStr(baseDue, -adv));
      }
      return;
    }

    if (nextPaymentDate) {
      setIntimationDate(addDaysStr(nextPaymentDate, -adv));
    } else if (startDate) {
      let computedDue = addCycleMonthsStr(startDate, newFreq);
      if (expiryDate && computedDue > expiryDate) computedDue = expiryDate;
      setNextPaymentDate(computedDue);
      setIntimationDate(addDaysStr(computedDue, -adv));
    } else if (expiryDate) {
      setIntimationDate(addDaysStr(expiryDate, -adv));
    }
  };

  const handleStartDateChange = (newStart: string) => {
    setStartDate(newStart);
    if (!newStart || frequency === 'SINGLE') return;
    if (!nextPaymentDate) {
      const adv = parseInt(remindDays, 10) || 0;
      let computedDue = addCycleMonthsStr(newStart, frequency);
      if (expiryDate && computedDue > expiryDate) computedDue = expiryDate;
      setNextPaymentDate(computedDue);
      setIntimationDate(addDaysStr(computedDue, -adv));
    }
  };

  const handleNextPaymentDateChange = (newDue: string) => {
    setNextPaymentDate(newDue);
    if (newDue) {
      const adv = parseInt(remindDays, 10) || 0;
      setIntimationDate(addDaysStr(newDue, -adv));
    }
  };

  const handleIntimationDateChange = (newIntimation: string) => {
    setIntimationDate(newIntimation);
    if (newIntimation && !nextPaymentDate) {
      const adv = parseInt(remindDays, 10) || 0;
      let derivedDue = addDaysStr(newIntimation, adv);
      if (expiryDate && derivedDue > expiryDate) derivedDue = expiryDate;
      setNextPaymentDate(derivedDue);
    }
  };

  const handleRemindDaysChange = (newDays: string) => {
    setRemindDays(newDays);
    const adv = parseInt(newDays, 10) || 0;
    const baseDue = nextPaymentDate || (frequency === 'SINGLE' ? expiryDate : '');
    if (baseDue) {
      setIntimationDate(addDaysStr(baseDue, -adv));
    }
  };

  const openCreateModal = () => {
    resetForm();
    setFormScope(scope === 'BUSINESS' ? 'BUSINESS' : 'PERSONAL');
    setModalOpen(true);
  };

  const openEditModal = (p: InsurancePolicy) => {
    setEditingPolicy(p);
    setFormScope(p.scope === 'BUSINESS' ? 'BUSINESS' : 'PERSONAL');
    setPolicyName(p.policyName || '');
    setCompany(p.company || '');
    setPolicyNumber(p.policyNumber || '');
    setPolicyHolder(p.policyHolder || '');
    setNominee(p.nominee || '');
    setInsuranceType(p.insuranceType || 'Health Insurance');
    setSumAssuredRupees(p.sumAssured ? (p.sumAssured / 100).toString() : '');
    setPremiumAmountRupees(p.premiumAmount ? (p.premiumAmount / 100).toString() : '');
    setFrequency(p.frequency || 'YEARLY');
    setStartDate(p.startDate ? new Date(p.startDate).toISOString().split('T')[0] : '');
    setExpiryDate(p.expiryDate ? new Date(p.expiryDate).toISOString().split('T')[0] : '');
    setMaturityDate(p.maturityDate ? new Date(p.maturityDate).toISOString().split('T')[0] : '');
    setNextPaymentDate(p.nextPaymentDate ? new Date(p.nextPaymentDate).toISOString().split('T')[0] : '');
    setIntimationDate(p.nextIntimationDate ? new Date(p.nextIntimationDate).toISOString().split('T')[0] : '');
    setRemindDays(String(p.reminderDays ?? 5));
    setVehicleOrAsset(p.vehicleOrAsset || '');
    setNotes(p.notes || '');
    setModalOpen(true);
  };

  const handleDeletePolicy = async (p: InsurancePolicy) => {
    if (!window.confirm(`Are you sure you want to delete "${p.policyName}" (${p.policyNumber})? This will also remove any linked reminders.`)) {
      return;
    }
    try {
      await api.delete(`/insurance/${p.id}`);
      await fetchPolicies();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to delete insurance policy');
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        scope: formScope,
        policyName,
        company,
        policyNumber,
        policyHolder: policyHolder || undefined,
        nominee: nominee || undefined,
        insuranceType,
        sumAssuredRupees: sumAssuredRupees ? parseFloat(sumAssuredRupees) : 0,
        premiumAmountRupees: parseFloat(premiumAmountRupees),
        frequency,
        startDate: startDate || undefined,
        expiryDate,
        maturityDate: maturityDate || undefined,
        nextPaymentDate: nextPaymentDate || undefined,
        intimationDate: intimationDate || undefined,
        remindDays: parseInt(remindDays, 10) || 5,
        vehicleOrAsset: vehicleOrAsset || undefined,
        notes: notes || undefined,
      };

      if (editingPolicy) {
        await api.put(`/insurance/${editingPolicy.id}`, payload);
      } else {
        await api.post('/insurance', payload);
      }

      setModalOpen(false);
      resetForm();
      await fetchPolicies();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to save insurance policy');
    } finally {
      setSaving(false);
    }
  };

  const handlePayPremium = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalPolicy) return;
    setSaving(true);
    try {
      await api.post(`/insurance/${payModalPolicy.id}/pay`, {
        amountRupees: payModalPolicy.premiumAmount / 100,
        paymentMethod: payMode,
        paymentMethodAccountId: selectedAcc || undefined,
        advanceCycle: true,
      });
      alert(`Premium of ${formatINR(payModalPolicy.premiumAmount)} paid & renewal cycle updated!`);
      setPayModalPolicy(null);
      await fetchPolicies();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to record premium payment');
    } finally {
      setSaving(false);
    }
  };

  const handleCatchUpPre2027 = async () => {
    setSaving(true);
    try {
      const res = await api.post('/insurance/catchup-pre-2027');
      alert(res.data?.message || 'Historical pre-2027 premiums synced cleanly.');
      await fetchPolicies();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to sync pre-2027 historical payments');
    } finally {
      setSaving(false);
    }
  };

  const baseScopedPolicies = policies.filter((p) => {
    const scopeMatch = scope === 'OVERALL' ? true : (p.scope || 'BUSINESS') === scope;
    if (!scopeMatch) return false;
    const q = search.toLowerCase();
    return (
      !q ||
      p.policyName.toLowerCase().includes(q) ||
      p.company.toLowerCase().includes(q) ||
      p.policyNumber.toLowerCase().includes(q) ||
      (p.policyHolder && p.policyHolder.toLowerCase().includes(q))
    );
  });

  const monthDueCounts = Array.from({ length: 12 }, (_, mIdx) =>
    baseScopedPolicies.filter((p) => getPolicyUpcomingDueMonths(p).has(mIdx)).length
  );

  // Filter policies based on active global scope, search, and renewal status/month, sorted by Start Date
  const filteredPolicies = baseScopedPolicies
    .filter((p) => {
      const isCompletedPolicy = p.status === 'COMPLETED' || p.status === 'PAID';
      if (statusFilter === 'COMPLETED') return isCompletedPolicy;
      if (statusFilter === 'BY_MONTH' && selectedMonth !== null) {
        return getPolicyUpcomingDueMonths(p).has(selectedMonth);
      }

      const dueTarget = p.nextPaymentDate || p.expiryDate;
      const daysLeft = Math.ceil((new Date(dueTarget).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      if (statusFilter === 'OVERDUE') return !isCompletedPolicy && daysLeft < 0;
      return true;
    })
    .sort((a, b) => {
      const aTime = a.startDate ? new Date(a.startDate).getTime() : 0;
      const bTime = b.startDate ? new Date(b.startDate).getTime() : 0;
      return startDateOrder === 'desc' ? bTime - aTime : aTime - bTime;
    });

  const hasPre2027ActiveDue = policies.some((p) => {
    if (p.status === 'COMPLETED' || p.status === 'PAID') return false;
    const dueTarget = p.nextPaymentDate || p.expiryDate;
    return dueTarget ? new Date(dueTarget) < new Date('2027-01-01T00:00:00.000Z') : false;
  });

  const totalAnnualPremium = filteredPolicies
    .filter((p) => p.status !== 'COMPLETED' && p.status !== 'PAID')
    .reduce((acc, p) => acc + p.premiumAmount, 0);

  const selectedPolicy = selectedPolicyId
    ? filteredPolicies.find((p) => p.id === selectedPolicyId) || null
    : null;

  const summaryPolicies = selectedPolicy ? [selectedPolicy] : filteredPolicies;
  const liveSummary = summaryPolicies.reduce(
    (acc, p) => {
      const stats = computePolicyPaymentTotals(p);
      acc.totalPayable += stats.totalAmount;
      acc.paidTillNow += stats.paidAmount;
      acc.remainingToPay += stats.remainingAmount;
      acc.totalInstallments += stats.totalInstallments;
      acc.paidInstallments += stats.paidInstallments;
      acc.remainingInstallments += stats.remainingInstallments;
      return acc;
    },
    {
      totalPayable: 0,
      paidTillNow: 0,
      remainingToPay: 0,
      totalInstallments: 0,
      paidInstallments: 0,
      remainingInstallments: 0,
    }
  );
  const paidPercent =
    liveSummary.totalPayable > 0
      ? Math.round((liveSummary.paidTillNow / liveSummary.totalPayable) * 100)
      : 0;

  return (
    <div className="max-w-7xl mx-auto flex flex-col gap-2 sm:gap-3 h-full">
      {/* Top Banner (Responsive Compact) */}
      <div className="shrink-0 flex items-center justify-between gap-2 bg-white px-3 py-2 sm:px-4 sm:py-3 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-xl font-black text-slate-800 tracking-tight truncate">
              Insurance Portfolio
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
              {filteredPolicies.length} <span className="hidden sm:inline">Policies</span>
            </span>
          </div>
          <p className="hidden sm:block text-[11px] text-slate-500 font-medium mt-0.5 truncate">
            Track policies, premiums, maturity dates & recurring renewal schedules
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right hidden sm:block">
            <span className="text-[10px] uppercase font-bold text-slate-400">Active Cycle Premium</span>
            <p className="text-sm font-black text-indigo-600">{formatINR(totalAnnualPremium)}</p>
          </div>
          <button
            onClick={openCreateModal}
            className="flex items-center space-x-1 px-3 py-1.5 sm:px-3.5 sm:py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all"
          >
            <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="sm:hidden">Add</span>
            <span className="hidden sm:inline">Add Policy</span>
          </button>
        </div>
      </div>

      {/* Live Summary Row: 3 equal boxes on all screens; +2 Date boxes below on mobile/tablet & inline 5-col on desktop */}
      <div className="shrink-0 space-y-1">
        <div className="flex items-center justify-between gap-2 px-1">
          <p className="text-[11px] sm:text-xs font-bold text-slate-600 truncate">
            {selectedPolicy ? (
              <span>
                <span className="text-slate-400 font-semibold">Selected:</span>{' '}
                <span className="text-brand-700 font-black">{selectedPolicy.policyName}</span>{' '}
                <span className="hidden sm:inline text-slate-400 font-mono">(#{selectedPolicy.policyNumber})</span>
              </span>
            ) : (
              <span>
                Totals (<span className="text-indigo-700 font-black">{filteredPolicies.length} Policies</span>)
                <span className="text-slate-400 font-normal hidden sm:inline"> — Tap any policy card to view its totals & dates</span>
              </span>
            )}
          </p>
          {selectedPolicy && (
            <button
              type="button"
              onClick={() => setSelectedPolicyId(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg text-[10px] sm:text-[11px] font-bold bg-slate-800 hover:bg-slate-900 text-white transition-colors shrink-0"
            >
              <X className="w-3 h-3" />
              <span>All ({filteredPolicies.length})</span>
            </button>
          )}
        </div>

        <div className={selectedPolicy ? 'grid grid-cols-1 lg:grid-cols-5 gap-1.5 sm:gap-2.5' : ''}>
          <div
            className={`grid grid-cols-3 gap-1.5 sm:gap-2.5 ${
              selectedPolicy ? 'lg:col-span-3' : ''
            }`}
          >
            <div className="bg-white px-2 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border border-indigo-200/80 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-indigo-500" />
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 block truncate">
                <span className="sm:hidden">{selectedPolicy ? 'Policy Total' : 'Total'}</span>
                <span className="hidden sm:inline">{selectedPolicy ? 'Policy Total To Pay' : 'Total To Pay (All)'}</span>
              </span>
              <p className="text-[13px] sm:text-lg xl:text-xl font-black text-indigo-700 mt-0.5 tabular-nums truncate">
                {formatINR(liveSummary.totalPayable)}
              </p>
              <p className="text-[9px] sm:text-[11px] text-slate-500 font-medium truncate">
                {liveSummary.totalInstallments} <span className="sm:hidden">dues</span>
                <span className="hidden sm:inline">total installments</span>
              </p>
            </div>

            <div className="bg-white px-2 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border border-emerald-200/80 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  <span className="sm:hidden">Paid</span>
                  <span className="hidden sm:inline">Paid Till Now</span>
                </span>
                <span className="px-1 sm:px-1.5 py-0.5 rounded-full text-[8px] sm:text-[9px] font-extrabold bg-emerald-100 text-emerald-800 shrink-0">
                  {paidPercent}%
                </span>
              </div>
              <p className="text-[13px] sm:text-lg xl:text-xl font-black text-emerald-600 mt-0.5 tabular-nums truncate">
                {formatINR(liveSummary.paidTillNow)}
              </p>
              <div className="mt-1 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, paidPercent))}%` }}
                />
              </div>
              <p className="text-[9px] sm:text-[11px] text-slate-500 font-medium mt-0.5 truncate">
                {liveSummary.paidInstallments}/{liveSummary.totalInstallments} paid
              </p>
            </div>

            <div className="bg-white px-2 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border border-rose-200/80 shadow-sm relative overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-1 bg-rose-500" />
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 block truncate">
                <span className="sm:hidden">Balance</span>
                <span className="hidden sm:inline">{selectedPolicy ? 'Remaining Balance' : 'Balance Left To Pay'}</span>
              </span>
              <p
                className={`text-[13px] sm:text-lg xl:text-xl font-black mt-0.5 tabular-nums truncate ${
                  liveSummary.remainingToPay === 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {formatINR(liveSummary.remainingToPay)}
              </p>
              <p className="text-[9px] sm:text-[11px] text-slate-500 font-medium truncate">
                {liveSummary.remainingInstallments === 0 ? (
                  'All paid'
                ) : (
                  <>
                    {liveSummary.remainingInstallments} <span className="sm:hidden">left</span>
                    <span className="hidden sm:inline">installments left</span>
                  </>
                )}
              </p>
            </div>
          </div>

          {selectedPolicy && (
            <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5 lg:col-span-2">
              <div className="bg-white px-2.5 py-1.5 sm:px-3.5 sm:py-2.5 rounded-xl border border-sky-200/90 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-1 bg-sky-500" />
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 block truncate">
                  Start Date
                </span>
                <p className="text-xs sm:text-lg xl:text-xl font-black text-sky-700 mt-0.5 flex items-center gap-1 truncate">
                  <Calendar className="w-3 h-3 sm:w-4 sm:h-4 text-sky-500 shrink-0" />
                  <span>
                    {selectedPolicy.startDate
                      ? new Date(selectedPolicy.startDate).toLocaleDateString('en-IN')
                      : '-'}
                  </span>
                </p>
                <p className="hidden sm:block text-[11px] text-sky-700 font-medium truncate">
                  {formatFrequencyLabel(selectedPolicy.frequency)}
                </p>
              </div>

              <div className="bg-white px-2.5 py-1.5 sm:px-3.5 sm:py-2.5 rounded-xl border border-purple-200/90 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-1 bg-purple-500" />
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 block truncate">
                  End / Expiry Date
                </span>
                <p className="text-xs sm:text-lg xl:text-xl font-black text-purple-700 mt-0.5 flex items-center gap-1 truncate">
                  <Calendar className="w-3 h-3 sm:w-4 sm:h-4 text-purple-500 shrink-0" />
                  <span>
                    {selectedPolicy.expiryDate
                      ? new Date(selectedPolicy.expiryDate).toLocaleDateString('en-IN')
                      : '-'}
                  </span>
                </p>
                <p className="hidden sm:block text-[11px] text-purple-700 font-medium truncate">
                  {selectedPolicy.maturityDate
                    ? `Matures: ${new Date(selectedPolicy.maturityDate).toLocaleDateString('en-IN')}`
                    : selectedPolicy.status}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Search, Sort & Renewal Filter (Responsive Compact) */}
      <div className="shrink-0 relative z-20 flex flex-col lg:flex-row gap-1.5 sm:gap-2.5 bg-white p-2 sm:p-2.5 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="flex items-center gap-1.5 flex-1">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 absolute left-3 top-2 text-slate-400" />
            <input
              type="text"
              placeholder="Search policy, company, number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 sm:pl-9 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          {hasPre2027ActiveDue && (
            <button
              type="button"
              onClick={handleCatchUpPre2027}
              disabled={saving}
              className="px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors shrink-0"
            >
              <span className="sm:hidden">Sync &lt;27</span>
              <span className="hidden sm:inline">Mark Pre-2027 Paid</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setStartDateOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors shrink-0"
            title="Toggle Start Date sort order"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-brand-600" />
            <span className="sm:hidden">{startDateOrder === 'desc' ? 'New ↓' : 'Old ↑'}</span>
            <span className="hidden sm:inline">
              Start Date: {startDateOrder === 'desc' ? 'Newest ↓' : 'Oldest ↑'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-slate-100 p-1 rounded-xl w-full lg:w-auto">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('ALL');
              setSelectedMonth(null);
              setMonthDropdownOpen(false);
            }}
            className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all text-center ${
              statusFilter === 'ALL' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            All
          </button>

          <div className="relative" ref={monthDropdownRef}>
            <button
              type="button"
              onClick={() => setMonthDropdownOpen((prev) => !prev)}
              className={`w-full flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all ${
                statusFilter === 'BY_MONTH' && selectedMonth !== null
                  ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-indigo-200'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Calendar className="w-3 h-3 shrink-0 hidden sm:inline" />
              <span className="truncate">
                {statusFilter === 'BY_MONTH' && selectedMonth !== null ? (
                  <>
                    <span className="sm:hidden">{MONTH_OPTIONS[selectedMonth].short}</span>
                    <span className="hidden sm:inline">
                      {MONTH_OPTIONS[selectedMonth].full} ({monthDueCounts[selectedMonth]})
                    </span>
                  </>
                ) : (
                  'Month'
                )}
              </span>
              <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${monthDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {monthDropdownOpen && (
              <div className="absolute left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto sm:right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 z-30">
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Filter Dues By Month
                  </span>
                  {selectedMonth !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonth(null);
                        setStatusFilter('ALL');
                        setMonthDropdownOpen(false);
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-700"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MONTH_OPTIONS.map((m) => {
                    const count = monthDueCounts[m.index];
                    const isActive = statusFilter === 'BY_MONTH' && selectedMonth === m.index;
                    return (
                      <button
                        key={m.index}
                        type="button"
                        onClick={() => {
                          setSelectedMonth(m.index);
                          setStatusFilter('BY_MONTH');
                          setMonthDropdownOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-lg text-xs font-bold flex items-center justify-between transition-all ${
                          isActive
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : count > 0
                            ? 'bg-slate-50 hover:bg-indigo-50 text-slate-800 border border-slate-200/80'
                            : 'bg-slate-50/50 text-slate-400 hover:bg-slate-100'
                        }`}
                      >
                        <span>{m.short}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : count > 0
                              ? 'bg-indigo-100 text-indigo-700'
                              : 'bg-slate-200/60 text-slate-400'
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {(['OVERDUE', 'COMPLETED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setStatusFilter(tab);
                setSelectedMonth(null);
                setMonthDropdownOpen(false);
              }}
              className={`px-1.5 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all text-center truncate ${
                statusFilter === tab ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {tab === 'OVERDUE' ? (
                'Overdue'
              ) : (
                <>
                  <span className="sm:hidden">Paid</span>
                  <span className="hidden sm:inline">Paid / Completed</span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Auto-Adjusted Dedicated Scrollable Grid of Policies (fills remaining screen height on every device) */}
      <div className="flex-1 min-h-0 md:min-h-[260px] overflow-y-auto pr-1 pb-4 lg:pb-20 rounded-2xl border border-slate-200/60 bg-slate-100/50 p-2 sm:p-3">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-full py-16 text-center text-slate-400 flex flex-col items-center justify-center space-y-2">
            <RefreshCw className="w-8 h-8 animate-spin text-brand-600" />
            <span>Loading policies...</span>
          </div>
        ) : filteredPolicies.length === 0 ? (
          <div className="col-span-full py-16 text-center text-slate-400 font-medium bg-white rounded-2xl border border-slate-200/80 p-8">
            <Shield className="w-12 h-12 mx-auto text-slate-300 mb-3" />
            <p className="text-base font-bold text-slate-700">No insurance policies found in this scope</p>
            <p className="text-xs text-slate-400 mt-1">Click "+ Add Policy" to manage your policies across personal, family, and shop.</p>
          </div>
        ) : (
          filteredPolicies.map((p) => {
            const isSelected = selectedPolicy?.id === p.id;
            const isCompletedPolicy = p.status === 'COMPLETED' || p.status === 'PAID';
            const dueTarget = p.nextPaymentDate || p.expiryDate;
            const daysLeft = Math.ceil((new Date(dueTarget).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
            const isOverdue = !isCompletedPolicy && daysLeft < 0;
            const isDueSoon = !isCompletedPolicy && daysLeft >= 0 && daysLeft <= 30;
            return (
              <div
                key={p.id}
                onClick={() => setSelectedPolicyId((prev) => (prev === p.id ? null : p.id))}
                className={`bg-white rounded-2xl border shadow-sm p-5 flex flex-col justify-between hover:shadow-md transition-all relative overflow-hidden cursor-pointer ${
                  isSelected
                    ? 'border-brand-600 ring-2 ring-brand-500/40 bg-brand-50/10'
                    : 'border-slate-200/80'
                }`}
              >
                <div
                  className={`absolute top-0 left-0 right-0 h-1.5 ${
                    isSelected
                      ? 'bg-brand-600'
                      : isCompletedPolicy
                      ? 'bg-emerald-600'
                      : p.scope === 'BUSINESS'
                      ? 'bg-brand-600'
                      : 'bg-emerald-500'
                  }`}
                />

                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {p.insuranceType}
                        </span>
                        {isSelected && (
                          <span className="px-1.5 py-0.5 rounded bg-brand-600 text-white text-[9px] font-bold uppercase">
                            Selected
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-slate-800 text-base mt-0.5">{p.policyName}</h3>
                      <p className="text-xs font-semibold text-slate-600">{p.company}</p>
                    </div>
                    <div className="flex items-center space-x-1.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          p.scope === 'BUSINESS'
                            ? 'bg-brand-50 text-brand-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {p.scope === 'PERSONAL' || p.scope === 'FAMILY' ? 'Personal' : p.scope}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(p);
                        }}
                        title="Edit Policy"
                        className="p-1 text-slate-400 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeletePolicy(p);
                        }}
                        title="Delete Policy"
                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 p-2.5 bg-slate-50 rounded-xl space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Policy No:</span>
                      <span className="font-mono font-bold text-slate-800 truncate">{p.policyNumber}</span>
                    </div>
                    {p.policyHolder && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500 shrink-0">Insured:</span>
                        <span className="font-semibold text-slate-700 truncate text-right">{p.policyHolder}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Premium (₹):</span>
                      <span className="font-black text-rose-600 whitespace-nowrap">{formatINR(p.premiumAmount)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Payment Cycle:</span>
                      <span className="font-semibold text-indigo-700 truncate text-right">{formatFrequencyLabel(p.frequency)}</span>
                    </div>
                    {p.startDate && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Start Date:</span>
                        <span className="font-medium text-slate-700">
                          {new Date(p.startDate).toLocaleDateString('en-IN')}
                        </span>
                      </div>
                    )}
                    {p.expiryDate && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">End / Expiry Date:</span>
                        <span className="font-medium text-slate-700">
                          {new Date(p.expiryDate).toLocaleDateString('en-IN')}
                        </span>
                      </div>
                    )}
                    {p.maturityDate && (
                      <div className="flex justify-between bg-emerald-50/60 px-2 py-1 rounded">
                        <span className="text-emerald-800 font-semibold">Maturity Date:</span>
                        <span className="font-bold text-emerald-900">
                          {new Date(p.maturityDate).toLocaleDateString('en-IN')}
                        </span>
                      </div>
                    )}
                  </div>

                  {isCompletedPolicy ? (
                    <div className="mt-3 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
                      <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4 text-emerald-600" />
                        All Premiums Paid
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                        {p.maturityDate
                          ? `Matures ${new Date(p.maturityDate).toLocaleDateString('en-IN')}`
                          : 'Completed'}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400">
                          Premium ({p.frequency.replace('_', ' ')})
                        </span>
                        <p className="text-base font-black text-rose-600">{formatINR(p.premiumAmount)}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold text-slate-400">Next Payment Due</span>
                        <p
                          className={`text-xs font-bold flex items-center justify-end ${
                            isOverdue ? 'text-rose-600' : isDueSoon ? 'text-amber-600' : 'text-slate-700'
                          }`}
                        >
                          <Calendar className="w-3.5 h-3.5 mr-1" />
                          {new Date(dueTarget).toLocaleDateString('en-IN')}
                        </p>
                        <div className="flex items-center justify-end gap-1 mt-0.5 flex-wrap">
                          {p.nextIntimationDate && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/70">
                              Remind: {new Date(p.nextIntimationDate).toLocaleDateString('en-IN')}
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isOverdue
                                ? 'bg-rose-100 text-rose-700'
                                : isDueSoon
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isOverdue ? `${Math.abs(daysLeft)}d overdue` : `${daysLeft}d left`}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  {isCompletedPolicy ? (
                    <div className="flex-1 py-2 px-3 bg-emerald-50 text-emerald-800 font-semibold rounded-xl text-xs flex items-center justify-center space-x-1.5 border border-emerald-200">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                      <span>All Premiums Paid</span>
                    </div>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPayModalPolicy(p);
                      }}
                      className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs transition-colors flex items-center justify-center space-x-1.5 shadow-sm"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Pay Premium</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLogModalPolicy(p);
                    }}
                    className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center justify-center space-x-1 shrink-0"
                    title="View Payment Log"
                  >
                    <History className="w-3.5 h-3.5 text-indigo-600" />
                    <span>View Log</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
      </div>

      {/* CREATE / EDIT POLICY MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-base text-slate-800">
                {editingPolicy ? 'Edit Insurance Policy' : 'Add Insurance Policy'}
              </h3>
              <button onClick={() => { setModalOpen(false); resetForm(); }}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSavePolicy} className="p-6 space-y-3.5 overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Financial Scope *
                  </label>
                  <select
                    value={formScope}
                    onChange={(e) => setFormScope(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 font-semibold"
                  >
                    <option value="PERSONAL">Personal</option>
                    <option value="BUSINESS">Business (SVE)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Policy Type *
                  </label>
                  <select
                    value={insuranceType}
                    onChange={(e) => setInsuranceType(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  >
                    <option value="Health Insurance">Health Insurance (Mediclaim)</option>
                    <option value="Life Insurance">Life Insurance / LIC</option>
                    <option value="Vehicle Insurance">Vehicle Insurance (Bike/Car/Truck)</option>
                    <option value="Shop Insurance">Shop / Commercial Insurance</option>
                    <option value="Property Insurance">Property / Home Insurance</option>
                    <option value="Other">Other Insurance</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Policy Name / Plan *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Star Health Family Optima or LIC Jeevan Labh"
                  value={policyName}
                  onChange={(e) => setPolicyName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Company Provider *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. LIC, Star Health, HDFC Ergo"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Policy Number *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 129482910"
                    value={policyNumber}
                    onChange={(e) => setPolicyNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Insured Person (Holder)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Self, Spouse, Child"
                    value={policyHolder}
                    onChange={(e) => setPolicyHolder(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Nominee Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Nominee Full Name"
                    value={nominee}
                    onChange={(e) => setNominee(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Premium Amount (₹) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    required
                    placeholder="e.g. 18500"
                    value={premiumAmountRupees}
                    onChange={(e) => setPremiumAmountRupees(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    className="no-spinner w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Payment Cycle / Frequency *
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => handleFrequencyChange(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-brand-500"
                  >
                    <option value="MONTHLY">Every 1 Month (Monthly)</option>
                    <option value="TWO_MONTHS">Every 2 Months (Bi-Monthly)</option>
                    <option value="QUARTERLY">Every 3 Months (Quarterly)</option>
                    <option value="HALF_YEARLY">Every 6 Months (Half Yearly)</option>
                    <option value="YEARLY">Every 1 Year (Yearly)</option>
                    <option value="SINGLE">Single One-Time Payment</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Sum Assured / Cover (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  placeholder="e.g. 1000000"
                  value={sumAssuredRupees}
                  onChange={(e) => setSumAssuredRupees(e.target.value)}
                  onWheel={(e) => e.currentTarget.blur()}
                  className="no-spinner w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Insurance Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    End / Policy Expiry Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Maturity Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={maturityDate}
                    onChange={(e) => setMaturityDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </div>

              <div className="p-3.5 bg-amber-50/70 rounded-xl border border-amber-200/80 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-amber-900 mb-1">
                      First Payment Due Date
                    </label>
                    <input
                      type="date"
                      value={nextPaymentDate}
                      onChange={(e) => handleNextPaymentDateChange(e.target.value)}
                      className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-amber-500"
                    />
                    <span className="text-[10px] text-amber-700 mt-0.5 block">e.g. 15-01-2027 (Auto-calculates reminder)</span>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-amber-900 mb-1">
                      Reminder Notice Advance
                    </label>
                    <select
                      value={remindDays}
                      onChange={(e) => handleRemindDaysChange(e.target.value)}
                      className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-amber-500 font-semibold"
                    >
                      <option value="0">On Due Date (0 Days)</option>
                      <option value="3">3 Days Before Due Date</option>
                      <option value="5">5 Days Before Due Date</option>
                      <option value="7">7 Days Before Due Date (1 Week)</option>
                      <option value="15">15 Days Before Due Date</option>
                      <option value="30">30 Days Before Due Date (1 Month)</option>
                    </select>
                    <span className="text-[10px] text-amber-700 mt-0.5 block">Pre-due alert interval</span>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-amber-900 mb-1">
                      First Intimation / Reminder Date
                    </label>
                    <input
                      type="date"
                      value={intimationDate}
                      onChange={(e) => handleIntimationDateChange(e.target.value)}
                      className="w-full px-3 py-2 border border-amber-300 rounded-xl text-xs font-bold text-amber-950 bg-white focus:ring-2 focus:ring-amber-500"
                    />
                    <span className="text-[10px] text-amber-700 mt-0.5 block">Auto-filled or pick exact date (e.g. 10th)</span>
                  </div>
                </div>

                {nextPaymentDate && nextPaymentDate < '2027-01-01' && (
                  <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-[11px] text-indigo-900">
                    <strong>Pre-2027 Auto-Paid Catchup:</strong> All scheduled payments up to{' '}
                    <strong>31/12/2026</strong> according to{' '}
                    <strong>{formatFrequencyLabel(frequency)}</strong> will automatically be marked paid on save, so
                    manual payment tracking starts cleanly from <strong>01/01/2027</strong>.
                  </div>
                )}

                {intimationDate && frequency !== 'SINGLE' && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-start gap-2">
                    <span>🔄</span>
                    <div>
                      <span className="font-bold">Auto-Recurring Schedule Active:</span> Reminds on{' '}
                      <strong>{new Date(`${intimationDate}T00:00:00`).toLocaleDateString('en-IN')}</strong>, then
                      automatically advances to{' '}
                      <strong>
                        {new Date(`${addCycleMonthsStr(intimationDate, frequency)}T00:00:00`).toLocaleDateString('en-IN')}
                      </strong>{' '}
                      ({frequency.replace('_', ' ').toLowerCase()})
                      {expiryDate ? (
                        <>
                          {' '}
                          until policy ends on{' '}
                          <strong>{new Date(`${expiryDate}T00:00:00`).toLocaleDateString('en-IN')}</strong>
                        </>
                      ) : null}
                      .
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Vehicle / Asset Ref (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. AP 04 AB 1234 or Shop Stock Cover"
                  value={vehicleOrAsset}
                  onChange={(e) => setVehicleOrAsset(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold rounded-xl text-xs disabled:opacity-50 shadow-md transition-all mt-2"
              >
                {saving ? 'Saving...' : editingPolicy ? 'Update Policy' : 'Save Policy'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* PAY PREMIUM MODAL */}
      {payModalPolicy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-emerald-50">
              <div>
                <h3 className="font-bold text-base text-emerald-950">Record Premium Payment</h3>
                <p className="text-xs text-emerald-700 mt-0.5">{payModalPolicy.policyName}</p>
              </div>
              <button onClick={() => setPayModalPolicy(null)}>
                <X className="w-5 h-5 text-emerald-800" />
              </button>
            </div>
            <form onSubmit={handlePayPremium} className="p-6 space-y-4">
              <div className="p-3 bg-slate-50 rounded-xl text-xs flex justify-between font-semibold">
                <span className="text-slate-500">Premium Amount Due:</span>
                <span className="text-rose-600 font-bold">{formatINR(payModalPolicy.premiumAmount)}</span>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Pay From Account
                </label>
                <select
                  value={selectedAcc}
                  onChange={(e) => setSelectedAcc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 font-medium"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.type}) - Balance: {formatINR(acc.balance || acc.currentBalance || 0)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Payment Mode
                </label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="BANK">Bank Transfer / NetBanking</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs disabled:opacity-50 shadow-md"
              >
                {saving ? 'Processing...' : 'Confirm Premium Payment'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* POLICY PAYMENT LOG MODAL */}
      {logModalPolicy && (() => {
        const stats = computePolicyPaymentTotals(logModalPolicy);
        const logs = logModalPolicy.paymentLogs || [];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/70 backdrop-blur-sm">
            <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[85vh] flex flex-col">
              <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="font-bold text-base text-slate-800">Policy Payment Log</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {logModalPolicy.policyName} (#{logModalPolicy.policyNumber})
                  </p>
                </div>
                <button onClick={() => setLogModalPolicy(null)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 bg-indigo-50 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-indigo-700">Total</span>
                    <p className="text-sm font-black text-indigo-900 mt-0.5">{formatINR(stats.totalAmount)}</p>
                  </div>
                  <div className="p-2.5 bg-emerald-50 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-emerald-700">Paid ({stats.paidInstallments})</span>
                    <p className="text-sm font-black text-emerald-900 mt-0.5">{formatINR(stats.paidAmount)}</p>
                  </div>
                  <div className="p-2.5 bg-rose-50 rounded-xl">
                    <span className="text-[10px] font-bold uppercase text-rose-700">Balance ({stats.remainingInstallments})</span>
                    <p className="text-sm font-black text-rose-900 mt-0.5">{formatINR(stats.remainingAmount)}</p>
                  </div>
                </div>

                {stats.paidInstallments > logs.length && (
                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                    Historical cycles up to <strong>31/12/2026</strong> ({stats.paidInstallments - logs.length} installments) were marked paid automatically. Manual payments from <strong>01/01/2027</strong> appear below.
                  </div>
                )}

                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Recorded Transactions ({logs.length})
                  </h4>
                  {logs.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center bg-slate-50 rounded-xl">
                      No manual premium payments recorded yet.
                    </p>
                  ) : (
                    logs.map((tx) => (
                      <div key={tx.id} className="p-3 bg-slate-50 rounded-xl flex items-center justify-between text-xs border border-slate-200/70">
                        <div>
                          <p className="font-bold text-slate-800">{new Date(tx.date).toLocaleDateString('en-IN')}</p>
                          <p className="text-[11px] text-slate-500">{tx.paymentMethod}{tx.description ? ` • ${tx.description}` : ''}</p>
                        </div>
                        <span className="font-black text-emerald-700">{formatINR(tx.amount)}</span>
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

export default Insurance;
