import type {
  BankAccount,
  Customer,
  HomeFilter,
  LoyaltyTier,
  Product,
  RolePermissions,
  StockMovement,
  StoreState,
  Transaction,
  UserRole,
} from '../types';

export function getTodayISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDateForCalendar(dateISO: string): string {
  if (!dateISO) return dateISO;
  try {
    let useEthiopianCalendar = false;
    if (typeof localStorage !== 'undefined') {
      const baseKey = 'daybook_store_state_v1';
      // The global preference is authoritative for display formatting.
      // Older builds could update the global cache while leaving the active
      // spreadsheet cache unchanged; preferring that stale sheet cache made
      // the selector say Ethiopian while dates stayed Gregorian.
      const globalRaw = localStorage.getItem(baseKey);
      const activeSheetId = localStorage.getItem('daybook_active_sheet_id_v1');
      const sheetRaw = activeSheetId
        ? localStorage.getItem(`${baseKey}_${activeSheetId}`)
        : null;
      const raw = globalRaw || sheetRaw;
      if (raw) {
        const parsed = JSON.parse(raw);
        useEthiopianCalendar = parsed?.settings?.calendarType === 'ethiopian';
      }
    }

    // dateISO is deliberately kept Gregorian in storage for reliable sorting,
    // filtering, reports and Google Sheets sync. Only its display is converted.
    const date = new Date(`${dateISO.slice(0, 10)}T12:00:00`);
    if (Number.isNaN(date.getTime())) return dateISO;

    if (useEthiopianCalendar) {
      // Intl's Ethiopic calendar implementation performs the actual calendar
      // conversion, including the 13th month and leap-year rules. Use Latin
      // digits and month names (Meskerem, Tikimt, Hidar, ...).
      const parts = new Intl.DateTimeFormat('en-u-ca-ethiopic-nu-latn', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).formatToParts(date);
      const part = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((item) => item.type === type)?.value || '';
      return `${part('day')} ${part('month')} ${part('year')}`.trim();
    }

    return new Intl.DateTimeFormat('en-GB-u-ca-gregory', {
      day: '2-digit', month: 'short', year: 'numeric',
    }).format(date);
  } catch {
    return dateISO;
  }
}

export function getCurrentMonthISO(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function normalizeDateISO(rawDate?: string | number | null, fallbackTimestamp?: string): string {
  const str = String(rawDate ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    return str.slice(0, 10);
  }
  const slashYMD = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (slashYMD) {
    return `${slashYMD[1]}-${slashYMD[2].padStart(2, '0')}-${slashYMD[3].padStart(2, '0')}`;
  }
  const slashMDY = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (slashMDY) {
    const first = Number(slashMDY[1]);
    const second = Number(slashMDY[2]);
    const year = slashMDY[3];
    // Treat as MM/DD/YYYY unless first > 12 (DD/MM/YYYY)
    const month = first > 12 ? second : first;
    const day = first > 12 ? first : second;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  if (/^\d{5}$/.test(str)) {
    // Google Sheets / Excel serial date number (epoch 1899-12-30 UTC)
    const serial = Number(str);
    const utcMs = Date.UTC(1899, 11, 30) + serial * 86400000;
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  if (fallbackTimestamp) {
    const parsed = new Date(fallbackTimestamp);
    if (!Number.isNaN(parsed.getTime())) {
      return getTodayISO(parsed);
    }
  }
  return str;
}

export interface CurrencyOption {
  code: string;
  symbol: string;
  label: string;
}

export const CURRENCY_OPTIONS: CurrencyOption[] = [
  { code: 'ETB', symbol: 'ETB ', label: 'ETB (Birr)' },
  { code: 'USD', symbol: '$', label: '$ (USD)' },
  { code: 'EUR', symbol: '€', label: '€ (EUR)' },
  { code: 'GBP', symbol: '£', label: '£ (GBP)' },
  { code: 'KES', symbol: 'KES ', label: 'KES (Shilling)' },
  { code: 'AED', symbol: 'AED ', label: 'AED (Dirham)' },
];

export function resolveCurrencyOption(symbolOrCode: string): CurrencyOption {
  return (
    CURRENCY_OPTIONS.find(
      (c) => c.symbol === symbolOrCode || c.code === symbolOrCode
    ) || CURRENCY_OPTIONS[0]
  );
}

export function formatCurrency(amount: number, symbol: string = 'ETB '): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function formatShortTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function calculateTotalBalance(accounts: BankAccount[]): number {
  return accounts.reduce((sum, acc) => sum + Number(acc.balance || 0), 0);
}

export function calculateTotalIndividualPieces(product: Product): number {
  return Math.max(0, product.stockQty) * Math.max(1, product.unitsPerPack || 1);
}

export function getStockStatus(product: Product): 'out' | 'low' | 'healthy' {
  if (product.stockQty <= 0) return 'out';
  if (product.stockQty <= product.reorderLevel) return 'low';
  return 'healthy';
}

export function calculateLoyaltyTier(points: number): LoyaltyTier {
  if (points >= 2500) return 'Platinum';
  if (points >= 1000) return 'Gold';
  if (points >= 350) return 'Silver';
  return 'Bronze';
}

export function calculatePointsEarned(amount: number): number {
  if (amount <= 0) return 0;
  return Math.floor(amount / 25);
}

export interface TransactionCancellationResult {
  state?: StoreState;
  error?: string;
}

/**
 * Apply a cancellation as an auditable void. The original transaction remains
 * in the ledger; the function reverses its stock, cash/bank, customer credit,
 * spend, order-count and loyalty effects where those effects can be reversed
 * safely. No mutation is performed on the supplied state.
 */
export function cancelTransactionInState(
  state: StoreState,
  transactionId: string,
  cancelledBy: string,
  cancelledAt: string
): TransactionCancellationResult {
  const transaction = state.transactions.find((item) => item.id === transactionId);
  if (!transaction) return { error: 'The selected transaction could not be found.' };
  if (transaction.voidedAt) return { error: 'This transaction has already been cancelled.' };

  const affectsCredit = transaction.customerId && (
    (transaction.type === 'sale' && transaction.paymentMethod === 'credit') ||
    transaction.type === 'opening_balance'
  );
  if (affectsCredit) {
    const laterPayments = state.transactions.filter((item) =>
      !item.voidedAt && item.type === 'credit_payment' &&
      item.customerId === transaction.customerId &&
      new Date(item.timestamp).getTime() > new Date(transaction.timestamp).getTime()
    );
    if (laterPayments.length > 0) {
      return { error: 'Cancel the customer’s later credit payments first, then cancel this credit sale/opening balance.' };
    }
  }

  let products = state.products;
  let customers = state.customers;
  let bankAccounts = state.bankAccounts;
  let stockMovements = state.stockMovements;

  if ((transaction.type === 'sale' || transaction.type === 'restock') && transaction.productId && (transaction.quantity || 0) > 0) {
    const product = state.products.find((item) => item.id === transaction.productId);
    if (product) {
      const stockDelta = transaction.type === 'sale'
        ? Number(transaction.quantity || 0)
        : -Number(transaction.quantity || 0);
      const revisedStock = product.stockQty + stockDelta;
      if (revisedStock < 0) {
        return { error: `Cannot cancel this restock because ${product.name} no longer has enough stock. Record a stock adjustment or resolve later sales first.` };
      }
      products = state.products.map((item) => item.id === product.id
        ? { ...item, stockQty: revisedStock, updatedAt: cancelledAt }
        : item);
    }
    stockMovements = state.stockMovements.map((movement) => movement.referenceId === transaction.id
      ? { ...movement, voidedAt: cancelledAt }
      : movement);
  }

  if (transaction.bankAccountId && transaction.paymentMethod !== 'credit' && transaction.type !== 'opening_balance') {
    const originalCashDelta = transaction.type === 'sale' || transaction.type === 'credit_payment'
      ? transaction.totalAmount
      : -transaction.totalAmount;
    bankAccounts = state.bankAccounts.map((account) => account.id === transaction.bankAccountId
      ? { ...account, balance: Math.round((account.balance - originalCashDelta) * 100) / 100, updatedAt: cancelledAt }
      : account);
  }

  if (transaction.customerId) {
    const customer = state.customers.find((item) => item.id === transaction.customerId);
    if (customer) {
      let creditDelta = 0;
      let spentDelta = 0;
      let orderDelta = 0;
      let pointsDelta = 0;
      if (transaction.type === 'sale') {
        spentDelta = -transaction.totalAmount;
        orderDelta = -1;
        pointsDelta = -calculatePointsEarned(transaction.totalAmount);
        if (transaction.paymentMethod === 'credit') creditDelta = -transaction.totalAmount;
      } else if (transaction.type === 'credit_payment') {
        creditDelta = transaction.totalAmount;
      } else if (transaction.type === 'opening_balance') {
        creditDelta = -transaction.totalAmount;
      }
      const revisedCredit = Math.round((customer.creditBalance + creditDelta) * 100) / 100;
      if (revisedCredit < 0) {
        return { error: 'Cannot cancel this transaction because the customer has already repaid some or all of this debt. Cancel the later repayments first.' };
      }
      const revisedPoints = Math.max(0, customer.loyaltyPoints + pointsDelta);
      customers = state.customers.map((item) => item.id === customer.id
        ? {
            ...item,
            creditBalance: revisedCredit,
            totalSpent: Math.max(0, Math.round((item.totalSpent + spentDelta) * 100) / 100),
            orderCount: Math.max(0, item.orderCount + orderDelta),
            loyaltyPoints: revisedPoints,
            loyaltyTier: calculateLoyaltyTier(revisedPoints),
          }
        : item);
    }
  }

  const transactions = state.transactions.map((item) => item.id === transaction.id
    ? {
        ...item,
        voidedAt: cancelledAt,
        voidedBy: cancelledBy,
        voidReason: 'Cancelled from DayBook transaction history.',
      }
    : item);

  // A cancelled sale must not remain the customer's last-order date.
  if (transaction.type === 'sale' && transaction.customerId) {
    const lastRemainingSale = transactions
      .filter((item) => !item.voidedAt && item.type === 'sale' && item.customerId === transaction.customerId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];
    customers = customers.map((item) => item.id === transaction.customerId
      ? { ...item, lastOrderDate: lastRemainingSale?.dateISO || '' }
      : item);
  }

  return {
    state: {
      ...state,
      products,
      customers,
      bankAccounts,
      stockMovements,
      transactions,
    },
  };
}

export function canIssueCredit(
  customer: Customer,
  requestedAmount: number
): { allowed: boolean; remaining: number; projectedBalance: number; reason?: string } {
  const projectedBalance = customer.creditBalance + requestedAmount;
  const remaining = customer.creditLimit - customer.creditBalance;
  if (requestedAmount <= 0) {
    return { allowed: false, remaining, projectedBalance, reason: 'Amount must be greater than zero.' };
  }
  if (projectedBalance > customer.creditLimit) {
    return {
      allowed: false,
      remaining,
      projectedBalance,
      reason: `Exceeds ${customer.name}'s credit limit (${customer.creditLimit.toFixed(2)}). Available credit: ${Math.max(0, remaining).toFixed(2)}.`,
    };
  }
  return { allowed: true, remaining: customer.creditLimit - projectedBalance, projectedBalance };
}

export function filterHomeTransactions(
  transactions: Transaction[],
  todayISO: string,
  filter: HomeFilter
): Transaction[] {
  const todayList = transactions
    // Keep cancelled entries visible in the activity ledger for audit history.
    // Financial summaries separately ignore voided records.
    .filter((tx) => tx.dateISO === todayISO)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  if (filter === 'all') return todayList;
  if (filter === 'sale') return todayList.filter((tx) => tx.type === 'sale');
  if (filter === 'expense') return todayList.filter((tx) => tx.type === 'expense');
  if (filter === 'restock') return todayList.filter((tx) => tx.type === 'restock');
  return todayList;
}

export interface TodaySummary {
  salesTotal: number;
  cashAndBankSales: number;
  creditIssued: number;
  creditCollected: number;
  expensesTotal: number;
  restockSpend: number;
  netCashflow: number;
  transactionCount: number;
}

export function computeTodaySummary(transactions: Transaction[], todayISO: string): TodaySummary {
  const todayTx = transactions.filter((tx) => !tx.voidedAt && tx.dateISO === todayISO);
  let salesTotal = 0;
  let cashAndBankSales = 0;
  let creditIssued = 0;
  let creditCollected = 0;
  let expensesTotal = 0;
  let restockSpend = 0;

  for (const tx of todayTx) {
    if (tx.type === 'sale') {
      if (tx.paymentMethod === 'credit') {
        creditIssued += tx.totalAmount;
      } else {
        cashAndBankSales += tx.totalAmount;
      }
    } else if (tx.type === 'credit_payment') {
      creditCollected += tx.totalAmount;
    } else if (tx.type === 'expense') {
      expensesTotal += tx.totalAmount;
    } else if (tx.type === 'restock') {
      restockSpend += tx.totalAmount;
    }
  }

  salesTotal = cashAndBankSales + creditIssued;

  return {
    salesTotal,
    cashAndBankSales,
    creditIssued,
    creditCollected,
    expensesTotal,
    restockSpend,
    netCashflow: cashAndBankSales + creditCollected - expensesTotal - restockSpend,
    transactionCount: todayTx.length,
  };
}

export type ReportPeriodMode = 'day' | 'month' | 'range';

export function filterTransactionsByPeriod(
  transactions: Transaction[],
  mode: ReportPeriodMode,
  selectedDay: string,
  selectedMonth: string,
  rangeStart?: string,
  rangeEnd?: string
): Transaction[] {
  return transactions.filter((tx) => {
    if (tx.voidedAt) return false;
    if (mode === 'day') return tx.dateISO === selectedDay;
    if (mode === 'month') return tx.dateISO.startsWith(selectedMonth);
    if (mode === 'range') {
      if (rangeStart && tx.dateISO < rangeStart) return false;
      if (rangeEnd && tx.dateISO > rangeEnd) return false;
      return true;
    }
    return true;
  });
}

export interface ProductSalesAggregate {
  productId: string;
  productName: string;
  unitsSold: number;
  revenue: number;
  orderCount: number;
}

export function getTopSellingProducts(transactions: Transaction[]): ProductSalesAggregate[] {
  const map = new Map<string, ProductSalesAggregate>();
  for (const tx of transactions) {
    if (tx.voidedAt || tx.type !== 'sale' || !tx.productId || !tx.productName) continue;
    const prev = map.get(tx.productId) || {
      productId: tx.productId,
      productName: tx.productName,
      unitsSold: 0,
      revenue: 0,
      orderCount: 0,
    };
    prev.unitsSold += tx.quantity || 0;
    prev.revenue += tx.totalAmount;
    prev.orderCount += 1;
    map.set(tx.productId, prev);
  }
  return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
}

export interface CustomerPurchaseAggregate {
  customerId: string;
  customerName: string;
  totalBought: number;
  creditTaken: number;
  orderCount: number;
}

export function getTopCustomers(transactions: Transaction[]): CustomerPurchaseAggregate[] {
  const map = new Map<string, CustomerPurchaseAggregate>();
  for (const tx of transactions) {
    if (tx.voidedAt || tx.type !== 'sale' || !tx.customerId || !tx.customerName) continue;
    const prev = map.get(tx.customerId) || {
      customerId: tx.customerId,
      customerName: tx.customerName,
      totalBought: 0,
      creditTaken: 0,
      orderCount: 0,
    };
    prev.totalBought += tx.totalAmount;
    if (tx.paymentMethod === 'credit') {
      prev.creditTaken += tx.totalAmount;
    }
    prev.orderCount += 1;
    map.set(tx.customerId, prev);
  }
  return Array.from(map.values()).sort((a, b) => b.totalBought - a.totalBought);
}

export interface DailySeriesPoint {
  dateISO: string;
  label: string;
  sales: number;
  creditSales: number;
  expenses: number;
}

export function getDailySeries(transactions: Transaction[]): DailySeriesPoint[] {
  const map = new Map<string, DailySeriesPoint>();
  for (const tx of transactions) {
    if (tx.voidedAt || tx.type === 'opening_balance') continue;
    const existing = map.get(tx.dateISO) || {
      dateISO: tx.dateISO,
      label: formatDateForCalendar(tx.dateISO),
      sales: 0,
      creditSales: 0,
      expenses: 0,
    };
    if (tx.type === 'sale') {
      existing.sales += tx.totalAmount;
      if (tx.paymentMethod === 'credit') {
        existing.creditSales += tx.totalAmount;
      }
    } else if (tx.type === 'expense') {
      existing.expenses += tx.totalAmount;
    }
    map.set(tx.dateISO, existing);
  }
  return Array.from(map.values()).sort((a, b) => a.dateISO.localeCompare(b.dateISO));
}

export interface ProductConcentrationSlice {
  productId: string;
  name: string;
  category: string;
  stockQty: number;
  stockValue: number;
  percentage: number;
  color: string;
}

const SLICE_PALETTE = [
  '#0f766e',
  '#1d4ed8',
  '#0369a1',
  '#b45309',
  '#4f46e5',
  '#334155',
  '#059669',
  '#9333ea',
];

export function getProductConcentration(
  products: Product[],
  mode: 'quantity' | 'value' = 'quantity'
): ProductConcentrationSlice[] {
  const total = products.reduce((sum, p) => {
    const metric = mode === 'value' ? p.stockQty * p.sellPrice : p.stockQty;
    return sum + Math.max(0, metric);
  }, 0);

  if (total === 0) return [];

  return products
    .map((p, index) => {
      const metric = mode === 'value' ? p.stockQty * p.sellPrice : p.stockQty;
      return {
        productId: p.id,
        name: p.name,
        category: p.category,
        stockQty: p.stockQty,
        stockValue: p.stockQty * p.sellPrice,
        percentage: Math.round((Math.max(0, metric) / total) * 1000) / 10,
        color: SLICE_PALETTE[index % SLICE_PALETTE.length],
      };
    })
    .filter((s) => s.percentage > 0)
    .sort((a, b) => b.percentage - a.percentage);
}

export function filterStockMovementsByDay(
  movements: StockMovement[],
  selectedDay: string | null,
  direction: 'all' | 'in' | 'out' = 'all'
): StockMovement[] {
  return movements
    .filter((m) => {
      if (m.voidedAt) return false;
      if (selectedDay && m.dateISO !== selectedDay) return false;
      if (direction !== 'all' && m.direction !== direction) return false;
      return true;
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

export function getCustomerMonthlyTrends(
  transactions: Transaction[],
  customerId: string
): Array<{ month: string; total: number; credit: number }> {
  const map = new Map<string, { month: string; total: number; credit: number }>();
  for (const tx of transactions) {
    if (tx.voidedAt || tx.customerId !== customerId || tx.type !== 'sale') continue;
    const month = tx.dateISO.slice(0, 7);
    const prev = map.get(month) || { month, total: 0, credit: 0 };
    prev.total += tx.totalAmount;
    if (tx.paymentMethod === 'credit') {
      prev.credit += tx.totalAmount;
    }
    map.set(month, prev);
  }
  return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
}

export function normalizeUserRole(role: unknown): UserRole {
  return role === 'admin' || role === 'manager' ? role : 'staff';
}

export function normalizeRolePermissions(role: UserRole, candidate: unknown): RolePermissions {
  const permissions = getDefaultPermissionsForRole(role);
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return permissions;
  const source = candidate as Record<string, unknown>;
  for (const key of Object.keys(permissions) as Array<keyof RolePermissions>) {
    if (typeof source[key] === 'boolean') permissions[key] = source[key] as boolean;
  }
  return permissions;
}

export function getDefaultPermissionsForRole(role: UserRole): RolePermissions {
  if (role === 'admin') {
    return {
      canViewBalanceDissection: true,
      canRecordSales: true,
      canRecordRestock: true,
      canRecordExpense: true,
      canManageCreditLimits: true,
      canManageProducts: true,
      canViewReports: true,
      canManageSettings: true,
      canCancelTransactions: true,
    };
  }
  if (role === 'manager') {
    return {
      canViewBalanceDissection: true,
      canRecordSales: true,
      canRecordRestock: true,
      canRecordExpense: true,
      canManageCreditLimits: true,
      canManageProducts: true,
      canViewReports: true,
      canManageSettings: false,
      canCancelTransactions: true,
    };
  }
  return {
    canViewBalanceDissection: false,
    canRecordSales: true,
    canRecordRestock: true,
    canRecordExpense: true,
    canManageCreditLimits: false,
    canManageProducts: true,
    canViewReports: false,
    canManageSettings: false,
    canCancelTransactions: false,
  };
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

export function hashPasscode(raw: string): string {
  const input = raw.trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `dbk_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Modern password hashing for locally stored workspace unlock credentials.
 * This improves resistance to offline guessing, but remains a client-side lock,
 * not server-enforced authentication (see SECURITY-AUDIT.md).
 */
export async function hashPasscodeSecure(raw: string): Promise<string> {
  const input = raw.trim();
  if (input.length < 4) throw new Error('Passwords must contain at least 4 characters.');
  if (!globalThis.crypto?.subtle) throw new Error('Secure password hashing is unavailable in this browser. Use HTTPS or localhost.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(input), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 310_000, hash: 'SHA-256' },
    key,
    256
  );
  const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  return `pbkdf2$sha256$310000$${toBase64(salt)}$${toBase64(new Uint8Array(bits))}`;
}

export async function verifyPasscodeHash(raw: string, stored: string): Promise<boolean> {
  const input = raw.trim();
  if (!input || !stored) return false;
  if (!stored.startsWith('pbkdf2$')) return stored === hashPasscode(input); // legacy migration path
  try {
    const [, algorithm, iterationText, saltText, expectedText] = stored.split('$');
    if (algorithm !== 'sha256') return false;
    const iterations = Number(iterationText);
    if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) return false;
    const decode = (value: string) => Uint8Array.from(atob(value), (ch) => ch.charCodeAt(0));
    const salt = decode(saltText);
    const expected = decode(expectedText);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(input), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      expected.length * 8
    );
    const actual = new Uint8Array(bits);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

export async function verifyUserPasscodeSecure(
  users: Array<{ email: string; name: string; active: boolean; passcodeHash?: string }>,
  identifier: string,
  passcode: string
): Promise<{ index: number; error?: string; needsRehash?: boolean }> {
  const idLower = identifier.trim().toLowerCase();
  const rawPass = passcode.trim();
  if (!idLower || !rawPass) return { index: -1, error: 'Enter both your email (or name) and store password.' };
  const idx = users.findIndex((u) => u.email.toLowerCase() === idLower || u.name.trim().toLowerCase() === idLower);
  if (idx === -1) return { index: -1, error: 'No matching store account was found.' };
  const user = users[idx];
  if (!user.active) return { index: -1, error: 'This store account is currently deactivated.' };
  if (!user.passcodeHash) return { index: -1, error: 'No local password is set for this account. Sign in with Google or ask Admin to set a password.' };
  const valid = await verifyPasscodeHash(rawPass, user.passcodeHash);
  if (!valid) return { index: -1, error: 'Incorrect password. Please check your password and try again.' };
  return { index: idx, needsRehash: !user.passcodeHash.startsWith('pbkdf2$') };
}

export function verifyUserPasscode(
  users: Array<{ email: string; name: string; active: boolean; passcodeHash?: string }>,
  identifier: string,
  passcode: string
): { index: number; error?: string } {
  const idLower = identifier.trim().toLowerCase();
  const rawPass = passcode.trim();
  if (!idLower || !rawPass) {
    return { index: -1, error: 'Enter both your email (or name) and store password.' };
  }
  const idx = users.findIndex(
    (u) =>
      u.email.toLowerCase() === idLower ||
      u.name.trim().toLowerCase() === idLower
  );
  if (idx === -1) {
    return { index: -1, error: 'No matching store account was found.' };
  }
  const user = users[idx];
  if (!user.active) {
    return { index: -1, error: 'This store account is currently deactivated.' };
  }
  if (!user.passcodeHash) {
    return {
      index: -1,
      error: 'No local password is set for this account. Sign in with Google or ask Admin to set a password.',
    };
  }
  if (user.passcodeHash !== hashPasscode(rawPass)) {
    return { index: -1, error: 'Incorrect password. Please check your password and try again.' };
  }
  return { index: idx };
}

export function resolveRestoredUser<
  T extends { id: string; email: string; active: boolean }
>(users: T[], savedUserIdOrEmail: string | null | undefined): T | null {
  if (!savedUserIdOrEmail) return null;
  const target = savedUserIdOrEmail.trim().toLowerCase();
  if (!target) return null;
  const found = users.find(
    (u) => u.active && (u.id.toLowerCase() === target || u.email.toLowerCase() === target)
  );
  return found || null;
}

