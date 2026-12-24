export type PageId = 'home' | 'reports' | 'inventory' | 'customers' | 'settings';

export type HomeFilter = 'all' | 'sale' | 'expense' | 'restock';

export type UserRole = 'admin' | 'manager' | 'staff';

export interface RolePermissions {
  canViewBalanceDissection: boolean;
  canRecordSales: boolean;
  canRecordRestock: boolean;
  canRecordExpense: boolean;
  canManageCreditLimits: boolean;
  canManageProducts: boolean;
  canViewReports: boolean;
  canManageSettings: boolean;
  canCancelTransactions: boolean;
}

export interface AppUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: RolePermissions;
  active: boolean;
  addedAt: string;
  passcodeHash?: string;
}

export interface GoogleLoginOptions {
  mode: 'existing' | 'new';
  spreadsheetInput?: string;
  newSheetTitle?: string;
  seedStarterData?: boolean;
  currencySymbol?: string;
  currencyCode?: string;
  calendarType?: 'gregorian' | 'ethiopian';
  adminPassword?: string;
}

export interface BankAccount {
  id: string;
  name: string;
  institution: string;
  type: 'bank' | 'cash' | 'mobile';
  accountNumberMasked: string;
  balance: number;
  updatedAt: string;
}

export type UnitType = 'Pack' | 'Box' | 'Piece' | 'Carton' | 'Set' | 'Kg' | 'Unit';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  unitType: UnitType;
  /** Number of individual items inside one pack (e.g. 12 comforters/pack, or 1 for single item) */
  unitsPerPack: number;
  /** Optional descriptive pack range e.g. "8-15 pcs/pack" */
  packSpec?: string;
  costPrice: number;
  sellPrice: number;
  stockQty: number;
  reorderLevel: number;
  updatedAt: string;
}

export type LoyaltyTier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum';

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  businessName?: string;
  creditLimit: number;
  creditBalance: number;
  loyaltyPoints: number;
  loyaltyTier: LoyaltyTier;
  totalSpent: number;
  orderCount: number;
  lastOrderDate: string;
  notes?: string;
}

export type TransactionType = 'sale' | 'restock' | 'expense' | 'credit_payment' | 'opening_balance';

export type PaymentMethod = 'cash' | 'bank' | 'credit';

export interface Transaction {
  id: string;
  timestamp: string; // ISO string
  dateISO: string; // YYYY-MM-DD
  type: TransactionType;
  productId?: string;
  productName?: string;
  quantity?: number;
  unitPrice?: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankAccountName?: string;
  customerId?: string;
  customerName?: string;
  expenseCategory?: string;
  notes: string;
  recordedBy: string;
  /** A voided transaction remains in the ledger for audit history but is excluded from totals. */
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
}

export interface StockMovement {
  id: string;
  timestamp: string;
  dateISO: string; // YYYY-MM-DD
  productId: string;
  productName: string;
  unitType: UnitType;
  unitsPerPack: number;
  direction: 'in' | 'out';
  quantity: number;
  reason: 'Sale' | 'Restock' | 'Adjustment' | 'Return';
  referenceId: string;
  recordedBy: string;
  voidedAt?: string;
}

export interface NotificationSettings {
  lowStockAlerts: boolean;
  creditLimitAlerts: boolean;
  dailySummaryEmail: boolean;
  customerPaymentReceipts: boolean;
  alertRecipientEmail: string;
}

export interface StoreSettings {
  businessName: string;
  currencySymbol: string;
  currencyCode: string;
  calendarType?: 'gregorian' | 'ethiopian';
  autoSyncIntervalSec: number;
  defaultLowStockThreshold: number;
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  notifications: NotificationSettings;
}

export interface EmailLogItem {
  id: string;
  sentAt: string;
  to: string;
  subject: string;
  trigger: string;
  status: 'sent' | 'queued';
}

export interface StoreState {
  products: Product[];
  transactions: Transaction[];
  customers: Customer[];
  bankAccounts: BankAccount[];
  stockMovements: StockMovement[];
  users: AppUser[];
  settings: StoreSettings;
  emailLogs: EmailLogItem[];
}

export interface ConfirmPromptState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  details?: string[];
  onConfirm: () => Promise<void> | void;
}
