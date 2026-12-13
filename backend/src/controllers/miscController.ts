import { Response } from 'express';
import { prisma } from '../utils/prisma.js';
import { AuthRequest } from '../middleware/auth.js';
import { rupeesToPaise } from '../utils/currency.js';
import { broadcastEvent } from '../websocket/socket.js';

export const getPaymentAccounts = async (_req: AuthRequest, res: Response) => {
  try {
    const accounts = await prisma.paymentMethodAccount.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    // Include `balance` alias alongside `currentBalance` for complete compatibility
    const normalized = accounts.map((acc) => ({
      ...acc,
      balance: acc.currentBalance,
    }));
    res.json(normalized);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updatePaymentAccountBalance = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { balanceRupees, reason } = req.body;

    if (balanceRupees === undefined || balanceRupees === null) {
      return res.status(400).json({ success: false, message: 'Balance amount in rupees is required.' });
    }

    const newBalancePaise = rupeesToPaise(balanceRupees);

    const account = await prisma.$transaction(async (tx) => {
      const existing = await tx.paymentMethodAccount.findUnique({ where: { id } });
      if (!existing) throw new Error('Account not found');

      const updated = await tx.paymentMethodAccount.update({
        where: { id },
        data: { currentBalance: newBalancePaise },
      });

      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          userEmail: req.user!.email,
          action: 'ACCOUNT_BALANCE_ADJUSTED',
          entityType: 'PAYMENT_ACCOUNT',
          entityId: id,
          amount: newBalancePaise,
          details: JSON.stringify({
            accountName: existing.name,
            oldBalance: existing.currentBalance,
            newBalance: newBalancePaise,
            reason: reason || 'Manual opening/correction balance update',
          }),
        },
      });

      return updated;
    });

    broadcastEvent('payment_account_updated', account);
    res.json({ success: true, message: 'Account balance updated successfully', account });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const VALID_INSURANCE_FREQUENCIES = new Set([
  'MONTHLY',
  'TWO_MONTHS',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'SINGLE',
]);

const VALID_INSURANCE_SCOPES = new Set(['BUSINESS', 'PERSONAL', 'FAMILY']);

export const INSURANCE_MANUAL_TRACKING_START = new Date('2027-01-01T00:00:00.000Z');

const INSURANCE_MONTHS_MAP: Record<string, number> = {
  MONTHLY: 1,
  TWO_MONTHS: 2,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

/**
 * Adds months to a UTC calendar date while preserving the original anchor day
 * (e.g., Jan 31 + 1 month => Feb 28/29, + 2 months from anchor => Mar 31).
 */
export function addMonthsWithAnchorUTC(baseDate: Date, monthsToAdd: number): Date {
  const anchorDay = baseDate.getUTCDate();
  const targetYear = baseDate.getUTCFullYear();
  const targetMonth = baseDate.getUTCMonth() + monthsToAdd;
  const normalizedYear = targetYear + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const maxDayInTargetMonth = new Date(Date.UTC(normalizedYear, normalizedMonth + 1, 0)).getUTCDate();

  return new Date(Date.UTC(normalizedYear, normalizedMonth, Math.min(anchorDay, maxDayInTargetMonth)));
}

/**
 * Adds one payment cycle interval to a date while clamping to the month's last day.
 */
export function advanceDateByInsuranceFrequency(baseDate: Date, frequency: string): Date {
  const monthsToAdd = INSURANCE_MONTHS_MAP[frequency];
  if (!monthsToAdd) return new Date(baseDate);
  return addMonthsWithAnchorUTC(baseDate, monthsToAdd);
}

/**
 * Auto-marks all scheduled insurance premium cycles up to 31/12/2026 as paid
 * so tracking starts cleanly from 01/01/2027 onward for manual payment tracking.
 */
export function resolvePre2027InsuranceSchedule(params: {
  frequency: string;
  expiryDate: Date;
  initialPaymentDate: Date;
  initialIntimationDate: Date;
}) {
  const { frequency, expiryDate, initialPaymentDate, initialIntimationDate } = params;
  const cutoff = INSURANCE_MANUAL_TRACKING_START; // 2027-01-01T00:00:00.000Z

  if (frequency === 'SINGLE') {
    const paidBefore2027 = initialPaymentDate < cutoff;
    return {
      status: paidBefore2027 ? 'PAID' : 'ACTIVE',
      nextPaymentDate: new Date(initialPaymentDate),
      nextIntimationDate: new Date(initialIntimationDate),
      reminderCompleted: paidBefore2027,
      cyclesAdvanced: paidBefore2027 ? 1 : 0,
    };
  }

  const monthsPerCycle = INSURANCE_MONTHS_MAP[frequency] || 12;
  let k = 0;
  let due = new Date(initialPaymentDate);
  let intimation = new Date(initialIntimationDate);

  while (due < cutoff && k < 600) {
    const nextDue = addMonthsWithAnchorUTC(initialPaymentDate, (k + 1) * monthsPerCycle);
    if (nextDue > expiryDate) {
      // All scheduled premium payments within the policy end/expiry date fell on or before 31/12/2026
      return {
        status: 'COMPLETED',
        nextPaymentDate: due,
        nextIntimationDate: intimation,
        reminderCompleted: true,
        cyclesAdvanced: k + 1,
      };
    }
    k += 1;
    due = nextDue;
    intimation = addMonthsWithAnchorUTC(initialIntimationDate, k * monthsPerCycle);
  }

  if (due > expiryDate && expiryDate < cutoff) {
    return {
      status: 'COMPLETED',
      nextPaymentDate: new Date(expiryDate),
      nextIntimationDate: intimation,
      reminderCompleted: true,
      cyclesAdvanced: k,
    };
  }

  return {
    status: 'ACTIVE',
    nextPaymentDate: due,
    nextIntimationDate: intimation,
    reminderCompleted: false,
    cyclesAdvanced: k,
  };
}

function parseValidDate(value: unknown, fieldLabel: string): Date {
  const parsed = new Date(String(value));
  if (!value || isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${fieldLabel} provided.`);
  }
  return parsed;
}

function subtractDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export const getInsurancePolicies = async (_req: AuthRequest, res: Response) => {
  try {
    const [policies, reminders, insuranceTxs] = await Promise.all([
      prisma.insurancePolicy.findMany({
        orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.reminder.findMany({
        where: { type: 'INSURANCE_EXPIRY' },
      }),
      prisma.transaction.findMany({
        where: { type: 'INSURANCE' },
        orderBy: { date: 'desc' },
        select: {
          id: true,
          amount: true,
          date: true,
          paymentMethod: true,
          reference: true,
          description: true,
        },
      }),
    ]);

    const reminderMap = new Map<string, Date>();
    for (const r of reminders) {
      if (r.referenceId && !r.isCompleted && !reminderMap.has(r.referenceId)) {
        reminderMap.set(r.referenceId, r.dueDate);
      }
    }

    const txByPolicyNumber = new Map<string, typeof insuranceTxs>();
    for (const t of insuranceTxs) {
      if (!t.reference) continue;
      const list = txByPolicyNumber.get(t.reference) || [];
      list.push(t);
      txByPolicyNumber.set(t.reference, list);
    }

    const enriched = policies.map((p) => {
      const nextDue = p.nextPaymentDate || p.expiryDate;
      const fallbackIntimation = subtractDays(new Date(nextDue), p.reminderDays || 7);
      return {
        ...p,
        nextIntimationDate: reminderMap.get(p.id) || fallbackIntimation,
        paymentLogs: txByPolicyNumber.get(p.policyNumber) || [],
      };
    });

    res.json({ success: true, policies: enriched });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createInsurancePolicy = async (req: AuthRequest, res: Response) => {
  try {
    const {
      scope = 'BUSINESS',
      insuranceType = 'Shop Insurance',
      policyName,
      company,
      policyNumber,
      policyHolder,
      nominee,
      sumAssuredRupees,
      premiumAmountRupees,
      frequency = 'YEARLY',
      startDate,
      expiryDate,
      maturityDate,
      nextPaymentDate,
      intimationDate,
      remindDays = 7,
      vehicleOrAsset,
      notes,
    } = req.body;

    if (!policyName?.trim() || !company?.trim() || !policyNumber?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Policy name, company provider, and policy number are required.',
      });
    }

    const safeScope = VALID_INSURANCE_SCOPES.has(String(scope)) ? String(scope) : 'BUSINESS';
    const safeFrequency = VALID_INSURANCE_FREQUENCIES.has(String(frequency)) ? String(frequency) : 'YEARLY';
    const parsedRemindDays = Math.min(90, Math.max(0, parseInt(String(remindDays), 10) || 0));

    const premiumPaise = rupeesToPaise(premiumAmountRupees);
    if (!Number.isFinite(premiumPaise) || premiumPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive premium amount is required.' });
    }
    const sumAssuredPaise = sumAssuredRupees ? Math.max(0, rupeesToPaise(sumAssuredRupees)) : 0;

    const start = startDate ? parseValidDate(startDate, 'start date') : new Date();
    const end = parseValidDate(expiryDate, 'end/expiry date');
    if (end < start) {
      return res.status(400).json({
        success: false,
        message: 'Policy end date cannot be earlier than policy start date.',
      });
    }

    const maturity = maturityDate ? parseValidDate(maturityDate, 'maturity date') : null;

    let resolvedIntimationDate: Date;
    let resolvedNextPaymentDate: Date;

    if (nextPaymentDate) {
      resolvedNextPaymentDate = parseValidDate(nextPaymentDate, 'payment due date');
      resolvedIntimationDate = intimationDate
        ? parseValidDate(intimationDate, 'first intimation date')
        : subtractDays(resolvedNextPaymentDate, parsedRemindDays);
    } else if (intimationDate) {
      resolvedIntimationDate = parseValidDate(intimationDate, 'first intimation date');
      resolvedNextPaymentDate = addDays(resolvedIntimationDate, parsedRemindDays);
      if (resolvedNextPaymentDate > end) resolvedNextPaymentDate = end;
    } else {
      resolvedNextPaymentDate =
        safeFrequency === 'SINGLE' ? end : advanceDateByInsuranceFrequency(start, safeFrequency);
      if (resolvedNextPaymentDate > end) resolvedNextPaymentDate = end;
      resolvedIntimationDate = subtractDays(resolvedNextPaymentDate, parsedRemindDays);
    }

    const rawSchedule = resolvePre2027InsuranceSchedule({
      frequency: safeFrequency,
      expiryDate: end,
      initialPaymentDate: resolvedNextPaymentDate,
      initialIntimationDate: resolvedIntimationDate,
    });
    resolvedNextPaymentDate = rawSchedule.nextPaymentDate;
    resolvedIntimationDate = rawSchedule.nextIntimationDate;
    const resolvedStatus = rawSchedule.status;
    const resolvedReminderCompleted = rawSchedule.reminderCompleted;

    const policy = await prisma.$transaction(async (tx) => {
      const created = await tx.insurancePolicy.create({
        data: {
          scope: safeScope,
          insuranceType: String(insuranceType).trim(),
          policyName: String(policyName).trim(),
          company: String(company).trim(),
          policyNumber: String(policyNumber).trim(),
          policyHolder: policyHolder ? String(policyHolder).trim() : null,
          nominee: nominee ? String(nominee).trim() : null,
          sumAssured: sumAssuredPaise,
          premiumAmount: premiumPaise,
          frequency: safeFrequency,
          startDate: start,
          expiryDate: end,
          maturityDate: maturity,
          nextPaymentDate: resolvedNextPaymentDate,
          reminderDays: parsedRemindDays,
          vehicleOrAsset: vehicleOrAsset ? String(vehicleOrAsset).trim() : null,
          notes: notes ? String(notes).trim() : null,
          status: resolvedStatus,
        },
      });

      const cycleText = safeFrequency === 'SINGLE' ? 'One-time' : `Recurring (${safeFrequency})`;
      await tx.reminder.create({
        data: {
          title: `Insurance Premium Due: ${created.policyName} (${created.company})`,
          description: `Policy #${created.policyNumber} premium of ₹${(premiumPaise / 100).toLocaleString('en-IN')}. ${cycleText} until ${end.toLocaleDateString('en-IN')}.`,
          dueDate: resolvedIntimationDate,
          amount: premiumPaise,
          type: 'INSURANCE_EXPIRY',
          referenceId: created.id,
          remindDays: parsedRemindDays,
          isCompleted: resolvedReminderCompleted,
        },
      });

      if (req.user) {
        await tx.auditLog.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'INSURANCE_CREATED',
            entityType: 'INSURANCE',
            entityId: created.id,
            amount: premiumPaise,
            details: JSON.stringify({
              policyName: created.policyName,
              company: created.company,
              policyNumber: created.policyNumber,
              scope: created.scope,
              premiumRupees: premiumAmountRupees,
              frequency: created.frequency,
              firstIntimationDate: resolvedIntimationDate.toISOString().split('T')[0],
              nextPaymentDate: resolvedNextPaymentDate.toISOString().split('T')[0],
            }),
          },
        });
      }

      return created;
    });

    broadcastEvent('insurance_created', policy);
    res.status(201).json({
      success: true,
      policy: { ...policy, nextIntimationDate: resolvedIntimationDate },
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateInsurancePolicy = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      scope,
      insuranceType,
      policyName,
      company,
      policyNumber,
      policyHolder,
      nominee,
      sumAssuredRupees,
      premiumAmountRupees,
      frequency,
      startDate,
      expiryDate,
      maturityDate,
      nextPaymentDate,
      intimationDate,
      remindDays,
      status,
      vehicleOrAsset,
      notes,
    } = req.body;

    const existing = await prisma.insurancePolicy.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Insurance policy not found' });
    }

    const data: any = {};
    if (scope !== undefined && VALID_INSURANCE_SCOPES.has(String(scope))) data.scope = String(scope);
    if (insuranceType !== undefined) data.insuranceType = String(insuranceType).trim();
    if (policyName !== undefined) data.policyName = String(policyName).trim();
    if (company !== undefined) data.company = String(company).trim();
    if (policyNumber !== undefined) data.policyNumber = String(policyNumber).trim();
    if (policyHolder !== undefined) data.policyHolder = policyHolder ? String(policyHolder).trim() : null;
    if (nominee !== undefined) data.nominee = nominee ? String(nominee).trim() : null;
    if (sumAssuredRupees !== undefined) data.sumAssured = Math.max(0, rupeesToPaise(sumAssuredRupees));
    if (premiumAmountRupees !== undefined) {
      const pPaise = rupeesToPaise(premiumAmountRupees);
      if (!Number.isFinite(pPaise) || pPaise <= 0) {
        return res.status(400).json({ success: false, message: 'Premium amount must be positive.' });
      }
      data.premiumAmount = pPaise;
    }
    if (frequency !== undefined && VALID_INSURANCE_FREQUENCIES.has(String(frequency))) {
      data.frequency = String(frequency);
    }
    if (startDate !== undefined) data.startDate = parseValidDate(startDate, 'start date');
    if (expiryDate !== undefined) data.expiryDate = parseValidDate(expiryDate, 'end/expiry date');
    if (maturityDate !== undefined) {
      data.maturityDate = maturityDate ? parseValidDate(maturityDate, 'maturity date') : null;
    }
    if (remindDays !== undefined) {
      data.reminderDays = Math.min(90, Math.max(0, parseInt(String(remindDays), 10) || 0));
    }
    if (status !== undefined) data.status = String(status);
    if (vehicleOrAsset !== undefined) data.vehicleOrAsset = vehicleOrAsset ? String(vehicleOrAsset).trim() : null;
    if (notes !== undefined) data.notes = notes ? String(notes).trim() : null;

    const effectiveRemindDays = data.reminderDays ?? existing.reminderDays ?? 7;
    const effectiveEnd = data.expiryDate ?? existing.expiryDate;

    let updatedReminderDate: Date | undefined;
    if (nextPaymentDate !== undefined && nextPaymentDate) {
      data.nextPaymentDate = parseValidDate(nextPaymentDate, 'payment due date');
    } else if (intimationDate !== undefined && intimationDate) {
      updatedReminderDate = parseValidDate(intimationDate, 'intimation date');
      const derivedPayment = addDays(updatedReminderDate, effectiveRemindDays);
      data.nextPaymentDate = derivedPayment > effectiveEnd ? effectiveEnd : derivedPayment;
    }

    if (!updatedReminderDate && intimationDate) {
      updatedReminderDate = parseValidDate(intimationDate, 'intimation date');
    } else if (!updatedReminderDate && data.nextPaymentDate) {
      updatedReminderDate = subtractDays(data.nextPaymentDate, effectiveRemindDays);
    }

    const existingReminderForCalc = await prisma.reminder.findFirst({
      where: { referenceId: id, type: 'INSURANCE_EXPIRY' },
    });

    const effectiveFrequency = data.frequency ?? existing.frequency;
    let baseNextPaymentDate: Date = data.nextPaymentDate ?? existing.nextPaymentDate ?? effectiveEnd;
    let baseIntimationDate: Date =
      updatedReminderDate ??
      existingReminderForCalc?.dueDate ??
      subtractDays(baseNextPaymentDate, effectiveRemindDays);

    let resolvedReminderCompleted: boolean | undefined;
    if (!status && (existing.status === 'ACTIVE' || existing.status === 'COMPLETED' || existing.status === 'PAID')) {
      const schedule = resolvePre2027InsuranceSchedule({
        frequency: effectiveFrequency,
        expiryDate: effectiveEnd,
        initialPaymentDate: baseNextPaymentDate,
        initialIntimationDate: baseIntimationDate,
      });
      data.nextPaymentDate = schedule.nextPaymentDate;
      data.status = schedule.status;
      updatedReminderDate = schedule.nextIntimationDate;
      resolvedReminderCompleted = schedule.reminderCompleted;
    }

    const policy = await prisma.$transaction(async (tx) => {
      const updated = await tx.insurancePolicy.update({
        where: { id },
        data,
      });

      const existingReminder = await tx.reminder.findFirst({
        where: { referenceId: id, type: 'INSURANCE_EXPIRY' },
      });

      const reminderPayload: any = {
        title: `Insurance Premium Due: ${updated.policyName} (${updated.company})`,
        description: `Policy #${updated.policyNumber} premium of ₹${(updated.premiumAmount / 100).toLocaleString('en-IN')}. ${updated.frequency === 'SINGLE' ? 'One-time' : `Recurring (${updated.frequency})`} until ${updated.expiryDate.toLocaleDateString('en-IN')}.`,
        amount: updated.premiumAmount,
        remindDays: effectiveRemindDays,
      };
      if (updatedReminderDate) {
        reminderPayload.dueDate = updatedReminderDate;
        reminderPayload.isCompleted = resolvedReminderCompleted ?? false;
      } else if (resolvedReminderCompleted !== undefined) {
        reminderPayload.isCompleted = resolvedReminderCompleted;
      }

      if (existingReminder) {
        await tx.reminder.update({
          where: { id: existingReminder.id },
          data: reminderPayload,
        });
      } else if (updatedReminderDate || updated.nextPaymentDate) {
        await tx.reminder.create({
          data: {
            ...reminderPayload,
            dueDate: updatedReminderDate || subtractDays(updated.nextPaymentDate || updated.expiryDate, effectiveRemindDays),
            type: 'INSURANCE_EXPIRY',
            referenceId: id,
          },
        });
      }

      if (req.user) {
        await tx.auditLog.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'INSURANCE_UPDATED',
            entityType: 'INSURANCE',
            entityId: updated.id,
            amount: updated.premiumAmount,
            details: JSON.stringify({
              policyName: updated.policyName,
              company: updated.company,
              policyNumber: updated.policyNumber,
              scope: updated.scope,
              status: updated.status,
              frequency: updated.frequency,
            }),
          },
        });
      }

      return updated;
    });

    broadcastEvent('insurance_updated', policy);
    res.json({ success: true, policy });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const catchUpPre2027InsurancePolicies = async (req: AuthRequest, res: Response) => {
  try {
    const policies = await prisma.insurancePolicy.findMany({
      where: {
        status: { in: ['ACTIVE', 'EXPIRED', 'EXPIRING_SOON'] },
      },
    });

    const reminders = await prisma.reminder.findMany({
      where: { type: 'INSURANCE_EXPIRY' },
    });
    const reminderByPolicyId = new Map(reminders.map((r) => [r.referenceId, r]));

    let updatedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const policy of policies) {
        const initialDue = new Date(policy.nextPaymentDate || policy.expiryDate);
        if (initialDue >= INSURANCE_MANUAL_TRACKING_START && policy.expiryDate >= INSURANCE_MANUAL_TRACKING_START) {
          continue;
        }

        const existingRem = reminderByPolicyId.get(policy.id);
        const initialIntimation = existingRem
          ? new Date(existingRem.dueDate)
          : subtractDays(initialDue, policy.reminderDays || 7);

        const schedule = resolvePre2027InsuranceSchedule({
          frequency: policy.frequency,
          expiryDate: new Date(policy.expiryDate),
          initialPaymentDate: initialDue,
          initialIntimationDate: initialIntimation,
        });

        await tx.insurancePolicy.update({
          where: { id: policy.id },
          data: {
            nextPaymentDate: schedule.nextPaymentDate,
            status: schedule.status,
          },
        });

        if (existingRem) {
          await tx.reminder.update({
            where: { id: existingRem.id },
            data: {
              dueDate: schedule.nextIntimationDate,
              isCompleted: schedule.reminderCompleted,
            },
          });
        } else {
          await tx.reminder.create({
            data: {
              title: `Insurance Premium Due: ${policy.policyName} (${policy.company})`,
              description: `Policy #${policy.policyNumber} premium of ₹${(policy.premiumAmount / 100).toLocaleString('en-IN')}.`,
              dueDate: schedule.nextIntimationDate,
              amount: policy.premiumAmount,
              type: 'INSURANCE_EXPIRY',
              referenceId: policy.id,
              remindDays: policy.reminderDays || 7,
              isCompleted: schedule.reminderCompleted,
            },
          });
        }
        updatedCount += 1;
      }

      if (req.user && updatedCount > 0) {
        await tx.auditLog.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'INSURANCE_PRE_2027_CATCHUP',
            entityType: 'INSURANCE',
            entityId: 'BULK_PRE_2027',
            details: JSON.stringify({ updatedCount, cutoff: '2026-12-31' }),
          },
        });
      }
    });

    broadcastEvent('insurance_updated', { updatedCount });
    res.json({
      success: true,
      updatedCount,
      message: `Marked pre-2027 historical payments as paid through 31/12/2026 (${updatedCount} policies updated).`,
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteInsurancePolicy = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    // Delete associated reminders first
    await prisma.reminder.deleteMany({
      where: { referenceId: id },
    });

    const deleted = await prisma.insurancePolicy.delete({
      where: { id },
    });

    if (req.user) {
      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          userEmail: req.user.email,
          action: 'INSURANCE_DELETED',
          entityType: 'INSURANCE',
          entityId: deleted.id,
          amount: deleted.premiumAmount,
          details: JSON.stringify({
            policyName: deleted.policyName,
            company: deleted.company,
            policyNumber: deleted.policyNumber,
            scope: deleted.scope,
          }),
        },
      });
    }

    broadcastEvent('insurance_deleted', { id });
    res.json({ success: true, message: 'Insurance policy deleted successfully', id: deleted.id });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const payInsurancePremium = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      amountRupees,
      paymentMethod,
      paymentMode,
      paymentMethodAccountId,
      paymentAccountId,
      paidDate,
      advanceCycle = true,
    } = req.body;

    const resolvedMethod = paymentMethod || paymentMode || 'BANK';
    const resolvedAccountId = paymentMethodAccountId || paymentAccountId || null;

    const result = await prisma.$transaction(async (tx) => {
      const policy = await tx.insurancePolicy.findUnique({ where: { id } });
      if (!policy) throw new Error('Insurance policy not found');

      const amountPaise =
        amountRupees !== undefined && amountRupees !== null
          ? rupeesToPaise(amountRupees)
          : policy.premiumAmount;

      if (amountPaise <= 0) throw new Error('Premium amount must be greater than zero');

      const txDate = paidDate ? new Date(paidDate) : new Date();

      const expense = await tx.expense.create({
        data: {
          name: `Premium: ${policy.policyName} (${policy.company})`,
          scope: policy.scope,
          category: 'Insurance',
          amount: amountPaise,
          date: txDate,
          paymentMethod: resolvedMethod,
          paidTo: policy.company,
          description: `Policy #${policy.policyNumber} premium renewal`,
        },
      });

      const transaction = await tx.transaction.create({
        data: {
          scope: policy.scope,
          type: 'INSURANCE',
          category: 'Insurance Premium',
          amount: amountPaise,
          date: txDate,
          paymentMethod: resolvedMethod,
          paymentMethodAccountId: resolvedAccountId,
          source: 'Shop Account',
          destination: policy.company,
          reference: policy.policyNumber,
          description: `Insurance premium: ${policy.policyName} (#${policy.policyNumber})`,
          expenseId: expense.id,
          createdById: req.user!.id,
        },
      });

      if (resolvedAccountId) {
        await tx.paymentMethodAccount.update({
          where: { id: resolvedAccountId },
          data: { currentBalance: { decrement: amountPaise } },
        });
      }

      // Advance next payment & intimation reminder cycle while preserving policy expiryDate
      let updatedPolicy = policy;
      if (advanceCycle && policy.frequency !== 'SINGLE') {
        const currentDue = policy.nextPaymentDate || policy.expiryDate;
        const nextPayment = advanceDateByInsuranceFrequency(new Date(currentDue), policy.frequency);
        const existingReminder = await tx.reminder.findFirst({
          where: { referenceId: id, type: 'INSURANCE_EXPIRY' },
        });
        const nextIntimation = existingReminder
          ? advanceDateByInsuranceFrequency(new Date(existingReminder.dueDate), policy.frequency)
          : subtractDays(nextPayment, policy.reminderDays || 7);

        const withinPolicyTerm = nextPayment <= new Date(policy.expiryDate);

        if (withinPolicyTerm) {
          updatedPolicy = await tx.insurancePolicy.update({
            where: { id },
            data: {
              nextPaymentDate: nextPayment,
              status: 'ACTIVE',
            },
          });

          if (existingReminder) {
            await tx.reminder.update({
              where: { id: existingReminder.id },
              data: {
                dueDate: nextIntimation,
                isCompleted: false,
              },
            });
          } else {
            await tx.reminder.create({
              data: {
                title: `Insurance Premium Due: ${policy.policyName} (${policy.company})`,
                description: `Policy #${policy.policyNumber} recurring premium (${policy.frequency}) until ${new Date(policy.expiryDate).toLocaleDateString('en-IN')}.`,
                dueDate: nextIntimation,
                amount: policy.premiumAmount,
                type: 'INSURANCE_EXPIRY',
                referenceId: id,
                remindDays: policy.reminderDays || 7,
              },
            });
          }
        } else {
          updatedPolicy = await tx.insurancePolicy.update({
            where: { id },
            data: { status: 'COMPLETED' },
          });
          await tx.reminder.updateMany({
            where: { referenceId: id, type: 'INSURANCE_EXPIRY' },
            data: { isCompleted: true },
          });
        }
      } else if (policy.frequency === 'SINGLE') {
        updatedPolicy = await tx.insurancePolicy.update({
          where: { id },
          data: { status: 'PAID' },
        });
        await tx.reminder.updateMany({
          where: { referenceId: id, type: 'INSURANCE_EXPIRY' },
          data: { isCompleted: true },
        });
      }

      if (req.user) {
        await tx.auditLog.create({
          data: {
            userId: req.user.id,
            userEmail: req.user.email,
            action: 'INSURANCE_PREMIUM_PAID',
            entityType: 'INSURANCE',
            entityId: policy.id,
            amount: amountPaise,
            transactionId: transaction.id,
            details: JSON.stringify({
              policyName: policy.policyName,
              policyNumber: policy.policyNumber,
              paymentMethod: resolvedMethod,
              nextDueDate: updatedPolicy.expiryDate,
            }),
          },
        });
      }

      return { policy: updatedPolicy, transaction };
    });

    broadcastEvent('insurance_updated', result.policy);
    res.json({ success: true, message: 'Insurance premium paid & renewal date updated', data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const getReminders = async (req: AuthRequest, res: Response) => {
  try {
    const reminders = await prisma.reminder.findMany({
      where: { isCompleted: false },
      orderBy: { dueDate: 'asc' },
    });
    res.json({ success: true, reminders });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createReminder = async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, dueDate, amountRupees, type = 'OTHER', remindDays = 3 } = req.body;
    const amountPaise = amountRupees ? rupeesToPaise(amountRupees) : null;

    const reminder = await prisma.reminder.create({
      data: {
        title,
        description: description || null,
        dueDate: new Date(dueDate),
        amount: amountPaise,
        type,
        remindDays: parseInt(String(remindDays)),
      },
    });

    broadcastEvent('reminder_created', reminder);
    res.status(201).json({ success: true, reminder });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const completeReminder = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.reminder.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    // If this is a recurring insurance reminder, automatically advance to the next cycle until policy expiryDate
    if (existing.type === 'INSURANCE_EXPIRY' && existing.referenceId) {
      const policy = await prisma.insurancePolicy.findUnique({ where: { id: existing.referenceId } });
      if (policy && policy.status === 'ACTIVE' && policy.frequency !== 'SINGLE') {
        const currentPayment = policy.nextPaymentDate || policy.expiryDate;
        const nextPayment = advanceDateByInsuranceFrequency(new Date(currentPayment), policy.frequency);
        const nextIntimation = advanceDateByInsuranceFrequency(new Date(existing.dueDate), policy.frequency);

        if (nextPayment <= new Date(policy.expiryDate)) {
          const updatedReminder = await prisma.$transaction(async (tx) => {
            await tx.insurancePolicy.update({
              where: { id: policy.id },
              data: { nextPaymentDate: nextPayment },
            });
            return tx.reminder.update({
              where: { id },
              data: {
                dueDate: nextIntimation,
                isCompleted: false,
              },
            });
          });
          broadcastEvent('insurance_updated', { id: policy.id });
          return res.json({
            success: true,
            rescheduled: true,
            nextDueDate: nextIntimation,
            message: `Current cycle done! Next recurring reminder auto-scheduled for ${nextIntimation.toLocaleDateString('en-IN')}.`,
            reminder: updatedReminder,
          });
        }
      }
    }

    const reminder = await prisma.reminder.update({
      where: { id },
      data: { isCompleted: true },
    });
    res.json({ success: true, reminder });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteReminder = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.reminder.delete({
      where: { id },
    });
    res.json({ success: true, message: 'Reminder deleted successfully' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const uploadReceipt = async (req: AuthRequest, res: Response) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ success: false, message: 'No file uploaded.' });

    const { title, category = 'OTHER', referenceId, notes } = req.body;
    const fileUrl = (req as any).fileUrl || `/uploads/${file.filename}`;

    const receipt = await prisma.documentReceipt.create({
      data: {
        title: title || file.originalname,
        category,
        fileUrl,
        fileName: file.originalname,
        fileSize: file.size,
        mimeType: file.mimetype,
        referenceId: referenceId || null,
        notes: notes || null,
      },
    });

    res.status(201).json({ success: true, receipt });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const getReceipts = async (req: AuthRequest, res: Response) => {
  try {
    const { category } = req.query;
    const where: any = {};
    if (category && category !== 'ALL') where.category = String(category);

    const receipts = await prisma.documentReceipt.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, receipts });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteReceipt = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.documentReceipt.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ success: false, message: 'Document not found' });

    await prisma.documentReceipt.delete({ where: { id } });
    broadcastEvent('document_deleted', { id });
    res.json({ success: true, message: 'Document removed from vault successfully' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const getShopSettings = async (_req: AuthRequest, res: Response) => {
  try {
    let settings = await prisma.shopSettings.findFirst();
    if (!settings) {
      settings = await prisma.shopSettings.create({
        data: {
          shopName: 'SVE Store',
          tagline: 'Automotive Spare Parts & Retail',
          email: 'contact@sve.in',
          accessCode: 'SVE-2026',
        },
      });
    }
    res.json({ success: true, settings });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateShopSettings = async (req: AuthRequest, res: Response) => {
  try {
    const { shopName, tagline, address, phone, email, gstNumber, upiId, accessCode } = req.body;
    let settings = await prisma.shopSettings.findFirst();

    const updateData: any = {};
    if (shopName !== undefined) updateData.shopName = shopName;
    if (tagline !== undefined) updateData.tagline = tagline;
    if (address !== undefined) updateData.address = address;
    if (phone !== undefined) updateData.phone = phone;
    if (email !== undefined) updateData.email = email;
    if (gstNumber !== undefined) updateData.gstNumber = gstNumber;
    if (upiId !== undefined) updateData.upiId = upiId ? upiId.trim() : '';
    if (accessCode !== undefined) updateData.accessCode = accessCode.trim();

    if (!settings) {
      settings = await prisma.shopSettings.create({
        data: {
          shopName: shopName || 'SVE Store',
          accessCode: accessCode || 'SVE-2026',
          ...updateData,
        },
      });
    } else {
      settings = await prisma.shopSettings.update({
        where: { id: settings.id },
        data: updateData,
      });
    }

    broadcastEvent('settings_updated', settings);
    res.json({ success: true, settings });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const getAuditLogs = async (req: AuthRequest, res: Response) => {
  try {
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });
    res.json({ success: true, logs });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Note: Chit Scheme logic has been moved and greatly enhanced in chitController.ts

// ================= PERSONAL INCOME CONTROLLER =================
export const getPersonalIncomes = async (req: AuthRequest, res: Response) => {
  try {
    const { scope } = req.query;
    const where: any = {};
    if (scope && scope !== 'OVERALL') where.scope = String(scope);

    const incomes = await prisma.personalIncome.findMany({
      where,
      orderBy: { date: 'desc' },
      include: {
        paymentMethodAccount: { select: { id: true, name: true } },
      },
    });
    res.json({ success: true, incomes });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createPersonalIncome = async (req: AuthRequest, res: Response) => {
  try {
    const {
      scope = 'PERSONAL',
      source,
      amountRupees,
      date,
      paymentMethod = 'BANK',
      paymentMethodAccountId,
      description,
    } = req.body;

    const amountPaise = rupeesToPaise(amountRupees);
    if (amountPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Income amount must be greater than zero.' });
    }

    const income = await prisma.$transaction(async (tx) => {
      const newIncome = await tx.personalIncome.create({
        data: {
          scope,
          source,
          amount: amountPaise,
          date: date ? new Date(date) : new Date(),
          paymentMethod,
          paymentMethodAccountId: paymentMethodAccountId || null,
          description: description || null,
          createdById: req.user!.id,
        },
      });

      if (paymentMethodAccountId) {
        await tx.paymentMethodAccount.update({
          where: { id: paymentMethodAccountId },
          data: { currentBalance: { increment: amountPaise } },
        });
      }

      await tx.transaction.create({
        data: {
          scope,
          type: 'INCOME',
          category: `Personal: ${source}`,
          amount: amountPaise,
          date: date ? new Date(date) : new Date(),
          paymentMethod,
          paymentMethodAccountId: paymentMethodAccountId || null,
          source,
          destination: 'Personal Account',
          description: description || `Personal income from ${source}`,
          personalIncomeId: newIncome.id,
          createdById: req.user!.id,
        },
      });

      return newIncome;
    });

    broadcastEvent('personal_income_created', income);
    res.status(201).json({ success: true, income });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deletePersonalIncome = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await prisma.personalIncome.findUnique({
      where: { id },
      include: { transaction: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Personal income entry not found' });
    }

    await prisma.$transaction(async (tx) => {
      if (existing.paymentMethodAccountId) {
        await tx.paymentMethodAccount.update({
          where: { id: existing.paymentMethodAccountId },
          data: { currentBalance: { decrement: existing.amount } },
        });
      }
      if (existing.transaction) {
        await tx.transaction.delete({ where: { id: existing.transaction.id } });
      }
      await tx.personalIncome.delete({ where: { id } });
    });

    broadcastEvent('personal_income_deleted', { id });
    res.json({ success: true, message: 'Personal income entry deleted and balance reversed' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

