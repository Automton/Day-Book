import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Building2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Eye,
  EyeOff,
  Landmark,
  PackagePlus,
  Plus,
  Receipt,
  Smartphone,
  Trash2,
  TrendingUp,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  HomeFilter,
  RolePermissions,
  Transaction,
  TransactionType,
} from '../types';
import {
  CURRENCY_OPTIONS,
  calculateTotalBalance,
  computeTodaySummary,
  filterHomeTransactions,
  formatCurrency,
  formatDateForCalendar,
  formatShortTime,
  resolveCurrencyOption,
} from '../utils/ledger';

interface HomeViewProps {
  todayISO: string;
  bankAccounts: BankAccount[];
  transactions: Transaction[];
  currencySymbol: string;
  permissions: RolePermissions;
  onOpenAction: (type: TransactionType) => void;
  canCancelTransactions: boolean;
  onCancelTransaction: (transaction: Transaction) => void;
  onAddBankAccount: (acc: Omit<BankAccount, 'id' | 'updatedAt'>) => void;
  onRemoveBankAccount: (acc: BankAccount) => void;
  onChangeCurrency?: (symbol: string, code: string) => void;
  onOpenAddProduct?: () => void;
  onOpenAddCustomer?: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  todayISO,
  bankAccounts,
  transactions,
  currencySymbol,
  permissions,
  onOpenAction,
  canCancelTransactions,
  onCancelTransaction,
  onAddBankAccount,
  onRemoveBankAccount,
  onChangeCurrency,
  onOpenAddProduct,
  onOpenAddCustomer,
}) => {
  const [balanceHidden, setBalanceHidden] = useState(false);
  const [dissected, setDissected] = useState(false);
  const [activeFilter, setActiveFilter] = useState<HomeFilter>('all');
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  // Add Bank Account modal state directly on Home
  const [addBankOpen, setAddBankOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accInstitution, setAccInstitution] = useState('');
  const [accType, setAccType] = useState<'bank' | 'mobile' | 'cash'>('bank');
  const [accMask, setAccMask] = useState('');
  const [accBalance, setAccBalance] = useState('0');

  const totalBalance = calculateTotalBalance(bankAccounts);
  const todaySummary = computeTodaySummary(transactions, todayISO);
  const visibleTransactions = filterHomeTransactions(transactions, todayISO, activeFilter);

  const maskValue = (val: number) =>
    balanceHidden ? '••••••••' : formatCurrency(val, currencySymbol);

  const handleToggleDissect = () => {
    if (!permissions.canViewBalanceDissection) return;
    setDissected((prev) => !prev);
  };

  const handleSaveBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    onAddBankAccount({
      name: accName.trim(),
      institution: accInstitution.trim() || 'Bank',
      type: accType,
      accountNumberMasked: accMask.trim() || 'New',
      balance: Number(accBalance) || 0,
    });
    setAccName('');
    setAccInstitution('');
    setAccMask('');
    setAccBalance('0');
    setAddBankOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Treasury Balance Card — Deep Midnight Slate & Emerald Character */}
      <section
        aria-label="Account Balance Overview"
        className="overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 text-white shadow-sm"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-200/80">
              <span>Total Liquid Balance</span>
              <span aria-hidden="true">·</span>
              <span>
                {bankAccounts.length} {bankAccounts.length === 1 ? 'account' : 'accounts'}
              </span>
            </div>

            {permissions.canManageSettings && onChangeCurrency && (
              <select
                aria-label="Store currency"
                value={resolveCurrencyOption(currencySymbol).symbol}
                onChange={(e) => {
                  const chosen = resolveCurrencyOption(e.target.value);
                  onChangeCurrency(chosen.symbol, chosen.code);
                }}
                className="min-h-[36px] rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-teal-100 transition-colors hover:bg-white/20 focus:outline-none [&>option]:bg-slate-900 [&>option]:text-white"
              >
                {CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.symbol}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={handleToggleDissect}
              disabled={!permissions.canViewBalanceDissection}
              aria-expanded={dissected}
              className="group flex flex-wrap items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 disabled:cursor-default sm:gap-3"
              title={
                permissions.canViewBalanceDissection
                  ? 'Tap to dissect balance across bank accounts'
                  : 'Balance breakdown restricted for Staff role'
              }
            >
              <span
                data-testid="total-balance-value"
                className="font-mono text-3xl font-semibold tracking-tight text-white tabular-nums sm:text-4xl"
              >
                {permissions.canViewBalanceDissection ? maskValue(totalBalance) : 'Restricted'}
              </span>
              {permissions.canViewBalanceDissection && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-teal-100 transition-colors group-hover:bg-white/20 whitespace-nowrap">
                  {dissected ? 'Hide breakdown' : 'Dissect accounts'}
                  {dissected ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>
              )}
            </button>

            <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:gap-2.5">
              {permissions.canViewBalanceDissection && (
                <button
                  type="button"
                  onClick={() => setBalanceHidden((h) => !h)}
                  aria-label={balanceHidden ? 'Show balance' : 'Hide balance'}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/20 whitespace-nowrap sm:flex-initial"
                >
                  {balanceHidden ? (
                    <>
                      <Eye className="h-4 w-4 text-teal-200" aria-hidden="true" />
                      Show Balance
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-4 w-4 text-teal-200" aria-hidden="true" />
                      Hide Balance
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={!permissions.canRecordSales}
                onClick={() => onOpenAction('sale')}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-teal-300 disabled:opacity-50 whitespace-nowrap sm:flex-initial"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New Sale
              </button>
            </div>
          </div>
        </div>

        {/* Dissected Bank Account Breakdown + Add / Remove Bank Account */}
        {dissected && permissions.canViewBalanceDissection && (
          <div
            data-testid="bank-dissection-panel"
            className="border-t border-white/10 bg-slate-950/40 px-6 py-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-teal-100">
                Where your money is kept ({bankAccounts.length} accounts)
              </span>
              <div className="flex items-center gap-3">
                <span className="font-mono text-slate-300 tabular-nums">
                  Combined: {maskValue(totalBalance)}
                </span>
                {permissions.canManageSettings && (
                  <button
                    type="button"
                    onClick={() => setAddBankOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-400/40 bg-teal-500/20 px-2.5 py-1 text-xs font-semibold text-teal-200 transition-colors hover:bg-teal-500/30 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add Account
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {bankAccounts.map((acc) => {
                const share =
                  totalBalance > 0 ? Math.round((acc.balance / totalBalance) * 100) : 0;
                return (
                  <div key={acc.id} className="rounded-xl bg-white/[0.07] p-3.5 transition-colors hover:bg-white/[0.11]">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium">
                        {acc.type === 'bank' ? (
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-teal-300" aria-hidden="true" />
                        ) : acc.type === 'mobile' ? (
                          <Smartphone className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                        ) : (
                          <Wallet className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
                        )}
                        <span className="truncate">{acc.institution}</span>
                      </span>

                      {permissions.canManageSettings && bankAccounts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveBankAccount(acc)}
                          aria-label={`Remove account ${acc.name}`}
                          className="rounded p-1 text-slate-400 transition-colors hover:bg-red-500/20 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <div className="mt-1 truncate text-sm font-semibold text-white">
                      {acc.name}
                    </div>
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-base font-semibold text-white tabular-nums">
                        {maskValue(acc.balance)}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {acc.accountNumberMasked} · {share}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Today's 4-Metric Summary Strip with Character & Color Tints */}
      <section aria-label="Today's Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Today&apos;s Total Sales</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-1.5 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(todaySummary.salesTotal, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Paid: {formatCurrency(todaySummary.cashAndBankSales, currencySymbol)} + Credit:{' '}
            {formatCurrency(todaySummary.creditIssued, currencySymbol)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Credit Sales (Included)</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-1.5 font-mono text-base font-semibold text-amber-700 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(todaySummary.creditIssued, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Repaid today: {formatCurrency(todaySummary.creditCollected, currencySymbol)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Today&apos;s Expenses</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-1.5 font-mono text-base font-semibold text-rose-700 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(todaySummary.expensesTotal, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Restock spend: {formatCurrency(todaySummary.restockSpend, currencySymbol)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Net Today Cashflow</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div
            className={`mt-1.5 font-mono text-base font-semibold tabular-nums whitespace-nowrap sm:text-xl ${
              todaySummary.netCashflow >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatCurrency(todaySummary.netCashflow, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {todaySummary.transactionCount} entries logged today
          </div>
        </div>
      </section>

      {/* Four Action Filter Options + "+" Action Launcher */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-4 sm:gap-4 sm:p-5 lg:flex-row lg:items-center">
          {/* 4 Home Filter Options: All Actions, Sales (Paid + Credit), Expense, Restock */}
          <div
            className="grid w-full grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 sm:inline-grid sm:w-auto"
            role="tablist"
            aria-label="Filter today's actions"
          >
            {(
              [
                { id: 'all', label: 'All Actions' },
                { id: 'sale', label: 'Sales' },
                { id: 'expense', label: 'Expense' },
                { id: 'restock', label: 'Restock' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeFilter === tab.id}
                onClick={() => setActiveFilter(tab.id)}
                className={`rounded-lg px-2 py-2 text-[11px] font-semibold transition-colors whitespace-nowrap sm:px-3.5 sm:text-xs ${
                  activeFilter === tab.id
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* "+" Action Launcher + Direct Quick Action Buttons */}
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                disabled={!permissions.canRecordSales}
                onClick={() => onOpenAction('sale')}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-2 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 disabled:opacity-40 whitespace-nowrap sm:px-3"
              >
                <ArrowUpRight className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                Sale
              </button>
              <button
                type="button"
                disabled={!permissions.canRecordExpense}
                onClick={() => onOpenAction('expense')}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-2 text-xs font-semibold text-rose-900 transition-colors hover:bg-rose-100 disabled:opacity-40 whitespace-nowrap sm:px-3"
              >
                <Receipt className="h-3.5 w-3.5 text-rose-700" aria-hidden="true" />
                Expense
              </button>
              <button
                type="button"
                disabled={!permissions.canRecordRestock}
                onClick={() => onOpenAction('restock')}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-2 text-xs font-semibold text-indigo-900 transition-colors hover:bg-indigo-100 disabled:opacity-40 whitespace-nowrap sm:px-3"
              >
                <PackagePlus className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                Restock
              </button>
            </div>

            {/* Dedicated "+" Action Menu Button */}
            <div className="relative shrink-0">
              {plusMenuOpen && (
                <div
                  className="fixed inset-0 z-40 bg-slate-950/20 sm:bg-transparent"
                  aria-hidden="true"
                  onClick={() => setPlusMenuOpen(false)}
                />
              )}
              <button
                type="button"
                onClick={() => setPlusMenuOpen((v) => !v)}
                aria-expanded={plusMenuOpen}
                aria-haspopup="menu"
                aria-label="Open add action menu"
                className="relative z-30 inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-white shadow-sm transition-transform hover:bg-teal-700 active:scale-95 sm:h-10 sm:w-10"
                title="Add Sale, Expense, Restock, Product, or Customer"
              >
                <Plus
                  className={`h-5 w-5 transition-transform duration-150 ${
                    plusMenuOpen ? 'rotate-45' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {plusMenuOpen && (
                <div
                  role="menu"
                  aria-label="Add store action"
                  className="fixed inset-x-3 bottom-20 z-50 max-h-[70dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:bottom-auto sm:top-full sm:mt-2 sm:w-64 sm:rounded-xl sm:shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!permissions.canRecordSales}
                    onClick={() => {
                      setPlusMenuOpen(false);
                      onOpenAction('sale');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-teal-50 disabled:opacity-40"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-100 text-teal-700">
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div>New Sale</div>
                      <div className="text-[11px] font-normal text-slate-500">
                        Cash, bank, or credit sale
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={!permissions.canRecordExpense}
                    onClick={() => {
                      setPlusMenuOpen(false);
                      onOpenAction('expense');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-rose-50 disabled:opacity-40"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                      <Receipt className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div>Add Expense</div>
                      <div className="text-[11px] font-normal text-slate-500">
                        Fuel, utilities, or wages
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={!permissions.canRecordRestock}
                    onClick={() => {
                      setPlusMenuOpen(false);
                      onOpenAction('restock');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-indigo-50 disabled:opacity-40"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                      <PackagePlus className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div>Restock Inventory</div>
                      <div className="text-[11px] font-normal text-slate-500">
                        Add incoming packs or units
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={!permissions.canRecordSales}
                    onClick={() => {
                      setPlusMenuOpen(false);
                      onOpenAction('credit_payment');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-amber-50 disabled:opacity-40"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div>Credit Repayment</div>
                      <div className="text-[11px] font-normal text-slate-500">
                        Record customer payment
                      </div>
                    </div>
                  </button>

                  {(onOpenAddProduct || onOpenAddCustomer) && (
                    <div className="my-1 border-t border-slate-100 pt-1">
                      {onOpenAddProduct && permissions.canManageProducts && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            onOpenAddProduct();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div>
                            <div>Add New Product</div>
                            <div className="text-[11px] font-normal text-slate-500">
                              Create catalog item &amp; stock
                            </div>
                          </div>
                        </button>
                      )}
                      {onOpenAddCustomer && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            onOpenAddCustomer();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                            <UserPlus className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div>
                            <div>Add New Customer</div>
                            <div className="text-[11px] font-normal text-slate-500">
                              Create profile &amp; credit limit
                            </div>
                          </div>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Today's Ledger Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>
            Current Day Ledger · <strong className="font-mono text-slate-800">{formatDateForCalendar(todayISO)}</strong>
          </span>
          <span className="tabular-nums">
            Showing {visibleTransactions.length}{' '}
            {visibleTransactions.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {/* Today-only Transactions Table */}
        {visibleTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              No {activeFilter === 'all' ? 'actions' : activeFilter === 'sale' ? 'sales' : activeFilter} recorded today ({formatDateForCalendar(todayISO)}).
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Past transactions are archived under Reports. Tap + above to log today&apos;s entries.
            </p>
            <button
              type="button"
              disabled={!permissions.canRecordSales}
              onClick={() =>
                onOpenAction(
                  activeFilter === 'expense'
                    ? 'expense'
                    : activeFilter === 'restock'
                    ? 'restock'
                    : 'sale'
                )
              }
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Log Today&apos;s First Entry
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Time</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Details &amp; Counterparty</th>
                  <th className="px-4 py-3">Settlement</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  {canCancelTransactions && <th className="px-3 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleTransactions.map((tx) => {
                  const isInflow =
                    (tx.type === 'sale' && tx.paymentMethod !== 'credit') ||
                    tx.type === 'credit_payment';
                  const isCredit = tx.type === 'sale' && tx.paymentMethod === 'credit';
                  const isDebtEntry = isCredit || tx.type === 'opening_balance';
                  const typeLabel =
                    tx.type === 'opening_balance' ? 'Opening Debt' : tx.type === 'sale'
                      ? isCredit
                        ? 'Credit Sale'
                        : 'Sale'
                      : tx.type === 'restock'
                      ? 'Restock'
                      : tx.type === 'credit_payment'
                      ? 'Credit Payment'
                      : 'Expense';

                  return (
                    <tr key={tx.id} className={`transition-colors hover:bg-slate-50/70 ${tx.voidedAt ? 'opacity-50' : ''}`}>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatShortTime(tx.timestamp)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            isDebtEntry
                              ? 'text-amber-700'
                              : isInflow
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {isInflow ? (
                            <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {tx.voidedAt ? 'Cancelled' : typeLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-slate-900">
                          {tx.productName
                            ? `${tx.productName} (${tx.quantity} units)`
                            : tx.type === 'opening_balance' ? 'Existing customer debt' : tx.expenseCategory || 'Credit Settlement'}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {[tx.customerName, tx.notes, `By ${tx.recordedBy}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {tx.paymentMethod === 'credit'
                          ? 'On Customer Credit'
                          : tx.bankAccountName || tx.paymentMethod}
                      </td>
                      <td
                        className={`px-5 py-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          isDebtEntry
                            ? 'text-amber-700'
                            : isInflow
                            ? 'text-emerald-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {isInflow ? '+' : isDebtEntry ? '+' : '-'}
                        <span className={tx.voidedAt ? 'line-through text-slate-400' : ''}>{formatCurrency(tx.totalAmount, currencySymbol)}</span>
                      </td>
                      {canCancelTransactions && (
                        <td className="px-3 py-3.5 text-right">
                          {!tx.voidedAt && (
                            <button type="button" onClick={() => onCancelTransaction(tx)} className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50" aria-label={`Cancel ${tx.type} transaction`}>
                              <Ban className="h-3 w-3" aria-hidden="true"/> Cancel
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add Bank Account Modal triggered directly from Home Balance Dissection */}
      {addBankOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-add-bank-title"
        >
          <div className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <h2
                id="home-add-bank-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Add Bank / Cash Account
              </h2>
              <button
                type="button"
                onClick={() => setAddBankOpen(false)}
                aria-label="Close add bank account form"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveBank} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 sm:px-6">
              <div>
                <label htmlFor="home-acc-name" className="block text-xs font-medium text-slate-700">
                  Account Label
                </label>
                <input
                  id="home-acc-name"
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="e.g. Dashen Wholesale Checking"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="home-acc-inst" className="block text-xs font-medium text-slate-700">
                    Bank / Institution
                  </label>
                  <input
                    id="home-acc-inst"
                    type="text"
                    required
                    value={accInstitution}
                    onChange={(e) => setAccInstitution(e.target.value)}
                    placeholder="e.g. Dashen Bank"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="home-acc-type" className="block text-xs font-medium text-slate-700">
                    Type
                  </label>
                  <select
                    id="home-acc-type"
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as 'bank' | 'mobile' | 'cash')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="bank">Bank Account</option>
                    <option value="mobile">Mobile Wallet</option>
                    <option value="cash">Cash Drawer</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="home-acc-mask" className="block text-xs font-medium text-slate-700">
                    Last 4 Digits / Drawer
                  </label>
                  <input
                    id="home-acc-mask"
                    type="text"
                    value={accMask}
                    onChange={(e) => setAccMask(e.target.value)}
                    placeholder="e.g. ••5512"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="home-acc-bal" className="block text-xs font-medium text-slate-700">
                    Opening Balance ({currencySymbol.trim()})
                  </label>
                  <input
                    id="home-acc-bal"
                    type="number"
                    step="0.01"
                    required
                    value={accBalance}
                    onChange={(e) => setAccBalance(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              </div>

              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => setAddBankOpen(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap sm:flex-initial"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap sm:flex-initial"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Save Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
