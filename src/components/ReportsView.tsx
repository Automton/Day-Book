import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Award, Download, Mail, Package, TrendingUp, Users, Ban } from 'lucide-react';
import type { Customer, RolePermissions, Transaction } from '../types';
import {
  filterTransactionsByPeriod,
  formatCurrency,
  formatShortTime,
  getCurrentMonthISO,
  getDailySeries,
  getTopCustomers,
  getTopSellingProducts,
  getTodayISO,
  type ReportPeriodMode,
  formatDateForCalendar,
} from '../utils/ledger';
import { RevenueBarChart } from './Charts';

interface ReportsViewProps {
  transactions: Transaction[];
  customers: Customer[];
  currencySymbol: string;
  permissions: RolePermissions;
  onEmailReport: (subject: string, bodyText: string) => void;
  canCancelTransactions: boolean;
  onCancelTransaction: (transaction: Transaction) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  transactions,
  customers,
  currencySymbol,
  permissions,
  onEmailReport,
  canCancelTransactions,
  onCancelTransaction,
}) => {
  const todayISO = getTodayISO();
  const currentMonthISO = getCurrentMonthISO();

  const [mode, setMode] = useState<ReportPeriodMode>('month');
  const [selectedDay, setSelectedDay] = useState<string>(todayISO);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthISO);
  const [rangeStart, setRangeStart] = useState<string>(`${currentMonthISO}-01`);
  const [rangeEnd, setRangeEnd] = useState<string>(todayISO);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<
    'all' | 'sale' | 'restock' | 'expense' | 'credit_payment' | 'opening_balance'
  >('all');

  const filteredTx = useMemo(
    () =>
      filterTransactionsByPeriod(
        transactions,
        mode,
        selectedDay,
        selectedMonth,
        rangeStart,
        rangeEnd
      ),
    [transactions, mode, selectedDay, selectedMonth, rangeStart, rangeEnd]
  );

  const metrics = useMemo(() => {
    let sales = 0;
    let creditIssued = 0;
    let creditCollected = 0;
    let expenses = 0;
    let restocks = 0;
    let orderCount = 0;

    for (const tx of filteredTx) {
      if (tx.type === 'sale') {
        sales += tx.totalAmount;
        orderCount += 1;
        if (tx.paymentMethod === 'credit') creditIssued += tx.totalAmount;
      } else if (tx.type === 'credit_payment') {
        creditCollected += tx.totalAmount;
      } else if (tx.type === 'expense') {
        expenses += tx.totalAmount;
      } else if (tx.type === 'restock') {
        restocks += tx.totalAmount;
      }
    }
    return {
      sales,
      creditIssued,
      creditCollected,
      expenses,
      restocks,
      orderCount,
      netOperating: sales - expenses,
    };
  }, [filteredTx]);

  const dailySeries = useMemo(() => getDailySeries(filteredTx), [filteredTx]);
  const topProducts = useMemo(() => getTopSellingProducts(filteredTx), [filteredTx]);
  const topCustomers = useMemo(() => getTopCustomers(filteredTx), [filteredTx]);

  const ledgerPeriodTx = useMemo(() => transactions.filter((tx) => {
    if (mode === 'day') return tx.dateISO === selectedDay;
    if (mode === 'month') return tx.dateISO.startsWith(selectedMonth);
    if (rangeStart && tx.dateISO < rangeStart) return false;
    if (rangeEnd && tx.dateISO > rangeEnd) return false;
    return true;
  }), [transactions, mode, selectedDay, selectedMonth, rangeStart, rangeEnd]);

  const visibleLedgerTx = useMemo(() => {
    return ledgerPeriodTx
      .filter((tx) => (ledgerTypeFilter === 'all' ? true : tx.type === ledgerTypeFilter))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [ledgerPeriodTx, ledgerTypeFilter]);

  const creditRecipients = useMemo(() => {
    const map = new Map<
      string,
      { customerId: string; customerName: string; creditAmount: number; entries: number }
    >();
    for (const tx of filteredTx) {
      if (tx.type === 'sale' && tx.paymentMethod === 'credit') {
        const key = tx.customerId || tx.customerName || 'unknown';
        const prev = map.get(key) || {
          customerId: tx.customerId || '',
          customerName: tx.customerName || 'Walk-in',
          creditAmount: 0,
          entries: 0,
        };
        prev.creditAmount += tx.totalAmount;
        prev.entries += 1;
        map.set(key, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.creditAmount - a.creditAmount);
  }, [filteredTx]);

  if (!permissions.canViewReports) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          Reports Access Restricted
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Your current Staff role does not include permission to view full financial analytics. Ask
          an Admin to enable report access in Settings.
        </p>
      </div>
    );
  }

  const periodLabel =
    mode === 'day'
      ? `Day: ${formatDateForCalendar(selectedDay)}`
      : mode === 'month'
      ? `Month: ${formatDateForCalendar(`${selectedMonth}-01`)}`
      : `${rangeStart ? formatDateForCalendar(rangeStart) : 'Start'} to ${rangeEnd ? formatDateForCalendar(rangeEnd) : 'End'}`;

  const handleExportCSV = () => {
    // Prevent spreadsheet-formula injection from customer/product/notes fields.
    // Numeric columns remain numeric; text beginning with =, +, - or @ is escaped.
    const csvCell = (value: string | number | undefined) => {
      let text = String(value ?? '');
      if (typeof value === 'string' && /^[\u0000-\u0020]*[=+\-@]/.test(text)) {
        text = `'${text}`;
      }
      return `"${text.replace(/"/g, '""')}"`;
    };
    const header = [
      'ID', 'Date', 'Type', 'Product', 'Quantity', 'TotalAmount',
      'PaymentMethod', 'Customer', 'Notes',
    ].map(csvCell).join(',');
    const rows = filteredTx.map((t) => [
      csvCell(t.id),
      csvCell(formatDateForCalendar(t.dateISO)),
      csvCell(t.type),
      csvCell(t.productName || ''),
      csvCell(t.quantity),
      csvCell(t.totalAmount),
      csvCell(t.paymentMethod),
      csvCell(t.customerName || ''),
      csvCell(t.notes || ''),
    ].join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `daybook-report-${mode}-${selectedDay}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSendReportEmail = () => {
    const topProdText = topProducts[0]
      ? `${topProducts[0].productName} (${topProducts[0].unitsSold} units, ${formatCurrency(
          topProducts[0].revenue,
          currencySymbol
        )})`
      : 'None';
    const topCustText = topCustomers[0]
      ? `${topCustomers[0].customerName} (${formatCurrency(
          topCustomers[0].totalBought,
          currencySymbol
        )})`
      : 'None';

    const body = [
      `DayBook Operations Report (${periodLabel})`,
      `----------------------------------------`,
      `Total Sales: ${formatCurrency(metrics.sales, currencySymbol)} (${metrics.orderCount} orders)`,
      `Credit Issued: ${formatCurrency(metrics.creditIssued, currencySymbol)}`,
      `Credit Collected: ${formatCurrency(metrics.creditCollected, currencySymbol)}`,
      `Expenses: ${formatCurrency(metrics.expenses, currencySymbol)}`,
      `Net Operating Margin: ${formatCurrency(metrics.netOperating, currencySymbol)}`,
      ``,
      `Top Selling Product: ${topProdText}`,
      `Top Customer: ${topCustText}`,
      `Customers Granted Credit: ${creditRecipients.length}`,
    ].join('\n');

    onEmailReport(`DayBook Sales & Credit Report (${periodLabel})`, body);
  };

  const bestProduct = topProducts[0];
  const bestCustomer = topCustomers[0];

  return (
    <div className="space-y-6">
      {/* Period Selector Toolbar */}
      <section className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'day', label: 'Specific Day' },
                { id: 'month', label: 'Month' },
                { id: 'range', label: 'Date Range' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {mode === 'day' && (
            <div className="flex items-center gap-2">
              <label htmlFor="report-day-picker" className="sr-only">
                Choose report day
              </label>
              <input
                id="report-day-picker"
                type="date"
                value={selectedDay}
                onChange={(e) => setSelectedDay(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <span className="text-xs text-slate-500">{formatDateForCalendar(selectedDay)}</span>
              <button
                type="button"
                onClick={() => setSelectedDay(todayISO)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Today
              </button>
            </div>
          )}

          {mode === 'month' && (
            <div className="flex items-center gap-2">
              <label htmlFor="report-month-picker" className="sr-only">
                Choose report month
              </label>
              <input
                id="report-month-picker"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <span className="text-xs text-slate-500">{formatDateForCalendar(`${selectedMonth}-01`)}</span>
            </div>
          )}

          {mode === 'range' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Start date"
                value={rangeStart}
                onChange={(e) => setRangeStart(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                aria-label="End date"
                value={rangeEnd}
                onChange={(e) => setRangeEnd(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <span className="w-full text-xs text-slate-500">{rangeStart ? formatDateForCalendar(rangeStart) : 'Start'} to {rangeEnd ? formatDateForCalendar(rangeEnd) : 'End'}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleSendReportEmail}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            Email Report
          </button>
        </div>
      </section>

      {/* Period Summary KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Period Sales</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(metrics.sales, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.orderCount} sales orders
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Credit Issued</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-amber-700 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(metrics.creditIssued, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {creditRecipients.length} {creditRecipients.length === 1 ? 'customer' : 'customers'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Credit Collected</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-emerald-700 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(metrics.creditCollected, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Repayments received</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Expenses</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-red-700 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(metrics.expenses, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Restocks: {formatCurrency(metrics.restocks, currencySymbol)}
          </div>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:col-span-1">
          <div className="text-xs font-medium text-slate-500">Sales Less Expenses</div>
          <div
            className={`mt-1.5 font-mono text-base font-semibold tabular-nums whitespace-nowrap sm:text-xl ${
              metrics.netOperating >= 0 ? 'text-teal-700' : 'text-red-700'
            }`}
          >
            {formatCurrency(metrics.netOperating, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{periodLabel}</div>
        </div>
      </section>

      {/* Main Chart + Key Spotlight Cards */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Sales, Credit &amp; Expense Trend
              </h2>
              <p className="text-xs text-slate-500">{periodLabel}</p>
            </div>
            <TrendingUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <RevenueBarChart data={dailySeries} currencySymbol={currencySymbol} />
        </section>

        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Top Selling Product</span>
              <Package className="h-4 w-4 text-teal-700" aria-hidden="true" />
            </div>
            {bestProduct ? (
              <>
                <div className="mt-2 font-display text-base font-semibold text-slate-900">
                  {bestProduct.productName}
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-mono text-sm tabular-nums">
                  <span className="shrink-0 font-semibold text-teal-700 whitespace-nowrap">
                    {formatCurrency(bestProduct.revenue, currencySymbol)}
                  </span>
                  <span className="text-xs text-slate-600 whitespace-nowrap">
                    {bestProduct.unitsSold} packs/units · {bestProduct.orderCount}{' '}
                    {bestProduct.orderCount === 1 ? 'order' : 'orders'}
                  </span>
                </div>
              </>
            ) : (
              <p className="mt-2 text-xs text-slate-500">No product sales in this period.</p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Top Buying Customer</span>
              <Award className="h-4 w-4 text-amber-600" aria-hidden="true" />
            </div>
            {bestCustomer ? (
              <>
                <div className="mt-2 font-display text-base font-semibold text-slate-900">
                  {bestCustomer.customerName}
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-mono text-sm tabular-nums">
                  <span className="shrink-0 font-semibold text-slate-900 whitespace-nowrap">
                    {formatCurrency(bestCustomer.totalBought, currencySymbol)}
                  </span>
                  <span className="text-xs text-slate-600 whitespace-nowrap">
                    {bestCustomer.orderCount} {bestCustomer.orderCount === 1 ? 'order' : 'orders'} · Credit:{' '}
                    {formatCurrency(bestCustomer.creditTaken, currencySymbol)}
                  </span>
                </div>
              </>
            ) : (
              <p className="mt-2 text-xs text-slate-500">No customer orders in this period.</p>
            )}
          </div>
        </div>
      </div>

      {/* Product Analytics + Top Customers + Credit Recipients */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Product Sales Breakdown */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Product Sales Analytics
            </h2>
            <p className="text-xs text-slate-500">Ranked by revenue for {periodLabel}</p>
          </div>
          {topProducts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No product sales recorded in this period.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topProducts.map((item, index) => {
                const pct = metrics.sales > 0 ? Math.round((item.revenue / metrics.sales) * 100) : 0;
                return (
                  <div key={item.productId} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-900">
                        {index + 1}. {item.productName}
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(item.revenue, currencySymbol)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                      <span>
                        {item.unitsSold} units sold · {item.orderCount}{' '}
                        {item.orderCount === 1 ? 'order' : 'orders'}
                      </span>
                      <span>{pct}% of period sales</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-teal-700"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Customers & Credit Recipients */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Customer Purchases &amp; Credit Issued
              </h2>
              <p className="text-xs text-slate-500">
                Who bought the most and who received credit
              </p>
            </div>
            <Users className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>

          {topCustomers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No customer transactions in this period.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                    <th className="px-5 py-3 whitespace-nowrap">Customer</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Orders</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Total Bought</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Credit Taken</th>
                    <th className="px-5 py-3 text-right whitespace-nowrap">Current Owed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {topCustomers.map((row) => {
                    const profile = customers.find((c) => c.id === row.customerId);
                    return (
                      <tr key={row.customerId} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-medium text-slate-900">
                          {row.customerName}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {row.orderCount}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatCurrency(row.totalBought, currencySymbol)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-amber-700 tabular-nums whitespace-nowrap">
                          {row.creditTaken > 0
                            ? formatCurrency(row.creditTaken, currencySymbol)
                            : '—'}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          {profile
                            ? formatCurrency(profile.creditBalance, currencySymbol)
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Period Transactions Ledger (Shows all Sales, Restocks, Expenses, Credit Payments) */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Period Transactions Ledger ({visibleLedgerTx.length})
            </h2>
            <p className="text-xs text-slate-500">
              All recorded sales, restocks, expenses, and repayments for {periodLabel}
            </p>
          </div>
          <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'sale', label: 'Sales' },
                { id: 'restock', label: 'Restocks' },
                { id: 'expense', label: 'Expenses' },
                { id: 'credit_payment', label: 'Credit Pay' },
                { id: 'opening_balance', label: 'Opening Debt' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLedgerTypeFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  ledgerTypeFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {visibleLedgerTx.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No matching transactions recorded in {periodLabel}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                  <th className="px-5 py-3 whitespace-nowrap">Date &amp; Time</th>
                  <th className="px-3 py-3 whitespace-nowrap">Type</th>
                  <th className="px-3 py-3">Details &amp; Counterparty</th>
                  <th className="px-3 py-3 whitespace-nowrap">Settlement</th>
                  <th className="px-5 py-3 text-right whitespace-nowrap">Amount</th>
                  {canCancelTransactions && <th className="px-3 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLedgerTx.map((tx) => {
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
                    <tr key={tx.id} className={`hover:bg-slate-50/70 ${tx.voidedAt ? 'opacity-50' : ''}`}>
                      <td className="px-5 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateForCalendar(tx.dateISO)} · {formatShortTime(tx.timestamp)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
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
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">
                          {tx.productName
                            ? `${tx.productName} (${tx.quantity} units)`
                            : tx.type === 'opening_balance' ? 'Existing customer debt' : tx.expenseCategory || 'Credit Settlement'}
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          {[tx.customerName, tx.notes, `By ${tx.recordedBy}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                        {tx.paymentMethod === 'credit'
                          ? 'On Customer Credit'
                          : tx.bankAccountName || tx.paymentMethod}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          isCredit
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
                        <td className="px-3 py-3 text-right">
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
    </div>
  );
};
