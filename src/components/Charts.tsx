import React, { useState } from 'react';
import type { DailySeriesPoint, ProductConcentrationSlice } from '../utils/ledger';
import { formatCurrency, formatDateForCalendar } from '../utils/ledger';

interface RevenueBarChartProps {
  data: DailySeriesPoint[];
  currencySymbol: string;
  calendarType: 'gregorian' | 'ethiopian';
}

export const RevenueBarChart: React.FC<RevenueBarChartProps> = ({ data, currencySymbol, calendarType }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
        No sales or expense records for the selected period.
      </div>
    );
  }

  const maxValue = Math.max(
    100,
    ...data.map((d) => Math.max(d.sales, d.expenses))
  );
  const chartHeight = 200;
  const chartWidth = Math.max(520, data.length * 76);
  const padLeft = 68;
  const padBottom = 32;
  const padTop = 16;
  const usableHeight = chartHeight - padBottom - padTop;
  const groupWidth = (chartWidth - padLeft - 24) / data.length;

  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-center gap-5 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-teal-700" aria-hidden="true" />
          Cash &amp; Bank Sales
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" aria-hidden="true" />
          Credit Issued
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-slate-400" aria-hidden="true" />
          Expenses
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="h-56 w-full min-w-[460px]"
          role="img"
          aria-label="Sales, credit, and expense bar chart"
        >
          {yTicks.map((t) => {
            const y = padTop + usableHeight * (1 - t);
            const val = maxValue * t;
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - 12}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={t === 0 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[10px]"
                >
                  {currencySymbol.trim()} {Math.round(val)}
                </text>
              </g>
            );
          })}

          {data.map((point, idx) => {
            const xCenter = padLeft + idx * groupWidth + groupWidth / 2;
            const barW = Math.min(20, Math.max(10, groupWidth * 0.24));

            const cashBankSales = Math.max(0, point.sales - point.creditSales);
            const cashH = (cashBankSales / maxValue) * usableHeight;
            const creditH = (point.creditSales / maxValue) * usableHeight;
            const expH = (point.expenses / maxValue) * usableHeight;

            const baseY = padTop + usableHeight;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={formatDateForCalendar(point.dateISO, calendarType)}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {isHovered && (
                  <rect
                    x={padLeft + idx * groupWidth + 4}
                    y={padTop}
                    width={groupWidth - 8}
                    height={usableHeight}
                    rx={4}
                    fill="#f1f5f9"
                  />
                )}

                {/* Cash & Bank Sales bar */}
                <rect
                  x={xCenter - barW - 2}
                  y={baseY - cashH - creditH}
                  width={barW}
                  height={Math.max(0, cashH)}
                  rx={2}
                  fill="#0f766e"
                />
                {/* Credit Sales stacked on top */}
                {creditH > 0 && (
                  <rect
                    x={xCenter - barW - 2}
                    y={baseY - creditH}
                    width={barW}
                    height={Math.max(0, creditH)}
                    rx={2}
                    fill="#f59e0b"
                  />
                )}
                {/* Expense bar */}
                <rect
                  x={xCenter + 2}
                  y={baseY - expH}
                  width={barW}
                  height={Math.max(0, expH)}
                  rx={2}
                  fill="#94a3b8"
                />
                <text
                  x={xCenter}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {hoveredIdx !== null && data[hoveredIdx] && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
          <span className="font-mono font-medium text-slate-900">
            {formatDateForCalendar(data[hoveredIdx].dateISO, calendarType)}
          </span>
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span>
              Total Sales:{' '}
              <strong className="text-teal-700">
                {formatCurrency(data[hoveredIdx].sales, currencySymbol)}
              </strong>
            </span>
            <span>
              Credit Issued:{' '}
              <strong className="text-amber-700">
                {formatCurrency(data[hoveredIdx].creditSales, currencySymbol)}
              </strong>
            </span>
            <span>
              Expenses:{' '}
              <strong className="text-slate-900">
                {formatCurrency(data[hoveredIdx].expenses, currencySymbol)}
              </strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

interface ConcentrationPieChartProps {
  slices: ProductConcentrationSlice[];
  metricMode: 'quantity' | 'value';
  currencySymbol: string;
}

export const ConcentrationPieChart: React.FC<ConcentrationPieChartProps> = ({
  slices,
  metricMode,
  currencySymbol,
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);

  if (slices.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
        Add products with stock quantities to view warehouse concentration.
      </div>
    );
  }

  const size = 200;
  const cx = size / 2;
  const cy = size / 2;
  const r = 74;
  const circumference = 2 * Math.PI * r;

  let cumulativePercent = 0;
  const totalMetric = slices.reduce(
    (sum, s) => sum + (metricMode === 'value' ? s.stockValue : s.stockQty),
    0
  );

  const activeSlice = slices.find((s) => s.productId === activeId) || slices[0];

  return (
    <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-[200px_1fr]">
      <div className="relative mx-auto flex h-[200px] w-[200px] items-center justify-center">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="h-full w-full -rotate-90"
          role="img"
          aria-label="Product inventory concentration chart"
        >
          {slices.map((slice) => {
            const dash = (slice.percentage / 100) * circumference;
            const offset = -(cumulativePercent / 100) * circumference;
            cumulativePercent += slice.percentage;
            const isActive = activeSlice?.productId === slice.productId;

            return (
              <circle
                key={slice.productId}
                cx={cx}
                cy={cy}
                r={r}
                fill="transparent"
                stroke={slice.color}
                strokeWidth={isActive ? 26 : 22}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
                className="cursor-pointer transition-all duration-150"
                onMouseEnter={() => setActiveId(slice.productId)}
                onClick={() => setActiveId(slice.productId)}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="text-[11px] font-medium text-slate-500">
            {metricMode === 'value' ? 'Stock Value' : 'Total Packs'}
          </span>
          <span className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
            {metricMode === 'value'
              ? formatCurrency(totalMetric, currencySymbol)
              : totalMetric.toLocaleString()}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {slices.map((slice) => {
          const isActive = activeSlice?.productId === slice.productId;
          return (
            <button
              key={slice.productId}
              type="button"
              onMouseEnter={() => setActiveId(slice.productId)}
              onClick={() => setActiveId(slice.productId)}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                isActive ? 'bg-slate-100 text-slate-900' : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-xs"
                  style={{ backgroundColor: slice.color }}
                  aria-hidden="true"
                />
                <span className="truncate font-medium">{slice.name}</span>
              </span>
              <span className="shrink-0 font-mono text-slate-600 tabular-nums">
                {metricMode === 'value'
                  ? formatCurrency(slice.stockValue, currencySymbol)
                  : `${slice.stockQty} units`}{' '}
                ({slice.percentage}%)
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface CustomerTrendChartProps {
  data: Array<{ month: string; total: number; credit: number }>;
  currencySymbol: string;
}

export const CustomerTrendChart: React.FC<CustomerTrendChartProps> = ({
  data,
  currencySymbol,
}) => {
  if (data.length === 0) {
    return (
      <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
        No monthly purchase trend recorded yet.
      </div>
    );
  }

  const max = Math.max(100, ...data.map((d) => d.total));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-xs bg-teal-700" aria-hidden="true" />
          Paid Sales
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-xs bg-amber-500" aria-hidden="true" />
          Credit Sales
        </span>
      </div>
      <div className="flex h-36 items-end gap-3 rounded-lg bg-slate-50/80 px-4 pt-4 pb-3">
        {data.map((pt) => {
          const totalPct = Math.max(8, Math.round((pt.total / max) * 100));
          const creditPct = pt.total > 0 ? Math.round((pt.credit / pt.total) * totalPct) : 0;
          return (
            <div key={pt.month} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="font-mono text-[10px] text-slate-600 tabular-nums">
                {formatCurrency(pt.total, currencySymbol)}
              </span>
              <div className="flex h-20 w-full max-w-[38px] flex-col justify-end overflow-hidden rounded-xs bg-slate-200/70">
                <div
                  className="w-full bg-teal-700 transition-all"
                  style={{ height: `${Math.max(0, totalPct - creditPct)}%` }}
                  title={`Paid: ${formatCurrency(pt.total - pt.credit, currencySymbol)}`}
                />
                {creditPct > 0 && (
                  <div
                    className="w-full bg-amber-500 transition-all"
                    style={{ height: `${creditPct}%` }}
                    title={`Credit: ${formatCurrency(pt.credit, currencySymbol)}`}
                  />
                )}
              </div>
              <span className="font-mono text-[10px] text-slate-500">{pt.month}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
