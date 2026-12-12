import { Response } from 'express';
import { prisma } from '../utils/prisma.js';
import { AuthRequest } from '../middleware/auth.js';
import { rupeesToPaise } from '../utils/currency.js';
import { broadcastEvent } from '../websocket/socket.js';

export const getTransactions = async (req: AuthRequest, res: Response) => {
  try {
    const { type, category, startDate, endDate, search, limit = '50', page = '1' } = req.query;
    const where: any = {};

    if (type && type !== 'ALL') where.type = String(type);
    if (category && category !== 'ALL') where.category = String(category);

    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(String(startDate));
      if (endDate) {
        const end = new Date(String(endDate));
        end.setHours(23, 59, 59, 999);
        where.date.lte = end;
      }
    }

    if (search) {
      where.OR = [
        { description: { contains: String(search) } },
        { reference: { contains: String(search) } },
        { source: { contains: String(search) } },
        { destination: { contains: String(search) } },
      ];
    }

    const take = parseInt(String(limit));
    const skip = (parseInt(String(page)) - 1) * take;

    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        orderBy: { date: 'desc' },
        skip,
        take,
        include: {
          paymentMethodAccount: true,
          createdBy: { select: { name: true, role: true } },
        },
      }),
      prisma.transaction.count({ where }),
    ]);

    res.json({
      success: true,
      transactions,
      pagination: {
        total,
        page: parseInt(String(page)),
        limit: take,
        totalPages: Math.ceil(total / take),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createManualIncome = async (req: AuthRequest, res: Response) => {
  try {
    const {
      category,
      amountRupees,
      date,
      paymentMethod,
      paymentMode,
      paymentMethodAccountId,
      paymentAccountId,
      source,
      description,
      scope = 'BUSINESS',
    } = req.body;
    const resolvedMethod = paymentMethod || paymentMode || 'CASH';
    const resolvedAccountId = paymentMethodAccountId || paymentAccountId || null;

    const amountPaise = rupeesToPaise(amountRupees);
    if (amountPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be greater than zero.' });
    }

    const transaction = await prisma.$transaction(async (tx) => {
      const newTx = await tx.transaction.create({
        data: {
          scope,
          type: 'INCOME',
          category: category || 'Cash Sales',
          amount: amountPaise,
          date: date ? new Date(date) : new Date(),
          paymentMethod: resolvedMethod,
          paymentMethodAccountId: resolvedAccountId,
          source: source || 'Direct Sale',
          destination: 'Shop Register',
          description: description || 'Direct counter cash/sales income',
          createdById: req.user!.id,
        },
      });

      if (resolvedAccountId) {
        await tx.paymentMethodAccount.update({
          where: { id: resolvedAccountId },
          data: { currentBalance: { increment: amountPaise } },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          userEmail: req.user!.email,
          action: 'CREATE_TRANSACTION',
          entityType: 'TRANSACTION',
          entityId: newTx.id,
          amount: amountPaise,
          details: JSON.stringify({ type: 'INCOME', category, description, paymentMethod: resolvedMethod }),
        },
      });

      return newTx;
    });

    broadcastEvent('transaction_created', transaction);
    res.status(201).json({ success: true, transaction });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const createExpense = async (req: AuthRequest, res: Response) => {
  try {
    const {
      name,
      category,
      amountRupees,
      date,
      paymentMethod,
      paymentMode,
      paymentMethodAccountId,
      paymentAccountId,
      paidTo,
      description,
      scope = 'BUSINESS',
      isRecurring = false,
      dueDate,
    } = req.body;
    const resolvedMethod = paymentMethod || paymentMode || 'CASH';
    const resolvedAccountId = paymentMethodAccountId || paymentAccountId || null;
    const expenseName = name || description || category || 'Shop Expense';

    const amountPaise = rupeesToPaise(amountRupees);
    if (amountPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Expense amount must be greater than zero.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          name: expenseName,
          scope,
          category: category || 'Shop Rent',
          amount: amountPaise,
          date: date ? new Date(date) : new Date(),
          paymentMethod: resolvedMethod,
          paidTo: paidTo || null,
          description: description || null,
          isRecurring: Boolean(isRecurring),
          dueDate: dueDate ? new Date(dueDate) : null,
        },
      });

      const transaction = await tx.transaction.create({
        data: {
          scope,
          type: 'EXPENSE',
          category: category || 'General Expense',
          amount: amountPaise,
          date: date ? new Date(date) : new Date(),
          paymentMethod: resolvedMethod,
          paymentMethodAccountId: resolvedAccountId,
          source: 'Shop Account',
          destination: paidTo || expenseName,
          description: description || `Expense: ${expenseName}`,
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

      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          userEmail: req.user!.email,
          action: 'CREATE_TRANSACTION',
          entityType: 'EXPENSE',
          entityId: expense.id,
          amount: amountPaise,
          details: JSON.stringify({ name: expenseName, category, paymentMethod: resolvedMethod }),
        },
      });

      return { expense, transaction };
    });

    broadcastEvent('expense_created', result);
    res.status(201).json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const voidTransaction = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { voidReason, reason } = req.body;
    const finalReason = voidReason || reason;

    if (!finalReason) {
      return res.status(400).json({ success: false, message: 'Reason for voiding transaction is required.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.transaction.findUnique({
        where: { id },
        include: { payment: true },
      });
      if (!existing || existing.status === 'VOID') {
        throw new Error('Transaction not found or already voided');
      }

      // 1. Reverse account balance effect
      if (existing.paymentMethodAccountId) {
        if (
          existing.type === 'INCOME' ||
          existing.type === 'RECEIVABLE_PAYMENT' ||
          existing.type === 'CHIT_PAYOUT'
        ) {
          await tx.paymentMethodAccount.update({
            where: { id: existing.paymentMethodAccountId },
            data: { currentBalance: { decrement: existing.amount } },
          });
        } else {
          await tx.paymentMethodAccount.update({
            where: { id: existing.paymentMethodAccountId },
            data: { currentBalance: { increment: existing.amount } },
          });
        }
      }

      // 2. Reverse customer or dealer balance if attached to a Payment
      if (existing.payment) {
        if (existing.payment.customerId) {
          const cust = await tx.customer.findUnique({ where: { id: existing.payment.customerId } });
          if (cust) {
            await tx.customer.update({
              where: { id: cust.id },
              data: {
                totalPaid: Math.max(0, cust.totalPaid - existing.amount),
                pendingBalance: cust.pendingBalance + existing.amount,
              },
            });
          }
          if (existing.payment.receivableId) {
            const rec = await tx.receivable.findUnique({ where: { id: existing.payment.receivableId } });
            if (rec) {
              const newPaid = Math.max(0, rec.paidAmount - existing.amount);
              await tx.receivable.update({
                where: { id: rec.id },
                data: {
                  paidAmount: newPaid,
                  pendingAmount: rec.pendingAmount + existing.amount,
                  status: newPaid === 0 ? 'PENDING' : 'PARTIALLY_PAID',
                },
              });
            }
          }
        } else if (existing.payment.dealerId) {
          const dealer = await tx.dealer.findUnique({ where: { id: existing.payment.dealerId } });
          if (dealer) {
            await tx.dealer.update({
              where: { id: dealer.id },
              data: {
                totalPaid: Math.max(0, dealer.totalPaid - existing.amount),
                pendingBalance: dealer.pendingBalance + existing.amount,
              },
            });
          }
          if (existing.payment.payableId) {
            const pay = await tx.payable.findUnique({ where: { id: existing.payment.payableId } });
            if (pay) {
              const newPaid = Math.max(0, pay.paidAmount - existing.amount);
              await tx.payable.update({
                where: { id: pay.id },
                data: {
                  paidAmount: newPaid,
                  pendingAmount: pay.pendingAmount + existing.amount,
                  status: newPaid === 0 ? 'PENDING' : 'PARTIALLY_PAID',
                },
              });
            }
          }
        }
      }

      const updated = await tx.transaction.update({
        where: { id },
        data: {
          status: 'VOID',
          voidReason: finalReason,
        },
      });

      try {
        await tx.auditLog.create({
          data: {
            userId: req.user?.id || null,
            userEmail: req.user?.email || null,
            action: 'VOID_TRANSACTION',
            entityType: 'TRANSACTION',
            entityId: id,
            amount: existing.amount,
            details: JSON.stringify({ voidReason: finalReason }),
          },
        });
      } catch (logErr) {
        console.warn('AuditLog create failed non-fatally:', logErr);
      }

      return updated;
    });

    broadcastEvent('transaction_voided', result);
    res.json({ success: true, message: 'Transaction voided and ledger reversed', transaction: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteTransaction = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    const tx = await prisma.transaction.findUnique({
      where: { id },
      include: { payment: true },
    });

    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found.' });
    }

    await prisma.$transaction(async (prismaTx) => {
      // If transaction was not voided, reverse account and party balances
      if (tx.status !== 'VOID') {
        if (tx.paymentMethodAccountId) {
          if (
            tx.type === 'INCOME' ||
            tx.type === 'RECEIVABLE_PAYMENT' ||
            tx.type === 'CHIT_PAYOUT'
          ) {
            await prismaTx.paymentMethodAccount.update({
              where: { id: tx.paymentMethodAccountId },
              data: { currentBalance: { decrement: tx.amount } },
            });
          } else {
            await prismaTx.paymentMethodAccount.update({
              where: { id: tx.paymentMethodAccountId },
              data: { currentBalance: { increment: tx.amount } },
            });
          }
        }

        if (tx.payment) {
          if (tx.payment.customerId) {
            await prismaTx.customer.update({
              where: { id: tx.payment.customerId },
              data: {
                totalPaid: { decrement: tx.amount },
                pendingBalance: { increment: tx.amount },
              },
            });
          } else if (tx.payment.dealerId) {
            await prismaTx.dealer.update({
              where: { id: tx.payment.dealerId },
              data: {
                totalPaid: { decrement: tx.amount },
                pendingBalance: { increment: tx.amount },
              },
            });
          }
        }
      }

      if (tx.paymentId) {
        await prismaTx.payment.delete({ where: { id: tx.paymentId } });
      }

      await prismaTx.transaction.delete({ where: { id } });

      try {
        await prismaTx.auditLog.create({
          data: {
            userId: req.user?.id || null,
            userEmail: req.user?.email || null,
            action: 'DELETE_TRANSACTION',
            entityType: 'TRANSACTION',
            entityId: id,
            amount: tx.amount,
            details: JSON.stringify({ reference: tx.reference, category: tx.category }),
          },
        });
      } catch (logErr) {
        console.warn('AuditLog create failed non-fatally:', logErr);
      }
    });

    broadcastEvent('transaction_deleted', { id });
    res.json({ success: true, message: 'Transaction deleted successfully.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};
