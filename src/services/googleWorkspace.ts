import type {
  AppUser,
  BankAccount,
  Customer,
  Product,
  StockMovement,
  StoreSettings,
  StoreState,
  Transaction,
} from '../types';
import {
  extractSpreadsheetId,
  getDefaultPermissionsForRole,
  hashPasscode,
  normalizeDateISO,
  normalizeRolePermissions,
  normalizeUserRole,
} from '../utils/ledger';

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_BASE = 'https://www.googleapis.com/drive/v3/files';
const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

const SHEET_FINGERPRINT_PREFIX = 'daybook_sheet_fingerprint_v1_';

async function fingerprintValueRanges(valueRanges: Array<{ range?: string; values?: string[][] }>): Promise<string> {
  const canonical = [...valueRanges]
    .map((item) => ({ range: item.range || '', values: item.values || [] }))
    .sort((a, b) => a.range.localeCompare(b.range));
  const bytes = new TextEncoder().encode(JSON.stringify(canonical));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

export function getRememberedSpreadsheetFingerprint(spreadsheetId: string): string {
  try { return localStorage.getItem(`${SHEET_FINGERPRINT_PREFIX}${spreadsheetId}`) || ''; }
  catch { return ''; }
}

export function rememberSpreadsheetFingerprint(spreadsheetId: string, fingerprint: string): void {
  if (!spreadsheetId || !fingerprint) return;
  try { localStorage.setItem(`${SHEET_FINGERPRINT_PREFIX}${spreadsheetId}`, fingerprint); }
  catch { /* sync preflight still protects by comparing IDs */ }
}

async function fetchSpreadsheetFingerprint(accessToken: string, spreadsheetId: string): Promise<string> {
  const tabs = ['Products', 'Transactions', 'Customers', 'BankAccounts', 'StockMovements', 'Users', 'Settings'];
  const rangesQuery = tabs.map((tab) => `ranges=${encodeURIComponent(`${tab}!A1:Z5000`)}`).join('&');
  const data = await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${rangesQuery}`,
    accessToken
  );
  return fingerprintValueRanges(data.valueRanges || []);
}

const REQUIRED_TABS = [
  'Products',
  'Transactions',
  'Customers',
  'BankAccounts',
  'StockMovements',
  'Users',
  'Settings',
] as const;

const HEADERS: Record<(typeof REQUIRED_TABS)[number], string[]> = {
  Products: [
    'id',
    'sku',
    'name',
    'category',
    'unitType',
    'unitsPerPack',
    'packSpec',
    'costPrice',
    'sellPrice',
    'stockQty',
    'reorderLevel',
    'updatedAt',
  ],
  Transactions: [
    'id',
    'timestamp',
    'dateISO',
    'type',
    'productId',
    'productName',
    'quantity',
    'unitPrice',
    'totalAmount',
    'paymentMethod',
    'bankAccountId',
    'bankAccountName',
    'customerId',
    'customerName',
    'expenseCategory',
    'notes',
    'recordedBy',
    'voidedAt',
    'voidedBy',
    'voidReason',
  ],
  Customers: [
    'id',
    'name',
    'email',
    'phone',
    'businessName',
    'creditLimit',
    'creditBalance',
    'loyaltyPoints',
    'loyaltyTier',
    'totalSpent',
    'orderCount',
    'lastOrderDate',
    'notes',
  ],
  BankAccounts: ['id', 'name', 'institution', 'type', 'accountNumberMasked', 'balance', 'updatedAt'],
  StockMovements: [
    'id',
    'timestamp',
    'dateISO',
    'productId',
    'productName',
    'unitType',
    'unitsPerPack',
    'direction',
    'quantity',
    'reason',
    'referenceId',
    'recordedBy',
    'voidedAt',
  ],
  Users: ['id', 'email', 'name', 'role', 'permissionsJson', 'active', 'addedAt', 'passcodeHash'],
  Settings: ['key', 'value'],
};

async function googleFetch(url: string, accessToken: string, options: RequestInit = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    let message = `Google API error (${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      const apiMsg = parsed?.error?.message;
      if (apiMsg) {
        message = `${apiMsg} (${res.status})`;
      }
    } catch {
      if (errText) message = `${errText} (${res.status})`;
    }
    throw new Error(message);
  }
  return res.json();
}

export async function connectExistingDayBookSpreadsheet(
  accessToken: string,
  spreadsheetInput?: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string; created: boolean }> {
  const parsedId = extractSpreadsheetId(spreadsheetInput || '');
  if (parsedId) {
    const meta = await getSpreadsheetMetadata(accessToken, parsedId);
    return {
      spreadsheetId: meta.spreadsheetId,
      spreadsheetUrl: meta.spreadsheetUrl,
      title: meta.title,
      created: false,
    };
  }

  // Never silently select an arbitrary spreadsheet from Drive. The previous
  // fallback to files[0] could attach DayBook to an unrelated workbook and
  // later write DayBook tabs into it. Require an unambiguous DayBook match.
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false and name contains 'DayBook'`
  );
  let search: any;
  try {
    search = await googleFetch(
      `${DRIVE_BASE}?q=${q}&fields=files(id,name,webViewLink)&orderBy=modifiedTime desc&pageSize=50&includeItemsFromAllDrives=true&supportsAllDrives=true`,
      accessToken
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Drive search failed.';
    throw new Error(`DayBook could not safely identify an existing spreadsheet in Drive (${message}). Paste the exact Spreadsheet ID/link, or reconnect Google and try again. No spreadsheet was changed.`);
  }

  const files: Array<{ id: string; name: string; webViewLink?: string }> = search.files || [];
  const exactMatches = files.filter((file) => file.name.trim().toLowerCase() === 'daybook store database');
  const candidates = exactMatches.length > 0
    ? exactMatches
    : files.filter((file) => /daybook/i.test(file.name) && !/backup/i.test(file.name));

  if (candidates.length > 1) {
    throw new Error('More than one DayBook spreadsheet was found in this Drive. Paste the exact Spreadsheet ID or link so DayBook does not connect to the wrong business file.');
  }
  const preferred = candidates[0];
  if (!preferred) {
    throw new Error(
      'No unambiguous DayBook spreadsheet was found in your Drive. For Staff joining a store sheet, paste the Spreadsheet ID or link shared by your Admin. For Store Owners, choose Create New Sheet.'
    );
  }

  return {
    spreadsheetId: preferred.id,
    spreadsheetUrl:
      preferred.webViewLink || `https://docs.google.com/spreadsheets/d/${preferred.id}`,
    title: preferred.name,
    created: false,
  };
}

export async function createNewDayBookSpreadsheet(
  accessToken: string,
  title = 'DayBook Store Database'
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string; created: boolean }> {
  const cleanTitle = title.trim() || 'DayBook Store Database';
  // Fail closed if a same-named workbook is already visible to this app. Drive
  // permits duplicate filenames, and users should not create a second workspace
  // by accident. Intentional second stores should have distinct names.
  const escapedTitle = cleanTitle.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const duplicateQuery = encodeURIComponent(
    `name = '${escapedTitle}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  let duplicateSearch: any;
  try {
    duplicateSearch = await googleFetch(
      `${DRIVE_BASE}?q=${duplicateQuery}&fields=files(id,name)&pageSize=10`,
      accessToken
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Drive search failed.';
    throw new Error(`DayBook could not check for an existing spreadsheet before creation (${message}). Creation was stopped for safety. Reconnect Google or choose a distinct store name.`);
  }
  const sameNameFiles: Array<{ id: string; name: string }> = duplicateSearch.files || [];
  if (sameNameFiles.length > 0) {
    throw new Error(`A spreadsheet named "${cleanTitle}" already exists in this Drive. Nothing was replaced. Choose Continue Existing Sheet and select that workbook, or choose a different name only when you intend to create a separate business.`);
  }

  const created = await googleFetch(SHEETS_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: cleanTitle },
      sheets: REQUIRED_TABS.map((tab) => ({ properties: { title: tab } })),
    }),
  });

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}`,
    title: created.properties?.title || cleanTitle,
    created: true,
  };
}

export async function findOrCreateDayBookSpreadsheet(
  accessToken: string,
  title = 'DayBook Store Database'
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string; created: boolean }> {
  const q = encodeURIComponent(
    `name = '${title.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  const search = await googleFetch(
    `${DRIVE_BASE}?q=${q}&fields=files(id,name,webViewLink)&orderBy=modifiedTime desc`,
    accessToken
  );

  if (Array.isArray(search.files) && search.files.length > 0) {
    const existing = search.files[0];
    return {
      spreadsheetId: existing.id,
      spreadsheetUrl: existing.webViewLink || `https://docs.google.com/spreadsheets/d/${existing.id}`,
      title: existing.name,
      created: false,
    };
  }

  return createNewDayBookSpreadsheet(accessToken, title);
}

export async function getSpreadsheetMetadata(accessToken: string, spreadsheetId: string) {
  const data = await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    accessToken
  );
  const tabNames: string[] = (data.sheets || []).map((s: any) => s.properties?.title).filter(Boolean);
  return {
    spreadsheetId: data.spreadsheetId as string,
    spreadsheetUrl:
      (data.spreadsheetUrl as string) ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}`,
    title: (data.properties?.title as string) || 'DayBook Store Database',
    tabNames,
  };
}

async function ensureRequiredTabs(accessToken: string, spreadsheetId: string): Promise<string[]> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const missing = REQUIRED_TABS.filter((tab) => !meta.tabNames.includes(tab));

  if (missing.length > 0) {
    await googleFetch(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missing.map((title) => ({
          addSheet: { properties: { title } },
        })),
      }),
    });
  }
  return [...meta.tabNames, ...missing];
}

async function getSheetGridDetails(accessToken: string, spreadsheetId: string): Promise<Map<string, { sheetId: number; rowCount: number }>> {
  const data = await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets(properties(sheetId,title,gridProperties(rowCount)))`,
    accessToken
  );
  const details = new Map<string, { sheetId: number; rowCount: number }>();
  for (const sheet of data.sheets || []) {
    const properties = sheet.properties || {};
    if (typeof properties.title === 'string' && Number.isInteger(properties.sheetId)) {
      details.set(properties.title, {
        sheetId: Number(properties.sheetId),
        rowCount: Math.max(1, Number(properties.gridProperties?.rowCount) || 1000),
      });
    }
  }
  return details;
}

export type SheetTabName = 'Products' | 'Transactions' | 'Customers' | 'BankAccounts' | 'StockMovements' | 'Users';
export interface PushStateOptions {
  /** Set only for a user-confirmed removal from an explicitly editable collection. */
  allowRemovedIds?: Partial<Record<SheetTabName, boolean>>;
  /** Force a Drive copy before a destructive removal. */
  forceBackup?: boolean;
}

export interface PushStateResult {
  backupName?: string;
  backupWarning?: string;
}

const backupDateBySheet = new Map<string, string>();

async function createDriveBackupIfNeeded(
  accessToken: string,
  spreadsheetId: string,
  title: string,
  hasExistingRows: boolean,
  force: boolean
): Promise<PushStateResult> {
  if (!hasExistingRows) return {};
  const today = new Date().toISOString().slice(0, 10);
  const storageKey = `daybook_drive_backup_date_${spreadsheetId}`;
  let lastBackupDate = backupDateBySheet.get(spreadsheetId) || '';
  try { lastBackupDate = localStorage.getItem(storageKey) || lastBackupDate; } catch { /* use in-memory date */ }
  if (!force && lastBackupDate === today) return {};

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeTitle = (title || 'DayBook').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
  const backupName = `${safeTitle} - Backup ${stamp}`;
  try {
    await googleFetch(
      `${DRIVE_BASE}/${encodeURIComponent(spreadsheetId)}/copy?fields=id,name`,
      accessToken,
      { method: 'POST', body: JSON.stringify({ name: backupName }) }
    );
    backupDateBySheet.set(spreadsheetId, today);
    try { localStorage.setItem(storageKey, today); } catch { /* backup itself succeeded */ }
    return { backupName };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown Drive backup error';
    return { backupWarning: `Automatic Drive backup could not be created: ${message}` };
  }
}

export async function pushStateToSheets(
  accessToken: string,
  spreadsheetId: string,
  state: StoreState,
  options: PushStateOptions = {}
): Promise<PushStateResult> {
  await ensureRequiredTabs(accessToken, spreadsheetId);

  // Strong preflight: compare record IDs, not just row counts. A partial local
  // cache must never silently remove cloud records. Transactions and stock
  // movements are append-only/voidable and cannot be physically removed.
  const localByTab: Record<SheetTabName, string[]> = {
    Products: state.products.map((item) => item.id),
    Transactions: state.transactions.map((item) => item.id),
    Customers: state.customers.map((item) => item.id),
    BankAccounts: state.bankAccounts.map((item) => item.id),
    StockMovements: state.stockMovements.map((item) => item.id),
    Users: state.users.map((item) => item.id),
  };
  const preflightTabs = Object.keys(localByTab) as SheetTabName[];
  // Include Settings as well so the fingerprint has the same seven ranges as
  // pullStateFromSheets/fetchSpreadsheetFingerprint on every device.
  const fingerprintTabs = [...preflightTabs, 'Settings'];
  const preflightQuery = fingerprintTabs
    .map((tab) => `ranges=${encodeURIComponent(`${tab}!A1:Z5000`)}`)
    .join('&');
  const preflight = await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${preflightQuery}`,
    accessToken
  );
  const remoteIdsByTab = new Map<string, string[]>();
  for (const valueRange of preflight.valueRanges || []) {
    const tabName = String(valueRange.range || '').split('!')[0].replace(/'/g, '');
    remoteIdsByTab.set(tabName, (valueRange.values || []).slice(1).map((row: string[]) => String(row?.[0] || '')).filter(Boolean));
  }
  const currentRemoteFingerprint = await fingerprintValueRanges(preflight.valueRanges || []);
  const lastKnownFingerprint = getRememberedSpreadsheetFingerprint(spreadsheetId);
  const remoteHasTrackedRecords = preflightTabs.some((tab) => (remoteIdsByTab.get(tab) || []).length > 0);
  if (!lastKnownFingerprint && remoteHasTrackedRecords) {
    throw new Error('Safety stop: this device has no saved baseline for this populated spreadsheet. Pull the latest Google Sheet first; no records were written.');
  }
  if (lastKnownFingerprint && currentRemoteFingerprint !== lastKnownFingerprint) {
    throw new Error('Sync conflict detected: this Google Sheet has changed since this device last synchronized. Your local changes were kept. Pull the latest sheet and reconcile the differences before trying again.');
  }

  const blocked = preflightTabs.flatMap((tab) => {
    const remoteIds = remoteIdsByTab.get(tab) || [];
    const localIds = new Set(localByTab[tab]);
    const missing = remoteIds.filter((id) => !localIds.has(id));
    const removalsAllowed = Boolean(options.allowRemovedIds?.[tab]) &&
      (tab === 'Products' || tab === 'Customers' || tab === 'BankAccounts' || tab === 'Users');
    return missing.length && !removalsAllowed ? [{ tab, count: missing.length }] : [];
  });
  if (blocked.length) {
    throw new Error(
      `Safety stop: this device is missing existing Google Sheets records (${blocked.map((x) => `${x.tab}: ${x.count}`).join(', ')}). Nothing was overwritten. Pull the latest sheet and resolve the difference before syncing.`
    );
  }

  const remoteHasRows = [...remoteIdsByTab.values()].some((ids) => ids.length > 0);
  const remoteHasBusinessRows = ['Products', 'Transactions', 'Customers', 'BankAccounts', 'StockMovements']
    .some((tab) => (remoteIdsByTab.get(tab) || []).length > 0);
  const localHasBusinessRows = state.products.length + state.transactions.length + state.customers.length + state.bankAccounts.length + state.stockMovements.length > 0;
  const forceBackup = Boolean(
    options.forceBackup ||
    (options.allowRemovedIds && Object.values(options.allowRemovedIds).some(Boolean))
  );
  let backupResult = await createDriveBackupIfNeeded(
    accessToken,
    spreadsheetId,
    state.settings.businessName || state.settings.spreadsheetTitle || 'DayBook',
    remoteHasRows,
    forceBackup
  );
  if (forceBackup && backupResult.backupWarning) {
    throw new Error(`${backupResult.backupWarning} The requested deletion was not synchronized. Nothing was removed from Google Sheets.`);
  }
  const productRows = [
    HEADERS.Products,
    ...state.products.map((p) => [
      p.id,
      p.sku,
      p.name,
      p.category,
      p.unitType,
      p.unitsPerPack,
      p.packSpec || '',
      p.costPrice,
      p.sellPrice,
      p.stockQty,
      p.reorderLevel,
      p.updatedAt,
    ]),
  ];

  const transactionRows = [
    HEADERS.Transactions,
    ...state.transactions.map((t) => [
      t.id,
      t.timestamp,
      t.dateISO,
      t.type,
      t.productId || '',
      t.productName || '',
      t.quantity ?? '',
      t.unitPrice ?? '',
      t.totalAmount,
      t.paymentMethod,
      t.bankAccountId || '',
      t.bankAccountName || '',
      t.customerId || '',
      t.customerName || '',
      t.expenseCategory || '',
      t.notes,
      t.recordedBy,
      t.voidedAt || '',
      t.voidedBy || '',
      t.voidReason || '',
    ]),
  ];

  const customerRows = [
    HEADERS.Customers,
    ...state.customers.map((c) => [
      c.id,
      c.name,
      c.email,
      c.phone,
      c.businessName || '',
      c.creditLimit,
      c.creditBalance,
      c.loyaltyPoints,
      c.loyaltyTier,
      c.totalSpent,
      c.orderCount,
      c.lastOrderDate,
      c.notes || '',
    ]),
  ];

  const bankRows = [
    HEADERS.BankAccounts,
    ...state.bankAccounts.map((b) => [
      b.id,
      b.name,
      b.institution,
      b.type,
      b.accountNumberMasked,
      b.balance,
      b.updatedAt,
    ]),
  ];

  const movementRows = [
    HEADERS.StockMovements,
    ...state.stockMovements.map((m) => [
      m.id,
      m.timestamp,
      m.dateISO,
      m.productId,
      m.productName,
      m.unitType,
      m.unitsPerPack,
      m.direction,
      m.quantity,
      m.reason,
      m.referenceId,
      m.recordedBy,
      m.voidedAt || '',
    ]),
  ];

  const userRows = [
    HEADERS.Users,
    ...state.users.map((u) => [
      u.id,
      u.email,
      u.name,
      u.role,
      JSON.stringify(u.permissions),
      String(u.active),
      u.addedAt,
      u.passcodeHash || '',
    ]),
  ];

  const settingsRows = [
    HEADERS.Settings,
    ['businessName', state.settings.businessName],
    ['currencySymbol', state.settings.currencySymbol],
    ['currencyCode', state.settings.currencyCode],
    ['calendarType', state.settings.calendarType || 'gregorian'],
    ['autoSyncIntervalSec', String(state.settings.autoSyncIntervalSec)],
    ['defaultLowStockThreshold', String(state.settings.defaultLowStockThreshold)],
    ['notifications', JSON.stringify(state.settings.notifications)],
  ];

  // Replace all seven tabs in one Sheets batchUpdate. Unlike the old two-call
  // values:batchUpdate + values:batchClear sequence, batchUpdate applies its
  // requests atomically: either every tab is updated/truncated or none is.
  const rowsByTab: Record<(typeof REQUIRED_TABS)[number], unknown[][]> = {
    Products: productRows,
    Transactions: transactionRows,
    Customers: customerRows,
    BankAccounts: bankRows,
    StockMovements: movementRows,
    Users: userRows,
    Settings: settingsRows,
  };
  const gridDetails = await getSheetGridDetails(accessToken, spreadsheetId);
  const requests: Array<Record<string, unknown>> = [];
  for (const tab of REQUIRED_TABS) {
    const details = gridDetails.get(tab);
    if (!details) throw new Error(`Google Sheets tab "${tab}" could not be found. No data was written.`);
    const rows = rowsByTab[tab];
    if (rows.length > details.rowCount) {
      requests.push({
        appendDimension: {
          sheetId: details.sheetId,
          dimension: 'ROWS',
          length: rows.length - details.rowCount,
        },
      });
    }
    const updateRows = rows.map((row) => ({
      values: Array.from({ length: 26 }, (_, columnIndex) => {
        const value = row[columnIndex];
        if (value === undefined || value === null || value === '') return {};
        if (typeof value === 'number' && Number.isFinite(value)) {
          return { userEnteredValue: { numberValue: value } };
        }
        return { userEnteredValue: { stringValue: String(value) } };
      }),
    }));
    requests.push({
      updateCells: {
        range: {
          sheetId: details.sheetId,
          startRowIndex: 0,
          endRowIndex: rows.length,
          startColumnIndex: 0,
          endColumnIndex: 26,
        },
        rows: updateRows,
        fields: 'userEnteredValue',
      },
    });
    if (details.rowCount > rows.length) {
      requests.push({
        deleteDimension: {
          range: {
            sheetId: details.sheetId,
            dimension: 'ROWS',
            startIndex: rows.length,
            endIndex: details.rowCount,
          },
        },
      });
    }
  }
  await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ requests }) }
  );

  // The first real business data added to an initially empty workbook needs a
  // post-write copy; a pre-write copy would only contain setup tabs and a user.
  if (!remoteHasBusinessRows && localHasBusinessRows) {
    backupResult = await createDriveBackupIfNeeded(
      accessToken,
      spreadsheetId,
      state.settings.businessName || state.settings.spreadsheetTitle || 'DayBook',
      true,
      true
    );
  }

  const updatedFingerprint = await fetchSpreadsheetFingerprint(accessToken, spreadsheetId);
  rememberSpreadsheetFingerprint(spreadsheetId, updatedFingerprint);
  return backupResult;
}

export async function pullStateFromSheets(
  accessToken: string,
  spreadsheetId: string,
  fallbackSettings: StoreSettings
): Promise<Partial<StoreState> & { hasData: boolean; remoteFingerprint?: string }> {
  await ensureRequiredTabs(accessToken, spreadsheetId);
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTabs = [...REQUIRED_TABS];

  const rangesQuery = existingTabs.map((t) => `ranges=${encodeURIComponent(`${t}!A1:Z5000`)}`).join('&');
  const data = await googleFetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${rangesQuery}`,
    accessToken
  );
  const remoteFingerprint = await fingerprintValueRanges(data.valueRanges || []);

  const rangeMap = new Map<string, string[][]>();
  for (const vr of data.valueRanges || []) {
    const tabName = String(vr.range || '').split('!')[0].replace(/'/g, '');
    rangeMap.set(tabName, vr.values || []);
  }

  const prodRows = (rangeMap.get('Products') || []).slice(1).filter((r) => r[0]);
  const txRows = (rangeMap.get('Transactions') || []).slice(1).filter((r) => r[0]);
  const userRows = (rangeMap.get('Users') || []).slice(1).filter((r) => r[0]);
  const bankRows = (rangeMap.get('BankAccounts') || []).slice(1).filter((r) => r[0]);
  const settingsDataRows = (rangeMap.get('Settings') || []).slice(1).filter((r) => r[0]);
  if (
    prodRows.length === 0 &&
    txRows.length === 0 &&
    userRows.length === 0 &&
    bankRows.length === 0 &&
    (rangeMap.get('Customers') || []).slice(1).filter((r) => r[0]).length === 0 &&
    (rangeMap.get('StockMovements') || []).slice(1).filter((r) => r[0]).length === 0 &&
    settingsDataRows.length === 0
  ) {
    return { hasData: false, remoteFingerprint };
  }

  const products: Product[] = prodRows
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      sku: r[1] || '',
      name: r[2] || 'Unnamed Item',
      category: r[3] || 'General',
      unitType: (r[4] as Product['unitType']) || 'Unit',
      unitsPerPack: Number(r[5]) || 1,
      packSpec: r[6] || undefined,
      costPrice: Number(r[7]) || 0,
      sellPrice: Number(r[8]) || 0,
      stockQty: Number(r[9]) || 0,
      reorderLevel: Number(r[10]) || 5,
      updatedAt: r[11] || new Date().toISOString(),
    }));

  const transactions: Transaction[] = (rangeMap.get('Transactions') || [])
    .slice(1)
    .filter((r) => r[0])
    .map((r) => {
      const timestamp = r[1] || new Date().toISOString();
      return {
        id: r[0],
        timestamp,
        dateISO: normalizeDateISO(r[2], timestamp),
        type: (r[3] as Transaction['type']) || 'sale',
        productId: r[4] || undefined,
        productName: r[5] || undefined,
        quantity: r[6] !== '' && r[6] !== undefined ? Number(r[6]) : undefined,
        unitPrice: r[7] !== '' && r[7] !== undefined ? Number(r[7]) : undefined,
        totalAmount: Number(r[8]) || 0,
        paymentMethod: (r[9] as Transaction['paymentMethod']) || 'cash',
        bankAccountId: r[10] || undefined,
        bankAccountName: r[11] || undefined,
        customerId: r[12] || undefined,
        customerName: r[13] || undefined,
        expenseCategory: r[14] || undefined,
        notes: r[15] || '',
        recordedBy: r[16] || 'User',
        voidedAt: r[17] || undefined,
        voidedBy: r[18] || undefined,
        voidReason: r[19] || undefined,
      };
    });

  const customers: Customer[] = (rangeMap.get('Customers') || [])
    .slice(1)
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      name: r[1] || 'Customer',
      email: r[2] || '',
      phone: r[3] || '',
      businessName: r[4] || undefined,
      creditLimit: Number(r[5]) || 0,
      creditBalance: Number(r[6]) || 0,
      loyaltyPoints: Number(r[7]) || 0,
      loyaltyTier: (r[8] as Customer['loyaltyTier']) || 'Bronze',
      totalSpent: Number(r[9]) || 0,
      orderCount: Number(r[10]) || 0,
      lastOrderDate: r[11] || '',
      notes: r[12] || undefined,
    }));

  const bankAccounts: BankAccount[] = (rangeMap.get('BankAccounts') || [])
    .slice(1)
    .filter((r) => r[0])
    .map((r) => ({
      id: r[0],
      name: r[1] || 'Account',
      institution: r[2] || 'Bank',
      type: (r[3] as BankAccount['type']) || 'bank',
      accountNumberMasked: r[4] || '',
      balance: Number(r[5]) || 0,
      updatedAt: r[6] || new Date().toISOString(),
    }));

  const stockMovements: StockMovement[] = (rangeMap.get('StockMovements') || [])
    .slice(1)
    .filter((r) => r[0])
    .map((r) => {
      const timestamp = r[1] || '';
      return {
        id: r[0],
        timestamp,
        dateISO: normalizeDateISO(r[2], timestamp),
        productId: r[3] || '',
        productName: r[4] || '',
        unitType: (r[5] as StockMovement['unitType']) || 'Unit',
        unitsPerPack: Number(r[6]) || 1,
        direction: (r[7] as 'in' | 'out') || 'out',
        quantity: Number(r[8]) || 0,
        reason: (r[9] as StockMovement['reason']) || 'Sale',
        referenceId: r[10] || '',
        recordedBy: r[11] || 'User',
        voidedAt: r[12] || undefined,
      };
    });

  const users: AppUser[] = (rangeMap.get('Users') || [])
    .slice(1)
    .filter((r) => r[0])
    .map((r) => {
      const role = normalizeUserRole(r[3]);
      let rawPermissions: unknown;
      try { rawPermissions = r[4] ? JSON.parse(r[4]) : undefined; } catch { rawPermissions = undefined; }
      const permissions = normalizeRolePermissions(role, rawPermissions);
      const legacyDemoHashes = new Set([hashPasscode('admin123'), hashPasscode('manager123'), hashPasscode('staff123')]);
      const storedHash = r[7] || undefined;
      return {
        id: r[0],
        email: r[1] || '',
        name: r[2] || '',
        role,
        permissions,
        active: String(r[5]).toLowerCase() !== 'false',
        addedAt: r[6] || '',
        passcodeHash: storedHash && !legacyDemoHashes.has(storedHash) ? storedHash : undefined,
      };
    });

  const settingsEntries = new Map<string, string>();
  for (const row of (rangeMap.get('Settings') || []).slice(1)) {
    if (row[0]) settingsEntries.set(row[0], row[1] || '');
  }

  let notifications = fallbackSettings.notifications;
  try {
    const rawNotif = settingsEntries.get('notifications');
    if (rawNotif) notifications = { ...notifications, ...JSON.parse(rawNotif) };
  } catch {
    // fallback
  }

  const settings: StoreSettings = {
    ...fallbackSettings,
    businessName: settingsEntries.get('businessName') || fallbackSettings.businessName,
    currencySymbol: settingsEntries.get('currencySymbol') || fallbackSettings.currencySymbol,
    currencyCode: settingsEntries.get('currencyCode') || fallbackSettings.currencyCode,
    calendarType: (settingsEntries.get('calendarType') === 'ethiopian' ? 'ethiopian' : 'gregorian'),
    autoSyncIntervalSec:
      Number(settingsEntries.get('autoSyncIntervalSec')) || fallbackSettings.autoSyncIntervalSec,
    defaultLowStockThreshold:
      Number(settingsEntries.get('defaultLowStockThreshold')) ||
      fallbackSettings.defaultLowStockThreshold,
    spreadsheetId: meta.spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl,
    spreadsheetTitle: meta.title,
    notifications,
  };

  return {
    hasData: true,
    remoteFingerprint,
    products,
    transactions,
    customers,
    bankAccounts,
    stockMovements,
    users,
    settings,
  };
}

function encodeBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailNotification(
  accessToken: string,
  to: string,
  subject: string,
  bodyText: string
): Promise<void> {
  // User-supplied text must not be able to inject additional MIME headers.
  if (/[\r\n]/.test(to) || /[\r\n]/.test(subject)) {
    throw new Error('Email recipient and subject must not contain line breaks.');
  }
  const safeTo = to.trim();
  const safeSubject = subject.trim();
  if (!safeTo || !safeSubject) throw new Error('Email recipient and subject are required.');
  const mime = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'Content-Type: text/plain; charset=UTF-8',
    'MIME-Version: 1.0',
    '',
    bodyText,
  ].join('\r\n');

  const raw = encodeBase64Url(mime);
  await googleFetch(GMAIL_SEND_URL, accessToken, {
    method: 'POST',
    body: JSON.stringify({ raw }),
  });
}
