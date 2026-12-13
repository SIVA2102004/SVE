import { Response } from 'express';
import { prisma } from '../utils/prisma.js';
import { AuthRequest } from '../middleware/auth.js';
import { rupeesToPaise } from '../utils/currency.js';
import { broadcastEvent } from '../websocket/socket.js';

export type SplitPeriod = 'DAY' | 'MONTH' | 'HALF_YEARLY' | 'YEARLY';

const VALID_PERIODS = new Set<SplitPeriod>(['DAY', 'MONTH', 'HALF_YEARLY', 'YEARLY']);

const INSURANCE_ANNUAL_MULTIPLIER: Record<string, number> = {
  MONTHLY: 12,
  TWO_MONTHS: 6,
  QUARTERLY: 4,
  HALF_YEARLY: 2,
  YEARLY: 1,
  SINGLE: 1,
};

function scaleAnnualAmountToPeriod(annualPaise: number, period: SplitPeriod): number {
  if (period === 'DAY') return Math.round(annualPaise / 365);
  if (period === 'MONTH') return Math.round(annualPaise / 12);
  if (period === 'HALF_YEARLY') return Math.round(annualPaise / 2);
  return annualPaise;
}

function scaleMonthlyAmountToPeriod(monthlyPaise: number, period: SplitPeriod): number {
  if (period === 'DAY') return Math.round(monthlyPaise / 30);
  if (period === 'MONTH') return monthlyPaise;
  if (period === 'HALF_YEARLY') return monthlyPaise * 6;
  return monthlyPaise * 12;
}

export const getSplittingSummary = async (req: AuthRequest, res: Response) => {
  try {
    const rawPeriod = String(req.query.period || 'DAY').toUpperCase() as SplitPeriod;
    const period: SplitPeriod = VALID_PERIODS.has(rawPeriod) ? rawPeriod : 'DAY';
    const scopeParam = String(req.query.scope || 'OVERALL').toUpperCase();

    const scopeWhere =
      scopeParam === 'PERSONAL' || scopeParam === 'BUSINESS' ? { scope: scopeParam } : {};

    const [loans, policies, dealers, splitLogs, fixedBillLogs, activeStaff] = await Promise.all([
      prisma.loan.findMany({
        where: { status: 'ACTIVE', ...scopeWhere },
        include: {
          installments: {
            where: { status: { not: 'PAID' } },
            orderBy: { dueDate: 'asc' },
            take: 1,
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.insurancePolicy.findMany({
        where: { status: 'ACTIVE', ...scopeWhere },
        orderBy: { nextPaymentDate: 'asc' },
      }),
      scopeParam === 'PERSONAL'
        ? Promise.resolve([])
        : prisma.dealer.findMany({
            where: { pendingBalance: { gt: 0 } },
            orderBy: { pendingBalance: 'desc' },
          }),
      prisma.auditLog.findMany({
        where: { entityType: 'SPLITTING', action: 'COLLECTION_SPLIT_RECORDED' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.auditLog.findMany({
        where: { entityType: 'SPLITTING_FIXED_BILL', action: 'FIXED_BILL_CONFIG' },
        orderBy: { createdAt: 'desc' },
      }),
      scopeParam === 'PERSONAL'
        ? Promise.resolve([])
        : prisma.staff.findMany({
            where: { status: 'ACTIVE' },
            orderBy: { name: 'asc' },
          }),
    ]);

    const nowMs = Date.now();

    const emiItems = loans.map((l) => {
      const nextInst = l.installments[0];
      const nextDueDate = nextInst?.dueDate || null;
      const periodTarget = scaleMonthlyAmountToPeriod(l.emiAmount, period);
      return {
        id: l.id,
        name: l.loanName,
        scope: l.scope,
        baseAmount: l.emiAmount,
        periodTarget,
        nextDueDate,
      };
    });

    const insuranceItems = policies.map((p) => {
      const multiplier = INSURANCE_ANNUAL_MULTIPLIER[p.frequency] || 1;
      const annualAmount = p.premiumAmount * multiplier;
      const periodTarget = scaleAnnualAmountToPeriod(annualAmount, period);
      return {
        id: p.id,
        name: `${p.policyName} (${p.company})`,
        scope: p.scope,
        frequency: p.frequency,
        baseAmount: p.premiumAmount,
        periodTarget,
        nextDueDate: p.nextPaymentDate || p.expiryDate,
      };
    });

    const dealerItems = dealers.map((d) => {
      const daysUntilVisit = d.collectionDate
        ? Math.max(1, Math.min(30, Math.ceil((new Date(d.collectionDate).getTime() - nowMs) / 86400000)))
        : 7;
      let periodTarget = d.pendingBalance;
      if (period === 'DAY') periodTarget = Math.round(d.pendingBalance / daysUntilVisit);
      else if (period === 'MONTH') periodTarget = d.pendingBalance;
      else if (period === 'HALF_YEARLY') periodTarget = d.pendingBalance * 6;
      else if (period === 'YEARLY') periodTarget = d.pendingBalance * 12;

      return {
        id: d.id,
        name: d.name,
        collectionDay: d.collectionDay,
        baseAmount: d.pendingBalance,
        periodTarget,
        nextDueDate: d.collectionDate,
      };
    });

    const fixedBillItems = fixedBillLogs
      .map((b) => {
        let parsed: any = {};
        try {
          parsed = b.details ? JSON.parse(b.details) : {};
        } catch {
          parsed = {};
        }
        const monthlyAmount = b.amount || 0;
        const itemScope = String(parsed.scope || 'BUSINESS').toUpperCase();
        return {
          id: b.id,
          name: parsed.name || 'Shop Rent',
          scope: itemScope,
          baseAmount: monthlyAmount,
          periodTarget: scaleMonthlyAmountToPeriod(monthlyAmount, period),
        };
      })
      .filter((b) => scopeParam === 'OVERALL' || b.scope === scopeParam);

    const staffItems = activeStaff.map((s) => ({
      id: s.id,
      name: s.name,
      baseAmount: s.monthlySalary,
      periodTarget: scaleMonthlyAmountToPeriod(s.monthlySalary, period),
    }));

    const emiTarget = emiItems.reduce((sum, i) => sum + i.periodTarget, 0);
    const insuranceTarget = insuranceItems.reduce((sum, i) => sum + i.periodTarget, 0);
    const dealerTarget = dealerItems.reduce((sum, i) => sum + i.periodTarget, 0);
    const rentTarget = fixedBillItems.reduce((sum, i) => sum + i.periodTarget, 0);
    const staffTarget = staffItems.reduce((sum, i) => sum + i.periodTarget, 0);
    const totalObligationTarget = emiTarget + insuranceTarget + dealerTarget + rentTarget + staffTarget;

    let totalCollected = 0;
    let totalEmiReserved = 0;
    let totalInsuranceReserved = 0;
    let totalDealerReserved = 0;
    let totalRentReserved = 0;
    let totalStaffReserved = 0;
    let totalSavingsReserved = 0;

    const history = splitLogs.map((log) => {
      let parsed: any = {};
      try {
        parsed = log.details ? JSON.parse(log.details) : {};
      } catch {
        parsed = {};
      }
      const col = log.amount || 0;
      const emi = Number(parsed.emiPaise) || 0;
      const ins = Number(parsed.insurancePaise) || 0;
      const dlr = Number(parsed.dealerPaise) || 0;
      const rnt = Number(parsed.rentPaise) || 0;
      const stf = Number(parsed.staffPaise) || 0;
      const sav = Number(parsed.savingsPaise) || 0;

      totalCollected += col;
      totalEmiReserved += emi;
      totalInsuranceReserved += ins;
      totalDealerReserved += dlr;
      totalRentReserved += rnt;
      totalStaffReserved += stf;
      totalSavingsReserved += sav;

      return {
        id: log.id,
        createdAt: log.createdAt,
        period: parsed.period || 'DAY',
        collectionAmount: col,
        cashAmount: Number(parsed.cashPaise) || 0,
        accountAmount: Number(parsed.accountPaise) || 0,
        emiAmount: emi,
        insuranceAmount: ins,
        dealerAmount: dlr,
        rentAmount: rnt,
        staffAmount: stf,
        savingsAmount: sav,
        notes: parsed.notes || '',
        accountName: parsed.accountName || null,
      };
    });

    res.json({
      success: true,
      period,
      targets: {
        emiTarget,
        insuranceTarget,
        dealerTarget,
        rentTarget,
        staffTarget,
        totalObligationTarget,
      },
      reserves: {
        totalCollected,
        totalEmiReserved,
        totalInsuranceReserved,
        totalDealerReserved,
        totalRentReserved,
        totalStaffReserved,
        totalSavingsReserved,
      },
      breakdown: {
        emis: emiItems,
        insurance: insuranceItems,
        dealers: dealerItems,
        fixedBills: fixedBillItems,
        staff: staffItems,
      },
      history,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const recordSplittingEntry = async (req: AuthRequest, res: Response) => {
  try {
    const {
      collectionRupees,
      cashRupees = 0,
      accountRupees = 0,
      period = 'DAY',
      emiRupees = 0,
      insuranceRupees = 0,
      dealerRupees = 0,
      rentRupees = 0,
      staffRupees = 0,
      savingsRupees = 0,
      cashAccountId,
      paymentAccountId,
      depositToAccount = false,
      notes,
    } = req.body;

    const cashPaise = Math.max(0, rupeesToPaise(cashRupees));
    const accountPaise = Math.max(0, rupeesToPaise(accountRupees));
    const fallbackTotal = Math.max(0, rupeesToPaise(collectionRupees || 0));
    const collectionPaise = cashPaise + accountPaise > 0 ? cashPaise + accountPaise : fallbackTotal;

    if (!Number.isFinite(collectionPaise) || collectionPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Collection amount must be greater than zero.' });
    }

    const emiPaise = Math.max(0, rupeesToPaise(emiRupees));
    const insurancePaise = Math.max(0, rupeesToPaise(insuranceRupees));
    const dealerPaise = Math.max(0, rupeesToPaise(dealerRupees));
    const rentPaise = Math.max(0, rupeesToPaise(rentRupees));
    const staffPaise = Math.max(0, rupeesToPaise(staffRupees));
    const savingsPaise = Math.max(0, rupeesToPaise(savingsRupees));

    const result = await prisma.$transaction(async (tx) => {
      let accountName: string | null = null;
      let cashAccountName: string | null = null;

      if (cashAccountId) {
        const cAcc = await tx.paymentMethodAccount.findUnique({ where: { id: cashAccountId } });
        if (cAcc) {
          cashAccountName = cAcc.name;
          if (depositToAccount && cashPaise > 0) {
            await tx.paymentMethodAccount.update({
              where: { id: cashAccountId },
              data: { currentBalance: { increment: cashPaise } },
            });
          }
        }
      }

      if (paymentAccountId) {
        const acc = await tx.paymentMethodAccount.findUnique({ where: { id: paymentAccountId } });
        if (acc) {
          accountName = acc.name;
          const creditAmount = cashAccountId ? accountPaise : collectionPaise;
          if (depositToAccount && creditAmount > 0) {
            await tx.paymentMethodAccount.update({
              where: { id: paymentAccountId },
              data: { currentBalance: { increment: creditAmount } },
            });
          }
        }
      }

      const log = await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          userEmail: req.user!.email,
          action: 'COLLECTION_SPLIT_RECORDED',
          entityType: 'SPLITTING',
          entityId: paymentAccountId || cashAccountId || 'VIRTUAL_RESERVE',
          amount: collectionPaise,
          details: JSON.stringify({
            period: VALID_PERIODS.has(period) ? period : 'DAY',
            cashPaise,
            accountPaise,
            emiPaise,
            insurancePaise,
            dealerPaise,
            rentPaise,
            staffPaise,
            savingsPaise,
            cashAccountName,
            accountName,
            depositToAccount: Boolean(depositToAccount),
            notes: notes ? String(notes).trim() : '',
          }),
        },
      });

      return log;
    });

    broadcastEvent('splitting_updated', result);
    res.status(201).json({ success: true, message: 'Collection split saved to reserve buckets.', entry: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteSplittingEntry = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.auditLog.deleteMany({
      where: { id, entityType: 'SPLITTING', action: 'COLLECTION_SPLIT_RECORDED' },
    });
    broadcastEvent('splitting_updated', { id });
    res.json({ success: true, message: 'Split record removed.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const addFixedBill = async (req: AuthRequest, res: Response) => {
  try {
    const { name = 'Shop Rent', monthlyRupees, scope = 'BUSINESS' } = req.body;
    const monthlyPaise = rupeesToPaise(monthlyRupees);
    if (!Number.isFinite(monthlyPaise) || monthlyPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Monthly amount must be greater than zero.' });
    }
    const entry = await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        userEmail: req.user!.email,
        action: 'FIXED_BILL_CONFIG',
        entityType: 'SPLITTING_FIXED_BILL',
        entityId: String(scope).toUpperCase(),
        amount: monthlyPaise,
        details: JSON.stringify({
          name: String(name).trim() || 'Shop Rent',
          scope: String(scope).toUpperCase() === 'PERSONAL' ? 'PERSONAL' : 'BUSINESS',
        }),
      },
    });
    broadcastEvent('splitting_updated', entry);
    res.status(201).json({ success: true, entry });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteFixedBill = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.auditLog.deleteMany({
      where: { id, entityType: 'SPLITTING_FIXED_BILL', action: 'FIXED_BILL_CONFIG' },
    });
    broadcastEvent('splitting_updated', { id });
    res.json({ success: true, message: 'Fixed bill removed.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};
