import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Edit3,
  PackagePlus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Product,
  RolePermissions,
  StockMovement,
  UnitType,
} from '../types';
import {
  calculateTotalIndividualPieces,
  filterStockMovementsByDay,
  formatCurrency,
  formatShortTime,
  getProductConcentration,
  getStockStatus,
  getTodayISO,
  formatDateForCalendar,
} from '../utils/ledger';
import { ConcentrationPieChart } from './Charts';

interface InventoryViewProps {
  products: Product[];
  stockMovements: StockMovement[];
  currencySymbol: string;
  calendarType: 'gregorian' | 'ethiopian';
  permissions: RolePermissions;
  onSaveProduct: (product: Omit<Product, 'id' | 'updatedAt'>, existingId?: string) => void;
  onDeleteProduct: (product: Product) => void;
  onQuickRestock: (productId: string) => void;
}

const UNIT_TYPES: UnitType[] = ['Pack', 'Box', 'Carton', 'Piece', 'Set', 'Kg', 'Unit'];

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  stockMovements,
  currencySymbol,
  calendarType,
  permissions,
  onSaveProduct,
  onDeleteProduct,
  onQuickRestock,
}) => {
  const [pieMetric, setPieMetric] = useState<'quantity' | 'value'>('quantity');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');

  // Stock Movement date & direction filter (allows choosing any given day!)
  const [movementDateFilter, setMovementDateFilter] = useState<string>(getTodayISO());
  const [showAllDates, setShowAllDates] = useState<boolean>(false);
  const [movementDirection, setMovementDirection] = useState<'all' | 'in' | 'out'>('all');

  // Add / Edit Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('Comforters');
  const [formUnitType, setFormUnitType] = useState<UnitType>('Pack');
  const [formUnitsPerPack, setFormUnitsPerPack] = useState('12');
  const [formPackSpec, setFormPackSpec] = useState('');
  const [formCost, setFormCost] = useState('');
  const [formSell, setFormSell] = useState('');
  const [formStock, setFormStock] = useState('');
  const [formReorder, setFormReorder] = useState('5');

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, categoryFilter, searchQuery]);

  const concentrationSlices = useMemo(
    () => getProductConcentration(products, pieMetric),
    [products, pieMetric]
  );

  const visibleMovements = useMemo(
    () =>
      filterStockMovementsByDay(
        stockMovements,
        showAllDates ? null : movementDateFilter,
        movementDirection
      ),
    [stockMovements, showAllDates, movementDateFilter, movementDirection]
  );

  const totalPacks = products.reduce((sum, p) => sum + p.stockQty, 0);
  const totalPieces = products.reduce((sum, p) => sum + calculateTotalIndividualPieces(p), 0);
  const totalValue = products.reduce((sum, p) => sum + p.stockQty * p.sellPrice, 0);
  const lowStockCount = products.filter((p) => getStockStatus(p) !== 'healthy').length;

  const openAddModal = () => {
    setEditingProduct(null);
    setFormSku(`SKU-${Math.floor(100 + Math.random() * 900)}`);
    setFormName('');
    setFormCategory('General Merchandise');
    setFormUnitType('Pack');
    setFormUnitsPerPack('1');
    setFormPackSpec('');
    setFormCost('');
    setFormSell('');
    setFormStock('0');
    setFormReorder('5');
    setProductModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setFormSku(product.sku);
    setFormName(product.name);
    setFormCategory(product.category);
    setFormUnitType(product.unitType);
    setFormUnitsPerPack(String(product.unitsPerPack));
    setFormPackSpec(product.packSpec || '');
    setFormCost(String(product.costPrice));
    setFormSell(String(product.sellPrice));
    setFormStock(String(product.stockQty));
    setFormReorder(String(product.reorderLevel));
    setProductModalOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;

    onSaveProduct(
      {
        sku: formSku.trim() || `SKU-${Date.now().toString().slice(-4)}`,
        name: formName.trim(),
        category: formCategory.trim() || 'General',
        unitType: formUnitType,
        unitsPerPack: Math.max(1, Number(formUnitsPerPack) || 1),
        packSpec: formPackSpec.trim() || undefined,
        costPrice: Math.max(0, Number(formCost) || 0),
        sellPrice: Math.max(0, Number(formSell) || 0),
        stockQty: Math.max(0, Number(formStock) || 0),
        reorderLevel: Math.max(0, Number(formReorder) || 0),
      },
      editingProduct?.id
    );
    setProductModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Warehouse Top Metrics */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Active Product SKUs</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap sm:text-xl">
            {products.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Supports bulk packs &amp; units</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Warehouse Stock Left</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-slate-900 tabular-nums whitespace-nowrap sm:text-xl">
            {totalPacks.toLocaleString()} units
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {totalPieces.toLocaleString()} individual pieces inside packs
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Stock Valuation (Sell)</div>
          <div className="mt-1.5 font-mono text-base font-semibold text-teal-700 tabular-nums whitespace-nowrap sm:text-xl">
            {formatCurrency(totalValue, currencySymbol)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Across all categories</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Low / Out of Stock</div>
          <div
            className={`mt-1.5 font-mono text-base font-semibold tabular-nums whitespace-nowrap sm:text-xl ${
              lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {lowStockCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {lowStockCount > 0 ? 'Needs restocking soon' : 'All stock levels healthy'}
          </div>
        </div>
      </section>

      {/* Product Concentration Pie Chart + Add Product */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Warehouse Product Concentration
            </h2>
            <p className="text-xs text-slate-500">
              Distribution of stock across all SKUs (click or hover a slice to inspect)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setPieMetric('quantity')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pieMetric === 'quantity'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Units
              </button>
              <button
                type="button"
                onClick={() => setPieMetric('value')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pieMetric === 'value'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Value
              </button>
            </div>
            {permissions.canManageProducts && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Product
              </button>
            )}
          </div>
        </div>

        <ConcentrationPieChart
          slices={concentrationSlices}
          metricMode={pieMetric}
          currencySymbol={currencySymbol}
        />
      </section>

      {/* Product Catalog Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-4 sm:p-5 lg:flex-row lg:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Inventory Catalog
            </h2>
            <p className="text-xs text-slate-500">
              Track bulk packs (e.g. 8–15 comforters/pack) or any individual product type
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[160px] flex-1 sm:flex-initial">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search SKU or name..."
                aria-label="Search products"
                className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none sm:w-44"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            {permissions.canManageProducts && (
              <button
                type="button"
                onClick={openAddModal}
                aria-label="Add product to stock"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Product
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Product &amp; Packing</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3 text-right">Cost</th>
                <th className="px-3 py-3 text-right">Sell Price</th>
                <th className="px-3 py-3 text-right">Stock Left</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.map((p) => {
                const status = getStockStatus(p);
                const pieces = calculateTotalIndividualPieces(p);
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        <span className="font-mono">{p.sku}</span> · {p.unitsPerPack} pcs/
                        {p.unitType.toLowerCase()}
                        {p.packSpec ? ` · ${p.packSpec}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-600">{p.category}</td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {formatCurrency(p.costPrice, currencySymbol)}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(p.sellPrice, currencySymbol)}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">
                      <div className="font-mono text-sm font-semibold text-slate-900">
                        {p.stockQty} {p.unitType}s
                      </div>
                      {p.unitsPerPack > 1 && (
                        <div className="font-mono text-[11px] text-slate-500">
                          {pieces.toLocaleString()} pcs total
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-xs font-semibold whitespace-nowrap">
                      {status === 'out' ? (
                        <span className="text-red-700">Out of Stock</span>
                      ) : status === 'low' ? (
                        <span className="text-amber-700">Low Stock</span>
                      ) : (
                        <span className="text-emerald-700">In Stock</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {permissions.canRecordRestock && (
                          <button
                            type="button"
                            onClick={() => onQuickRestock(p.id)}
                            aria-label={`Restock ${p.name}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <PackagePlus className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                            Restock
                          </button>
                        )}
                        {permissions.canManageProducts && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              aria-label={`Edit ${p.name}`}
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteProduct(p)}
                              aria-label={`Delete ${p.name}`}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Stock Movement In & Out Tracker with Day Picker */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Stock Movement (In &amp; Out)
            </h2>
            <p className="text-xs text-slate-500">
              Inspect restocks and sales dispatches for any given day
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              {(['all', 'in', 'out'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setMovementDirection(dir)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                    movementDirection === dir
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {dir === 'all' ? 'All' : dir === 'in' ? 'Stock In' : 'Stock Out'}
                </button>
              ))}
            </div>

            <input
              type="date"
              aria-label="Filter stock movement by day"
              disabled={showAllDates}
              value={movementDateFilter}
              onChange={(e) => setMovementDateFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => setShowAllDates((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                showAllDates
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {showAllDates ? 'Showing All Days' : 'Show All Days'}
            </button>
          </div>
        </div>

        {visibleMovements.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No stock movements recorded for {showAllDates ? 'any date' : movementDateFilter}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                  <th className="px-5 py-3">Date &amp; Time</th>
                  <th className="px-3 py-3">Direction</th>
                  <th className="px-3 py-3">Product</th>
                  <th className="px-3 py-3">Reason</th>
                  <th className="px-3 py-3">Recorded By</th>
                  <th className="px-5 py-3 text-right">Quantity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleMovements.map((mov) => (
                  <tr key={mov.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateForCalendar(mov.dateISO, calendarType)} · {formatShortTime(mov.timestamp)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          mov.direction === 'in' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {mov.direction === 'in' ? (
                          <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {mov.direction === 'in' ? 'IN' : 'OUT'}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-900">{mov.productName}</td>
                    <td className="px-3 py-3 text-slate-600">{mov.reason}</td>
                    <td className="px-3 py-3 text-slate-500">{mov.recordedBy}</td>
                    <td
                      className={`px-5 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        mov.direction === 'in' ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {mov.direction === 'in' ? '+' : '-'}
                      {mov.quantity} {mov.unitType}s (
                      {mov.quantity * Math.max(1, mov.unitsPerPack)} pcs)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Product Modal */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
        >
          <div className="flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <h2
                id="product-modal-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                aria-label="Close product form"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="prod-name" className="block text-xs font-medium text-slate-700">
                    Product Name
                  </label>
                  <input
                    id="prod-name"
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Velvet Comforter Pack or Ceramic Mug Set"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prod-sku" className="block text-xs font-medium text-slate-700">
                    SKU Code
                  </label>
                  <input
                    id="prod-sku"
                    type="text"
                    required
                    value={formSku}
                    onChange={(e) => setFormSku(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="prod-cat" className="block text-xs font-medium text-slate-700">
                    Category
                  </label>
                  <input
                    id="prod-cat"
                    type="text"
                    required
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    placeholder="Any category"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prod-unit" className="block text-xs font-medium text-slate-700">
                    Selling Unit Type
                  </label>
                  <select
                    id="prod-unit"
                    value={formUnitType}
                    onChange={(e) => setFormUnitType(e.target.value as UnitType)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    {UNIT_TYPES.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="prod-pcs" className="block text-xs font-medium text-slate-700">
                    Items per {formUnitType}
                  </label>
                  <input
                    id="prod-pcs"
                    type="number"
                    min="1"
                    required
                    value={formUnitsPerPack}
                    onChange={(e) => setFormUnitsPerPack(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prod-spec" className="block text-xs font-medium text-slate-700">
                  Pack Specification Note (optional)
                </label>
                <input
                  id="prod-spec"
                  type="text"
                  value={formPackSpec}
                  onChange={(e) => setFormPackSpec(e.target.value)}
                  placeholder="e.g. 8-15 comforters per pack, or single retail box"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="prod-cost" className="block text-xs font-medium text-slate-700">
                    Cost ({currencySymbol.trim()})
                  </label>
                  <input
                    id="prod-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={formCost}
                    onChange={(e) => setFormCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prod-sell" className="block text-xs font-medium text-slate-700">
                    Sell ({currencySymbol.trim()})
                  </label>
                  <input
                    id="prod-sell"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={formSell}
                    onChange={(e) => setFormSell(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prod-stock" className="block text-xs font-medium text-slate-700">
                    Stock Qty
                  </label>
                  <input
                    id="prod-stock"
                    type="number"
                    min="0"
                    required
                    value={formStock}
                    onChange={(e) => setFormStock(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prod-reorder" className="block text-xs font-medium text-slate-700">
                    Low Alert
                  </label>
                  <input
                    id="prod-reorder"
                    type="number"
                    min="0"
                    required
                    value={formReorder}
                    onChange={(e) => setFormReorder(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              </div>

              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap sm:flex-initial"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap sm:flex-initial"
                >
                  {editingProduct ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
