import { Router } from 'express';
import { authenticateToken, requireRoles } from '../middleware/auth.js';
import { uploadMiddleware } from '../middleware/upload.js';

// Controllers
import {
  login,
  logout,
  logoutAllDevices,
  getMe,
  register,
  validateAccessCode,
  getAllUsers,
  deleteUser,
} from '../controllers/authController.js';
import { getDashboardMetrics } from '../controllers/dashboardController.js';
import {
  getCustomers,
  createCustomer,
  createCustomerReceivable,
  recordCustomerPayment,
  updateCustomer,
  deleteCustomer,
} from '../controllers/customerController.js';
import {
  getDealers,
  createDealer,
  createDealerPayable,
  payDealer,
  updateDealer,
  deleteDealer,
} from '../controllers/dealerController.js';
import {
  getTransactions,
  createManualIncome,
  createExpense,
  voidTransaction,
  deleteTransaction,
} from '../controllers/transactionController.js';
import { getLoans, createLoan, payEmiInstallment, deleteLoan } from '../controllers/loanController.js';
import { getStaff, createStaff, updateStaff, deleteStaff, markAttendance, calculateAndPaySalary, payAdvanceSalary, getStaffAdvanceLogs, runAutoAttendanceCheck } from '../controllers/staffController.js';
import {
  getChitSchemes,
  getChitById,
  createChitScheme,
  updateChitScheme,
  deleteChitScheme,
  recordChitAuction,
  recordChitPrize,
  payChitInstallment,
  updateChitInstallment,
  revertChitPayment,
} from '../controllers/chitController.js';
import {
  getPaymentAccounts,
  updatePaymentAccountBalance,
  getInsurancePolicies,
  createInsurancePolicy,
  updateInsurancePolicy,
  catchUpPre2027InsurancePolicies,
  deleteInsurancePolicy,
  payInsurancePremium,
  getPersonalIncomes,
  createPersonalIncome,
  deletePersonalIncome,
  getReminders,
  createReminder,
  completeReminder,
  deleteReminder,
  uploadReceipt,
  getReceipts,
  deleteReceipt,
  getAuditLogs,
  getShopSettings,
  updateShopSettings,
} from '../controllers/miscController.js';
import { getCashFlowReport, getProfitLossReport } from '../controllers/reportController.js';
import { getDailySavings, upsertDailySavingsEntry } from '../controllers/dailySavingsController.js';
import {
  getSplittingSummary,
  recordSplittingEntry,
  deleteSplittingEntry,
  addFixedBill,
  deleteFixedBill,
} from '../controllers/splittingController.js';

const router = Router();

// ================= AUTH & PUBLIC ROUTES =================
router.get('/ping', (_req, res) => res.json({ success: true, pong: true, time: Date.now() }));
router.get('/cron/trigger-1230pm', async (_req, res) => {
  try {
    const { checkAndBroadcastDailySavingsReminder } = await import('../services/attendanceScheduler.js');
    await checkAndBroadcastDailySavingsReminder();
    res.json({ success: true, message: '12:30 PM Daily Savings Reminder triggered successfully' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});
router.get('/cron/trigger-930am', async (_req, res) => {
  try {
    const { executeAutoAbsentCheck } = await import('../services/attendanceScheduler.js');
    const count = await executeAutoAbsentCheck();
    res.json({ success: true, message: `9:30 AM Cutoff executed: ${count} staff auto-marked absent` });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});
router.post('/auth/login', login as any);
router.post('/auth/register', register as any);
router.post('/auth/validate-code', validateAccessCode as any);
router.post('/auth/logout', authenticateToken as any, logout as any);
router.post('/auth/logout-all', authenticateToken as any, logoutAllDevices as any);
router.get('/auth/me', authenticateToken as any, getMe as any);

// ================= PROTECTED CORE ROUTES =================
router.use(authenticateToken as any);

// Settings
router.get('/settings', getShopSettings as any);
router.put('/settings', requireRoles('OWNER'), updateShopSettings as any);

// Users Management (Owner Only)
router.get('/users', requireRoles('OWNER'), getAllUsers as any);
router.delete('/users/:userId', requireRoles('OWNER'), deleteUser as any);


// Payment Accounts
router.get('/payment-accounts', getPaymentAccounts as any);
router.put('/payment-accounts/:id/balance', requireRoles('OWNER'), updatePaymentAccountBalance as any);
router.patch('/payment-accounts/:id/balance', requireRoles('OWNER'), updatePaymentAccountBalance as any);

// 1. Dashboard
router.get('/dashboard', getDashboardMetrics as any);

// 2. Customers & Receivables
router.get('/customers', getCustomers as any);
router.post('/customers', createCustomer as any);
router.put('/customers/:customerId', updateCustomer as any);
router.delete('/customers/:customerId', requireRoles('OWNER'), deleteCustomer as any);
router.post('/customers/:customerId/receivables', uploadMiddleware.single('file'), createCustomerReceivable as any);
router.post('/customers/:customerId/pay', recordCustomerPayment as any);
router.post('/customers/:customerId/payment', recordCustomerPayment as any);

// 3. Dealers & Payables
router.get('/dealers', getDealers as any);
router.post('/dealers', uploadMiddleware.single('file'), createDealer as any);
router.put('/dealers/:dealerId', updateDealer as any);
router.delete('/dealers/:dealerId', requireRoles('OWNER'), deleteDealer as any);
router.post('/dealers/:dealerId/payables', uploadMiddleware.single('file'), createDealerPayable as any);
router.post('/dealers/:dealerId/pay', uploadMiddleware.single('file'), payDealer as any);
router.post('/dealers/:dealerId/payment', uploadMiddleware.single('file'), payDealer as any);

// 4. Money Flow & Transactions
router.get('/transactions', getTransactions as any);
router.post('/transactions/income', createManualIncome as any);
router.post('/transactions/expense', createExpense as any);
router.post('/expenses', createExpense as any);
router.post('/transactions/:id/void', requireRoles('OWNER', 'MANAGER'), voidTransaction as any);
router.delete('/transactions/:id', requireRoles('OWNER'), deleteTransaction as any);

// 5. Loans & EMIs
router.get('/loans', getLoans as any);
router.post('/loans', requireRoles('OWNER', 'MANAGER'), createLoan as any);
router.post('/loans/installments/:installmentId/pay', payEmiInstallment as any);
router.delete('/loans/:loanId', requireRoles('OWNER', 'MANAGER'), deleteLoan as any);

// 6. Staff, Attendance & Salaries
router.get('/staff', getStaff as any);
router.post('/staff', requireRoles('OWNER', 'MANAGER'), createStaff as any);
router.put('/staff/:id', requireRoles('OWNER', 'MANAGER'), updateStaff as any);
router.patch('/staff/:id', requireRoles('OWNER', 'MANAGER'), updateStaff as any);
router.delete('/staff/:id', requireRoles('OWNER', 'MANAGER'), deleteStaff as any);
router.post('/staff/attendance', markAttendance as any);
router.post('/attendance', markAttendance as any);
router.get('/staff/:staffId/salary/calculate', calculateAndPaySalary as any);
router.post('/staff/:staffId/salary/pay', requireRoles('OWNER', 'MANAGER'), calculateAndPaySalary as any);
router.post('/salary/pay', requireRoles('OWNER', 'MANAGER'), calculateAndPaySalary as any);
router.post('/staff/advance', requireRoles('OWNER', 'MANAGER'), payAdvanceSalary as any);
router.post('/staff/:staffId/advance', requireRoles('OWNER', 'MANAGER'), payAdvanceSalary as any);
router.get('/staff/advance/logs', requireRoles('OWNER', 'MANAGER'), getStaffAdvanceLogs as any);
router.get('/staff/:staffId/advance/logs', requireRoles('OWNER', 'MANAGER'), getStaffAdvanceLogs as any);
router.post('/staff/attendance-timer-check', requireRoles('OWNER', 'MANAGER'), runAutoAttendanceCheck as any);

// 7. Insurance & Reminders
router.get('/insurance', getInsurancePolicies as any);
router.post('/insurance/catchup-pre-2027', requireRoles('OWNER', 'MANAGER'), catchUpPre2027InsurancePolicies as any);
router.post('/insurance', requireRoles('OWNER', 'MANAGER'), createInsurancePolicy as any);
router.put('/insurance/:id', requireRoles('OWNER', 'MANAGER'), updateInsurancePolicy as any);
router.patch('/insurance/:id', requireRoles('OWNER', 'MANAGER'), updateInsurancePolicy as any);
router.delete('/insurance/:id', requireRoles('OWNER', 'MANAGER'), deleteInsurancePolicy as any);
router.post('/insurance/:id/pay', requireRoles('OWNER', 'MANAGER'), payInsurancePremium as any);
router.get('/reminders', getReminders as any);
router.post('/reminders', createReminder as any);
router.patch('/reminders/:id/complete', completeReminder as any);
router.delete('/reminders/:id', deleteReminder as any);

// 8. Chit Funds & Personal Income
router.get('/chits', getChitSchemes as any);
router.get('/chits/:chitId', getChitById as any);
router.post('/chits', requireRoles('OWNER', 'MANAGER'), createChitScheme as any);
router.put('/chits/:chitId', requireRoles('OWNER', 'MANAGER'), updateChitScheme as any);
router.patch('/chits/:chitId', requireRoles('OWNER', 'MANAGER'), updateChitScheme as any);
router.delete('/chits/:chitId', requireRoles('OWNER', 'MANAGER'), deleteChitScheme as any);
router.post('/chits/:chitId/auctions', requireRoles('OWNER', 'MANAGER'), recordChitAuction as any);
router.post('/chits/:chitId/prize', requireRoles('OWNER', 'MANAGER'), recordChitPrize as any);
router.post('/chits/:chitId/pay', uploadMiddleware.single('file'), payChitInstallment as any);
router.put('/chits/installments/:installmentId', requireRoles('OWNER', 'MANAGER'), updateChitInstallment as any);
router.delete('/chits/installments/:installmentId/payment', requireRoles('OWNER', 'MANAGER'), revertChitPayment as any);
router.get('/personal-income', getPersonalIncomes as any);
router.post('/personal-income', createPersonalIncome as any);
router.delete('/personal-income/:id', requireRoles('OWNER', 'MANAGER'), deletePersonalIncome as any);

// 9. Receipts & Documents
router.post('/documents/upload', uploadMiddleware.single('file'), uploadReceipt as any);
router.get('/documents', getReceipts as any);
router.delete('/documents/:id', requireRoles('OWNER', 'MANAGER'), deleteReceipt as any);
router.post('/receipts/upload', uploadMiddleware.single('file'), uploadReceipt as any);
router.get('/receipts', getReceipts as any);
router.delete('/receipts/:id', requireRoles('OWNER', 'MANAGER'), deleteReceipt as any);

// 9. Reports
router.get('/reports/cash-flow', getCashFlowReport as any);
router.get('/reports/profit-loss', getProfitLossReport as any);

// 10. Audit Logs
router.get('/audit-logs', requireRoles('OWNER'), getAuditLogs as any);

// 11. Daily Future Savings Calendar (₹3,000 Target)
router.get('/daily-savings', getDailySavings as any);
router.post('/daily-savings', requireRoles('OWNER', 'MANAGER'), upsertDailySavingsEntry as any);
router.put('/daily-savings', requireRoles('OWNER', 'MANAGER'), upsertDailySavingsEntry as any);

// 12. Smart Splitting & Reserve Buckets
router.get('/splitting/summary', getSplittingSummary as any);
router.post('/splitting/record', requireRoles('OWNER', 'MANAGER'), recordSplittingEntry as any);
router.delete('/splitting/:id', requireRoles('OWNER', 'MANAGER'), deleteSplittingEntry as any);
router.post('/splitting/fixed-bills', requireRoles('OWNER', 'MANAGER'), addFixedBill as any);
router.delete('/splitting/fixed-bills/:id', requireRoles('OWNER', 'MANAGER'), deleteFixedBill as any);

export default router;
