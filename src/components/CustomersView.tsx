import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CreditCard,
  Mail,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Customer, RolePermissions, Transaction } from '../types';
import {
  formatCurrency,
  getCustomerMonthlyTrends,
  getTopSellingProducts,
  formatDateForCalendar,
} from '../utils/ledger';
import { CustomerTrendChart } from './Charts';

interface CustomersViewProps {
  customers: Customer[];
  transactions: Transaction[];
  currencySymbol: string;
  calendarType: 'gregorian' | 'ethiopian';
  permissions: RolePermissions;
  onAddCustomer: (customer: Omit<Customer, 'id' | 'loyaltyPoints' | 'loyaltyTier' | 'totalSpent' | 'orderCount' | 'lastOrderDate' | 'creditBalance'> & { creditBalance?: number }) => void;
  onUpdateCreditLimit: (customerId: string, newLimit: number) => void;
  onRecordCreditPayment: (customerId: string) => void;
  onEmailCustomer: (customer: Customer) => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  transactions,
  currencySymbol,
  calendarType,
  permissions,
  onAddCustomer,
  onUpdateCreditLimit,
  onRecordCreditPayment,
  onEmailCustomer,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [segmentFilter, setSegmentFilter] = useState<'all' | 'credit' | 'near_limit' | 'vip'>('all');
  const [selectedId, setSelectedId] = useState<string>(customers[0]?.id || '');

  const [editingLimit, setEditingLimit] = useState(false);
  const [limitDraft, setLimitDraft] = useState('');

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBusiness, setNewBusiness] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLimit, setNewLimit] = useState('2500');
  const [newHasOpeningDebt, setNewHasOpeningDebt] = useState(false);
  const [newOpeningDebt, setNewOpeningDebt] = useState('0');
  const [newNotes, setNewNotes] = useState('');
  const selectNewestNextRef = useRef(false);

  useEffect(() => {
    if (selectNewestNextRef.current && customers.length > 0) {
      setSelectedId(customers[0].id);
      selectNewestNextRef.current = false;
    }
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (segmentFilter === 'credit' && c.creditBalance <= 0) return false;
      if (
        segmentFilter === 'near_limit' &&
        (c.creditLimit <= 0 || c.creditBalance / c.creditLimit < 0.75)
      ) {
        return false;
      }
      if (segmentFilter === 'vip' && c.loyaltyTier !== 'Gold' && c.loyaltyTier !== 'Platinum') {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.businessName || '').toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
      );
    });
  }, [customers, searchQuery, segmentFilter]);

  const activeCustomer =
    customers.find((c) => c.id === selectedId) || filteredCustomers[0] || customers[0];

  const customerOrders = useMemo(() => {
    if (!activeCustomer) return [];
    return transactions
      .filter((t) => t.customerId === activeCustomer.id)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [transactions, activeCustomer]);

  const monthlyTrends = useMemo(() => {
    if (!activeCustomer) return [];
    return getCustomerMonthlyTrends(transactions, activeCustomer.id);
  }, [transactions, activeCustomer]);

  const favoriteProducts = useMemo(
    () => getTopSellingProducts(customerOrders).slice(0, 3),
    [customerOrders]
  );

  const handleSaveNewCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    if (newHasOpeningDebt && !(Number(newOpeningDebt) > 0)) return;
    selectNewestNextRef.current = true;
    onAddCustomer({
      name: newName.trim(),
      businessName: newBusiness.trim() || undefined,
      email: newEmail.trim(),
      phone: newPhone.trim(),
      creditLimit: Math.max(0, Number(newLimit) || 0),
      creditBalance: newHasOpeningDebt ? Math.max(0, Number(newOpeningDebt) || 0) : 0,
      notes: newNotes.trim() || undefined,
    });
    setNewName('');
    setNewBusiness('');
    setNewEmail('');
    setNewPhone('');
    setNewLimit('2500');
    setNewHasOpeningDebt(false);
    setNewOpeningDebt('0');
    setNewNotes('');
    setAddModalOpen(false);
  };

  const utilizationPct =
    activeCustomer && activeCustomer.creditLimit > 0
      ? Math.min(100, Math.round((activeCustomer.creditBalance / activeCustomer.creditLimit) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Directory */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="space-y-3 border-b border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Customers ({customers.length})
              </h2>
              <button
                type="button"
                onClick={() => { setNewHasOpeningDebt(false); setNewOpeningDebt('0'); setNewName(''); setNewBusiness(''); setNewEmail(''); setNewPhone(''); setNewLimit('2500'); setNewNotes(''); setAddModalOpen(true); }}
                aria-label="Add new customer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Customer
              </button>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer or phone..."
                aria-label="Search customers"
                className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'credit', label: 'Owes' },
                  { id: 'near_limit', label: 'Near Cap' },
                  { id: 'vip', label: 'Gold+' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSegmentFilter(tab.id)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    segmentFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto lg:max-h-[680px]">
            {filteredCustomers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No customers match your filter.
              </div>
            ) : (
              filteredCustomers.map((c) => {
                const isSelected = activeCustomer?.id === c.id;
                const nearLimit = c.creditLimit > 0 && c.creditBalance / c.creditLimit >= 0.8;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setEditingLimit(false);
                    }}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-display text-sm font-semibold text-slate-900">
                        {c.name}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">
                        {c.loyaltyTier} Tier · {c.loyaltyPoints} pts · {c.orderCount} orders
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div
                        className={`text-xs font-semibold ${
                          nearLimit
                            ? 'text-red-700'
                            : c.creditBalance > 0
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {c.creditBalance > 0
                          ? formatCurrency(c.creditBalance, currencySymbol)
                          : 'Paid'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Cap {formatCurrency(c.creditLimit, currencySymbol)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Customer Profile Detail */}
        <section className="space-y-6 lg:col-span-7">
          {!activeCustomer ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Select or add a customer to view profile, credit status, and order trends.
            </div>
          ) : (
            <>
              {/* Profile Summary & Credit Status */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-start">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-slate-900">
                      {activeCustomer.name}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {[activeCustomer.businessName, activeCustomer.phone, activeCustomer.email]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEmailCustomer(activeCustomer)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      Send Statement
                    </button>
                    {activeCustomer.creditBalance > 0 && permissions.canRecordSales && (
                      <button
                        type="button"
                        onClick={() => onRecordCreditPayment(activeCustomer.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                      >
                        <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                        Record Payment
                      </button>
                    )}
                  </div>
                </div>

                {/* Loyalty & Spend Row */}
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                  <div>
                    <div className="text-xs text-slate-500">Loyalty Tier</div>
                    <div className="mt-1 flex items-center gap-1.5 font-display text-base font-semibold text-slate-900">
                      <Award className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                      <span>{activeCustomer.loyaltyTier}</span>
                    </div>
                    <div className="font-mono text-xs text-slate-500 tabular-nums">
                      {activeCustomer.loyaltyPoints.toLocaleString()} pts
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Lifetime Spend</div>
                    <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrency(activeCustomer.totalSpent, currencySymbol)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {activeCustomer.orderCount} total orders
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-xs text-slate-500">Last Order</div>
                    <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {activeCustomer.lastOrderDate || 'None'}
                    </div>
                    <div className="text-xs text-slate-500">Auto-synced</div>
                  </div>
                </div>

                {/* Credit Utilization & Limit Control */}
                <div className="mt-6 border-t border-slate-200 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-slate-500">
                        Credit Balance &amp; Limit
                      </div>
                      <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                        <span className="text-lg font-semibold text-slate-900">
                          {formatCurrency(activeCustomer.creditBalance, currencySymbol)}
                        </span>
                        <span className="text-xs text-slate-500">
                          of {formatCurrency(activeCustomer.creditLimit, currencySymbol)} limit (
                          {utilizationPct}% used)
                        </span>
                      </div>
                    </div>

                    {permissions.canManageCreditLimits ? (
                      editingLimit ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            onUpdateCreditLimit(
                              activeCustomer.id,
                              Math.max(0, Number(limitDraft) || 0)
                            );
                            setEditingLimit(false);
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="number"
                            min="0"
                            step="50"
                            aria-label="New credit limit"
                            value={limitDraft}
                            onChange={(e) => setLimitDraft(e.target.value)}
                            className="w-28 rounded-lg border border-slate-300 px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLimit(false)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setLimitDraft(String(activeCustomer.creditLimit));
                            setEditingLimit(true);
                          }}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit Credit Limit
                        </button>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        Admin required to edit limit
                      </span>
                    )}
                  </div>

                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all ${
                        utilizationPct >= 85
                          ? 'bg-red-600'
                          : utilizationPct >= 60
                          ? 'bg-amber-500'
                          : 'bg-teal-700'
                      }`}
                      style={{ width: `${utilizationPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Purchasing Trends */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Purchasing Trends
                    </h3>
                    <p className="text-xs text-slate-500">
                      Monthly spend pattern &amp; top purchased products
                    </p>
                  </div>
                </div>

                <CustomerTrendChart data={monthlyTrends} currencySymbol={currencySymbol} />

                {favoriteProducts.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <div className="text-xs font-medium text-slate-500">
                      Most Purchased Items
                    </div>
                    <div className="mt-2 space-y-1.5 text-xs">
                      {favoriteProducts.map((fp) => (
                        <div key={fp.productId} className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-slate-800">{fp.productName}</span>
                          <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {fp.unitsSold} units · {formatCurrency(fp.revenue, currencySymbol)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Order History */}
              <div className="rounded-xl border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-4 py-4 sm:px-6">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Order &amp; Credit History
                  </h3>
                </div>
                {customerOrders.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No transactions recorded for this customer yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {customerOrders.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs sm:gap-4 sm:px-6"
                      >
                        <div>
                          <div className="font-medium text-slate-900">
                            {tx.voidedAt
                              ? 'Cancelled transaction'
                              : tx.type === 'credit_payment'
                                ? 'Credit Repayment'
                                : tx.type === 'opening_balance'
                                  ? 'Opening Balance'
                                  : `${tx.productName || 'Order'} (${tx.quantity || 1} units)`}
                          </div>
                          <div className="mt-0.5 text-slate-500">
                            <span className="font-mono">{formatDateForCalendar(tx.dateISO, calendarType)}</span> ·{' '}
                            {tx.voidedAt ? 'Voided' : tx.type === 'opening_balance' ? 'Existing debt at registration' : tx.paymentMethod === 'credit'
                              ? 'Charged to Credit'
                              : `Paid via ${tx.bankAccountName || tx.paymentMethod}`}
                            {tx.notes ? ` · ${tx.notes}` : ''}
                          </div>
                        </div>
                        <span
                          className={`font-mono font-semibold tabular-nums whitespace-nowrap ${
                            tx.voidedAt ? 'text-slate-400 line-through' : tx.type === 'opening_balance' ? 'text-amber-700' : tx.type === 'credit_payment'
                              ? 'text-emerald-700'
                              : tx.paymentMethod === 'credit'
                              ? 'text-amber-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {tx.type === 'credit_payment' ? '-' : ''}
                          {formatCurrency(tx.totalAmount, currencySymbol)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Add Customer Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-customer-title"
        >
          <div className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <h2
                id="add-customer-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Add New Customer
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Close customer form"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveNewCustomer} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 sm:px-6">
              <div>
                <label htmlFor="cust-name" className="block text-xs font-medium text-slate-700">
                  Customer Full Name
                </label>
                <input
                  id="cust-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cust-biz" className="block text-xs font-medium text-slate-700">
                  Business / Shop Name (optional)
                </label>
                <input
                  id="cust-biz"
                  type="text"
                  value={newBusiness}
                  onChange={(e) => setNewBusiness(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cust-phone" className="block text-xs font-medium text-slate-700">
                    Phone
                  </label>
                  <input
                    id="cust-phone"
                    type="tel"
                    required
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cust-limit" className="block text-xs font-medium text-slate-700">
                    Credit Limit ({currencySymbol.trim()})
                  </label>
                  <input
                    id="cust-limit"
                    type="number"
                    min="0"
                    step="50"
                    required
                    value={newLimit}
                    onChange={(e) => setNewLimit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input type="checkbox" checked={newHasOpeningDebt} onChange={(e) => setNewHasOpeningDebt(e.target.checked)} className="rounded border-slate-300 text-teal-700 focus:ring-teal-600" />
                  Does this customer already owe money?
                </label>
                {newHasOpeningDebt && (
                  <div className="mt-2">
                    <label htmlFor="cust-opening-debt" className="block text-xs font-medium text-slate-700">Starting debt ({currencySymbol.trim()})</label>
                    <input id="cust-opening-debt" type="number" min="0.01" step="0.01" required value={newOpeningDebt} onChange={(e) => setNewOpeningDebt(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none" />
                    <p className="mt-1 text-[11px] text-slate-500">This is recorded as an opening balance, not as a sale.</p>
                  </div>
                )}
              </div>
              <div>
                <label htmlFor="cust-email" className="block text-xs font-medium text-slate-700">
                  Email (for statements &amp; receipts)
                </label>
                <input
                  id="cust-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cust-notes" className="block text-xs font-medium text-slate-700">
                  Notes
                </label>
                <input
                  id="cust-notes"
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              </div>

              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap sm:flex-initial"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap sm:flex-initial"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
