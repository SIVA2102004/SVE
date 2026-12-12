import { Response } from 'express';
import { prisma } from '../utils/prisma.js';
import { AuthRequest } from '../middleware/auth.js';
import { rupeesToPaise } from '../utils/currency.js';
import { broadcastEvent } from '../websocket/socket.js';
import { getNextDayOfWeekDate } from '../utils/date.js';

/**
 * Helper to sync/create or advance dealer collection reminder
 */
export async function syncDealerReminder(
  dealerId: string,
  dealerName: string,
  collectorName?: string | null,
  collectionDay?: string | null,
  collectionDate?: Date | string | null,
  pendingBalancePaise: number = 0
) {
  // If no balance pending (balance is 0), complete/remove pending reminders for this dealer
  if (pendingBalancePaise <= 0) {
    await prisma.reminder.deleteMany({
      where: { referenceId: dealerId, type: 'DEALER_DUE' },
    });
    return;
  }

  // Determine the reminder date: either given collectionDate or next week's collectionDay
  let reminderDueDate: Date | null = null;
  if (collectionDate) {
    reminderDueDate = new Date(collectionDate);
  } else if (collectionDay) {
    reminderDueDate = getNextDayOfWeekDate(collectionDay);
  }

  if (!reminderDueDate) return;

  const desc = `Collector ${collectorName ? `(${collectorName})` : ''} scheduled visit ${collectionDay ? `every ${collectionDay}` : ''}. Pending balance: ₹${(pendingBalancePaise / 100).toLocaleString('en-IN')}`;

  // Check if active reminder exists
  const existingReminder = await prisma.reminder.findFirst({
    where: { referenceId: dealerId, type: 'DEALER_DUE' },
  });

  if (existingReminder) {
    await prisma.reminder.update({
      where: { id: existingReminder.id },
      data: {
        title: `Payable Due: ${dealerName}`,
        description: desc,
        dueDate: reminderDueDate,
        amount: pendingBalancePaise,
        isCompleted: false,
      },
    });
  } else {
    await prisma.reminder.create({
      data: {
        title: `Payable Due: ${dealerName}`,
        description: desc,
        dueDate: reminderDueDate,
        amount: pendingBalancePaise,
        type: 'DEALER_DUE',
        referenceId: dealerId,
        remindDays: 1,
        isCompleted: false,
      },
    });
  }
}

export const getDealers = async (req: AuthRequest, res: Response) => {
  try {
    const { search } = req.query;
    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: String(search) } },
        { companyName: { contains: String(search) } },
        { mobile: { contains: String(search) } },
      ];
    }

    const dealers = await prisma.dealer.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        payables: {
          orderBy: { createdAt: 'desc' },
        },
        payments: {
          orderBy: { date: 'desc' },
          include: {
            paymentMethodAccount: {
              select: { id: true, name: true, type: true },
            },
          },
        },
      },
    });

    const normalized = dealers.map((d) => ({
      ...d,
      phone: d.mobile,
      mobile: d.mobile,
      totalPayable: d.totalBilled,
      totalPaid: d.totalPaid,
      gstin: d.gstNumber,
      payments: d.payments,
      payables: d.payables,
    }));

    res.json(normalized);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createDealer = async (req: AuthRequest, res: Response) => {
  try {
    const {
      name,
      companyName,
      contactPerson,
      collectorName,
      collectionDay,
      collectionDate,
      mobile,
      phone,
      email,
      address,
      gstNumber,
      gstin,
      paymentTerms,
      notes,
      initialPayableInvoice,
      initialPayableAmountRupees,
      dueDate,
    } = req.body;

    const resolvedMobile = mobile || phone;
    const resolvedCompany = companyName || name;
    const resolvedContact = contactPerson || collectorName || name;
    const resolvedCollector = collectorName || contactPerson || null;
    const resolvedGst = gstNumber || gstin;
    const file = req.file;

    if (!name || !resolvedMobile) {
      return res.status(400).json({ success: false, message: 'Dealer name and mobile number are required.' });
    }

    const initialPaise = initialPayableAmountRupees ? rupeesToPaise(initialPayableAmountRupees) : 0;
    const receiptUrl = file ? `/uploads/${file.filename}` : null;

    const dealer = await prisma.$transaction(async (tx) => {
      const newDealer = await tx.dealer.create({
        data: {
          name,
          companyName: resolvedCompany,
          collectorName: resolvedCollector,
          collectionDay: collectionDay || null,
          collectionDate: collectionDate ? new Date(collectionDate) : null,
          mobile: resolvedMobile,
          email: email || null,
          address: address || null,
          gstNumber: resolvedGst || null,
          paymentTerms: paymentTerms || null,
          notes: notes || null,
          totalBilled: initialPaise,
          totalPaid: 0,
          pendingBalance: initialPaise,
        },
      });

      if (initialPaise > 0) {
        const payable = await tx.payable.create({
          data: {
            dealerId: newDealer.id,
            invoiceNumber: initialPayableInvoice || `PUR-${Date.now().toString().slice(-4)}`,
            totalAmount: initialPaise,
            paidAmount: 0,
            pendingAmount: initialPaise,
            dueDate: dueDate ? new Date(dueDate) : null,
            status: 'PENDING',
            notes: 'Opening purchase payable balance',
            receiptUrl,
          },
        });

        if (file) {
          await tx.documentReceipt.create({
            data: {
              title: `Opening Bill: ${payable.invoiceNumber} (${resolvedCompany})`,
              category: 'PURCHASE_INVOICE',
              fileUrl: receiptUrl!,
              fileName: file.originalname,
              fileSize: file.size,
              mimeType: file.mimetype,
              referenceId: payable.id,
              notes: 'Opening purchase bill attached during supplier setup',
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          userEmail: req.user!.email,
          action: 'DEALER_CREATED',
          entityType: 'DEALER',
          entityId: newDealer.id,
          amount: initialPaise,
          details: JSON.stringify({ companyName, mobile }),
        },
      });

      return newDealer;
    });

    // Auto-sync reminder for collection visit day / date if balance is pending
    if (dealer.pendingBalance > 0 && (dealer.collectionDay || dealer.collectionDate)) {
      await syncDealerReminder(
        dealer.id,
        dealer.companyName || dealer.name,
        dealer.collectorName,
        dealer.collectionDay,
        dealer.collectionDate,
        dealer.pendingBalance
      );
    }

    broadcastEvent('dealer_updated', { dealerId: dealer.id });
    res.status(201).json({ success: true, dealer });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const createDealerPayable = async (req: AuthRequest, res: Response) => {
  try {
    const { dealerId } = req.params;
    const { invoiceNumber, totalAmountRupees, purchaseDate, dueDate, notes } = req.body;
    const file = req.file;

    const amountPaise = rupeesToPaise(totalAmountRupees);
    if (amountPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Purchase amount must be greater than zero.' });
    }

    const receiptUrl = (req as any).fileUrl || (file ? `/uploads/${file.filename}` : req.body.receiptUrl || null);

    const payable = await prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.findUnique({ where: { id: dealerId } });
      if (!dealer) throw new Error('Dealer not found');

      const invNo = invoiceNumber || `PUR-${Date.now().toString().slice(-4)}`;

      const newPayable = await tx.payable.create({
        data: {
          dealerId,
          invoiceNumber: invNo,
          purchaseDate: purchaseDate ? new Date(purchaseDate) : new Date(),
          totalAmount: amountPaise,
          paidAmount: 0,
          pendingAmount: amountPaise,
          dueDate: dueDate ? new Date(dueDate) : null,
          status: 'PENDING',
          notes: notes || null,
          receiptUrl,
        },
      });

      // If document file uploaded, also index in DocumentReceipt / Vault
      if (file) {
        await tx.documentReceipt.create({
          data: {
            title: `Supplier Bill: ${invNo} (${dealer.companyName || dealer.name})`,
            category: 'PURCHASE_INVOICE',
            fileUrl: receiptUrl!,
            fileName: file.originalname,
            fileSize: file.size,
            mimeType: file.mimetype,
            referenceId: newPayable.id,
            notes: notes || `Purchase bill uploaded for ${dealer.name}`,
          },
        });
      }

      await tx.dealer.update({
        where: { id: dealerId },
        data: {
          totalBilled: dealer.totalBilled + amountPaise,
          pendingBalance: dealer.pendingBalance + amountPaise,
        },
      });

      return newPayable;
    });

    // Auto-sync reminder now that a new bill increased the pending balance
    const refreshed = await prisma.dealer.findUnique({ where: { id: dealerId } });
    if (refreshed && refreshed.pendingBalance > 0 && (refreshed.collectionDay || refreshed.collectionDate)) {
      await syncDealerReminder(
        refreshed.id,
        refreshed.companyName || refreshed.name,
        refreshed.collectorName,
        refreshed.collectionDay,
        refreshed.collectionDate,
        refreshed.pendingBalance
      );
    }

    broadcastEvent('payable_created', { dealerId, payableId: payable.id });
    res.status(201).json({ success: true, payable });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

/**
 * Record payment to dealer (Atomic DB Transaction)
 */
export const payDealer = async (req: AuthRequest, res: Response) => {
  try {
    const { dealerId } = req.params;
    const {
      amountRupees,
      paymentMethod,
      paymentMode,
      paymentMethodAccountId,
      paymentAccountId,
      payableId,
      notes,
      paymentDate,
      idempotencyKey,
    } = req.body;
    const resolvedMethod = paymentMethod || paymentMode || 'BANK_TRANSFER';
    const resolvedAccountId = paymentMethodAccountId || paymentAccountId || null;
    const file = req.file;

    const payPaise = rupeesToPaise(amountRupees);
    if (payPaise <= 0) {
      return res.status(400).json({ success: false, message: 'Payment amount must be greater than zero.' });
    }

    const txDate = paymentDate ? new Date(paymentDate) : new Date();
    const receiptUrl = (req as any).fileUrl || (file ? `/uploads/${file.filename}` : req.body.receiptUrl || null);

    // Idempotency check
    if (idempotencyKey) {
      const existing = await prisma.payment.findUnique({ where: { idempotencyKey } });
      if (existing) {
        return res.json({ success: true, message: 'Payment already processed (idempotent)', payment: existing });
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.findUnique({ where: { id: dealerId } });
      if (!dealer) throw new Error('Dealer not found');

      // 1. Generate guaranteed unique receipt number
      const count = await tx.payment.count();
      let receiptNumber = `PAY-${String(count + 1001).padStart(5, '0')}`;
      let exists = await tx.payment.findUnique({ where: { receiptNumber } });
      let counter = count + 1002;
      while (exists) {
        receiptNumber = `PAY-${String(counter).padStart(5, '0')}`;
        exists = await tx.payment.findUnique({ where: { receiptNumber } });
        counter++;
      }

      // 2. Resolve target payable
      let targetPayableId = payableId;
      if (!targetPayableId) {
        const oldestPending = await tx.payable.findFirst({
          where: { dealerId, status: { in: ['PENDING', 'PARTIALLY_PAID', 'OVERDUE'] } },
          orderBy: { createdAt: 'asc' },
        });
        if (oldestPending) targetPayableId = oldestPending.id;
      }

      // 3. Create Payment record
      const payment = await tx.payment.create({
        data: {
          receiptNumber,
          date: txDate,
          type: 'DEALER_EXPENSE',
          amount: payPaise,
          paymentMethod: resolvedMethod,
          paymentMethodAccountId: resolvedAccountId,
          dealerId,
          payableId: targetPayableId || null,
          notes,
          receiptUrl,
          idempotencyKey: idempotencyKey || null,
          createdById: req.user!.id,
        },
      });

      // If receipt/voucher document uploaded, index in DocumentReceipt / Vault
      if (file) {
        await tx.documentReceipt.create({
          data: {
            title: `Payment Receipt: ${receiptNumber} (${dealer.companyName || dealer.name})`,
            category: 'DEALER_RECEIPT',
            fileUrl: receiptUrl!,
            fileName: file.originalname,
            fileSize: file.size,
            mimeType: file.mimetype,
            referenceId: payment.id,
            notes: notes || `Payment voucher/screenshot for ${dealer.name}`,
          },
        });
      }

      // 4. Create financial transaction
      const transaction = await tx.transaction.create({
        data: {
          date: txDate,
          type: 'PAYABLE_PAYMENT',
          category: 'Dealer Payment',
          amount: payPaise,
          paymentMethod: resolvedMethod,
          paymentMethodAccountId: resolvedAccountId,
          source: 'Shop Account',
          destination: dealer.companyName,
          reference: receiptNumber,
          description: `Paid to dealer ${dealer.companyName} (${dealer.name})${notes ? ` - ${notes}` : ''}`,
          paymentId: payment.id,
          createdById: req.user!.id,
        },
      });

      // 5. Update Dealer running balances
      const newPaid = dealer.totalPaid + payPaise;
      const newPending = Math.max(0, dealer.pendingBalance - payPaise);
      await tx.dealer.update({
        where: { id: dealerId },
        data: { totalPaid: newPaid, pendingBalance: newPending },
      });

      // 6. Update Payable if attached
      if (targetPayableId) {
        const p = await tx.payable.findUnique({ where: { id: targetPayableId } });
        if (p) {
          const pNewPaid = p.paidAmount + payPaise;
          const pNewPending = Math.max(0, p.pendingAmount - payPaise);
          const pStatus = pNewPending === 0 ? 'PAID' : 'PARTIALLY_PAID';

          await tx.payable.update({
            where: { id: targetPayableId },
            data: { paidAmount: pNewPaid, pendingAmount: pNewPending, status: pStatus },
          });
        }
      }

      // 7. Deduct from Payment Account balance
      if (resolvedAccountId) {
        await tx.paymentMethodAccount.update({
          where: { id: resolvedAccountId },
          data: { currentBalance: { decrement: payPaise } },
        });
      }

      // 8. Audit log
      await tx.auditLog.create({
        data: {
          userId: req.user!.id,
          userEmail: req.user!.email,
          action: 'PAYMENT_CREATED',
          entityType: 'PAYMENT',
          entityId: payment.id,
          amount: payPaise,
          transactionId: transaction.id,
          details: JSON.stringify({ dealer: dealer.companyName, receiptNumber, paymentMethod }),
        },
      });

      return { payment, transaction, receiptNumber, newPending: dealer.pendingBalance - payPaise, dealer };
    });

    // Auto-advance reminder: If balance still pending, schedule reminder for next week's visit
    // If balance is 0, reminder is automatically cleared!
    const refreshedDealer = await prisma.dealer.findUnique({ where: { id: dealerId } });
    if (refreshedDealer) {
      // If collectionDay is set, advance collectionDate to next week automatically
      let nextVisitDate = refreshedDealer.collectionDate;
      if (refreshedDealer.collectionDay) {
        nextVisitDate = getNextDayOfWeekDate(refreshedDealer.collectionDay);
        await prisma.dealer.update({
          where: { id: dealerId },
          data: { collectionDate: nextVisitDate },
        });
      }

      await syncDealerReminder(
        refreshedDealer.id,
        refreshedDealer.companyName || refreshedDealer.name,
        refreshedDealer.collectorName,
        refreshedDealer.collectionDay,
        nextVisitDate,
        refreshedDealer.pendingBalance
      );
    }

    broadcastEvent('payment_recorded', {
      type: 'DEALER_PAYMENT',
      amount: payPaise,
      receiptNumber: result.receiptNumber,
    });

    res.status(201).json({
      success: true,
      message: 'Dealer payment recorded successfully',
      data: result,
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateDealer = async (req: AuthRequest, res: Response) => {
  try {
    const { dealerId } = req.params;
    const {
      name,
      companyName,
      contactPerson,
      collectorName,
      collectionDay,
      collectionDate,
      mobile,
      phone,
      email,
      address,
      gstNumber,
      gstin,
      notes,
      pendingBalanceRupees,
    } = req.body;

    const existingDealer = await prisma.dealer.findUnique({ where: { id: dealerId } });
    if (!existingDealer) {
      return res.status(404).json({ success: false, message: 'Dealer not found' });
    }

    const resolvedMobile = mobile || phone || existingDealer.mobile;
    const resolvedCompany = companyName || name || existingDealer.companyName;
    const resolvedGst = gstNumber || gstin !== undefined ? (gstNumber || gstin) : existingDealer.gstNumber;
    const resolvedCollector = collectorName !== undefined ? collectorName : (contactPerson !== undefined ? contactPerson : existingDealer.collectorName);

    const updateData: any = {
      name: name || existingDealer.name,
      companyName: resolvedCompany,
      collectorName: resolvedCollector,
      collectionDay: collectionDay !== undefined ? collectionDay : existingDealer.collectionDay,
      collectionDate: collectionDate !== undefined ? (collectionDate ? new Date(collectionDate) : null) : existingDealer.collectionDate,
      mobile: resolvedMobile,
      email: email !== undefined ? email : existingDealer.email,
      address: address !== undefined ? address : existingDealer.address,
      gstNumber: resolvedGst || null,
      notes: notes !== undefined ? notes : existingDealer.notes,
    };

    // If owner/manager wants to directly correct/adjust the pending balance amount
    if (pendingBalanceRupees !== undefined && pendingBalanceRupees !== null) {
      const newPendingPaise = rupeesToPaise(pendingBalanceRupees);
      updateData.pendingBalance = newPendingPaise;
      updateData.totalBilled = existingDealer.totalPaid + newPendingPaise;

      // Also update the latest pending payable record if one exists, or create an adjustment payable
      const pendingPayable = await prisma.payable.findFirst({
        where: { dealerId, status: { in: ['PENDING', 'PARTIALLY_PAID'] } },
        orderBy: { createdAt: 'desc' },
      });

      if (pendingPayable) {
        await prisma.payable.update({
          where: { id: pendingPayable.id },
          data: {
            totalAmount: newPendingPaise,
            pendingAmount: newPendingPaise,
          },
        });
      }
    }

    const updated = await prisma.dealer.update({
      where: { id: dealerId },
      data: updateData,
    });

    // Auto-sync reminder whenever dealer visit day / date or pending balance is updated
    await syncDealerReminder(
      updated.id,
      updated.companyName || updated.name,
      updated.collectorName,
      updated.collectionDay,
      updated.collectionDate,
      updated.pendingBalance
    );

    broadcastEvent('dealer_updated', { dealerId: updated.id });
    res.json({ success: true, message: 'Dealer updated successfully', dealer: updated });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message || 'Failed to update dealer' });
  }
};

export const deleteDealer = async (req: AuthRequest, res: Response) => {
  try {
    const { dealerId } = req.params;
    const dealer = await prisma.dealer.findUnique({ where: { id: dealerId } });
    if (!dealer) {
      return res.status(404).json({ success: false, message: 'Dealer not found' });
    }

    // Cascade delete dealer records
    await prisma.$transaction(async (tx) => {
      await tx.payable.deleteMany({ where: { dealerId } });
      await tx.payment.deleteMany({ where: { dealerId } });
      await tx.dealer.delete({ where: { id: dealerId } });
    });

    broadcastEvent('dealer_updated', { dealerId });
    res.json({ success: true, message: `Dealer "${dealer.name}" deleted successfully` });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message || 'Failed to delete dealer' });
  }
};

