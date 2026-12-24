import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Cloud,
  CloudOff,
  CheckCircle2,
  Home,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { ActionModal, type ActionSubmission } from './components/ActionModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomersView } from './components/CustomersView';
import { HomeView } from './components/HomeView';
import { InventoryView } from './components/InventoryView';
import { LoginScreen } from './components/LoginScreen';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallControls';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { createBlankStoreState, createInitialSeedState } from './data/seedData';
import {
  formatGoogleWorkspaceError,
  getWorkspaceAccessToken,
  initGoogleAuth,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from './services/googleAuth';
import {
  connectExistingDayBookSpreadsheet,
  createNewDayBookSpreadsheet,
  getSpreadsheetMetadata,
  getRememberedSpreadsheetFingerprint,
  rememberSpreadsheetFingerprint,
  pullStateFromSheets,
  pushStateToSheets,
  sendGmailNotification,
  type PushStateOptions,
} from './services/googleWorkspace';
import { loadLatestIndexedDbSnapshot, saveIndexedDbSnapshot } from './services/localBackup';
import type {
  AppUser,
  BankAccount,
  ConfirmPromptState,
  Customer,
  GoogleLoginOptions,
  PageId,
  Product,
  StockMovement,
  StoreState,
  Transaction,
  TransactionType,
  UnitType,
  UserRole,
} from './types';
import {
  calculateLoyaltyTier,
  calculatePointsEarned,
  cancelTransactionInState,
  getDefaultPermissionsForRole,
  normalizeRolePermissions,
  normalizeUserRole,
  getTodayISO,
  hashPasscode,
  hashPasscodeSecure,
  verifyUserPasscodeSecure,
} from './utils/ledger';

const LOCAL_STORAGE_KEY = 'daybook_store_state_v1';
const LAST_AUTH_PREFS_KEY = 'daybook_last_auth_prefs_v1';
const DIRTY_SYNC_KEY = 'daybook_sheets_sync_pending_v1';
const DIRTY_SYNC_SHEET_KEY = 'daybook_sheets_sync_pending_sheet_v1';
const DIRTY_SYNC_OPTIONS_KEY = 'daybook_sheets_sync_pending_options_v1';
const LOCAL_BACKUP_PREFIX = 'daybook_local_recovery_v1_';
const ACTIVE_SHEET_ID_KEY = 'daybook_active_sheet_id_v1';

function safeStorageGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

const QUICK_UNIT_TYPES: UnitType[] = ['Pack', 'Box', 'Carton', 'Piece', 'Set', 'Kg', 'Unit'];

interface LastAuthPrefs {
  method: 'google' | 'password';
  identifier?: string;
}

function loadLastAuthPrefs(): LastAuthPrefs {
  try {
    const raw = safeStorageGet(LAST_AUTH_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LastAuthPrefs;
      if (parsed && (parsed.method === 'google' || parsed.method === 'password')) {
        return parsed;
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return { method: 'google' };
}

function saveLastAuthPrefs(prefs: LastAuthPrefs) {
  try {
    localStorage.setItem(LAST_AUTH_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function saveStateLocallyWithBackup(nextState: StoreState): boolean {
  try {
    const nextRaw = JSON.stringify(nextState);
    const nextSheetId = nextState.settings.spreadsheetId || 'unlinked';
    const sheetStorageKey = `${LOCAL_STORAGE_KEY}_${nextSheetId}`;
    const previousRaw = localStorage.getItem(sheetStorageKey) || (() => {
      const globalRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
      try {
        const parsed = globalRaw ? JSON.parse(globalRaw) as StoreState : null;
        return parsed?.settings?.spreadsheetId === nextState.settings.spreadsheetId ? globalRaw : null;
      } catch { return null; }
    })();
    if (previousRaw && previousRaw !== nextRaw && previousRaw.length < 700_000) {
      try {
        const backupKey = `${LOCAL_BACKUP_PREFIX}${nextSheetId}`;
        const backups = JSON.parse(localStorage.getItem(backupKey) || '[]') as Array<{ savedAt: string; state: string }>;
        if (!backups.length || backups[backups.length - 1].state !== previousRaw) {
          backups.push({ savedAt: new Date().toISOString(), state: previousRaw });
          localStorage.setItem(backupKey, JSON.stringify(backups.slice(-5)));
        }
      } catch {
        // Keep saving the current state even if an older recovery snapshot is malformed.
      }
    }
    localStorage.setItem(sheetStorageKey, nextRaw);
    if (nextSheetId !== 'unlinked') localStorage.setItem(ACTIVE_SHEET_ID_KEY, nextSheetId);
    localStorage.setItem(LOCAL_STORAGE_KEY, nextRaw);
    return true;
  } catch {
    // The browser can reject storage when quota is exhausted or private storage is disabled.
    return false;
  }
}

function isBusinessStateEmpty(state: StoreState): boolean {
  return !state.products.length && !state.transactions.length && !state.customers.length &&
    !state.bankAccounts.length && !state.stockMovements.length && !state.users.length;
}

function loadPendingSyncOptions(): PushStateOptions {
  try {
    const raw = safeStorageGet(DIRTY_SYNC_OPTIONS_KEY);
    return raw ? JSON.parse(raw) as PushStateOptions : {};
  } catch { return {}; }
}

function mergeAndStorePendingSyncOptions(incoming: PushStateOptions = {}): PushStateOptions {
  const previous = loadPendingSyncOptions();
  const merged: PushStateOptions = {
    forceBackup: Boolean(previous.forceBackup || incoming.forceBackup),
    allowRemovedIds: { ...(previous.allowRemovedIds || {}) },
  };
  for (const [tab, allowed] of Object.entries(incoming.allowRemovedIds || {})) {
    if (allowed) merged.allowRemovedIds![tab as keyof NonNullable<PushStateOptions['allowRemovedIds']>] = true;
  }
  try {
    if (merged.forceBackup || Object.values(merged.allowRemovedIds || {}).some(Boolean)) {
      localStorage.setItem(DIRTY_SYNC_OPTIONS_KEY, JSON.stringify(merged));
    }
  } catch { /* the data-save warning is surfaced separately */ }
  return merged;
}

function mergeById<T extends { id: string }>(localItems: T[], remoteItems: T[]): T[] {
  const merged = new Map(remoteItems.map((item) => [item.id, item]));
  // Local edits win for matching IDs; remote-only records are retained.
  for (const item of localItems) merged.set(item.id, item);
  return [...merged.values()];
}

function mergeUsersByEmail(localUsers: AppUser[], remoteUsers: AppUser[]): AppUser[] {
  const merged = new Map(remoteUsers.map((user) => [user.email.toLowerCase(), user]));
  for (const user of localUsers) merged.set(user.email.toLowerCase(), user);
  return [...merged.values()];
}

function ensureAtLeastOneBankAccount(accounts: BankAccount[]): BankAccount[] {
  if (accounts.length > 0) return accounts;
  return [
    {
      id: 'acc-cash',
      name: 'Showroom Cash Register',
      institution: 'On-Site Till',
      type: 'cash',
      accountNumberMasked: 'Drawer #1',
      balance: 0,
      updatedAt: new Date().toISOString(),
    },
  ];
}

function loadInitialState(): StoreState {
  try {
    const activeSheetId = localStorage.getItem(ACTIVE_SHEET_ID_KEY);
    const sheetRaw = activeSheetId ? localStorage.getItem(`${LOCAL_STORAGE_KEY}_${activeSheetId}`) : null;
    const raw = sheetRaw || localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoreState;
      if (sheetRaw && parsed?.settings?.spreadsheetId !== activeSheetId) {
        throw new Error('The active sheet cache does not match its spreadsheet ID.');
      }
      if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.bankAccounts)) {
        const insecureDemoHashes = new Set([
          hashPasscode('admin123'),
          hashPasscode('manager123'),
          hashPasscode('staff123'),
        ]);
        const users = (parsed.users || []).map((u) => {
          const role = normalizeUserRole(u.role);
          const permissions = normalizeRolePermissions(role, u.permissions);
          // Remove known demo credentials from existing browser caches.
          const passcodeHash = u.passcodeHash && !insecureDemoHashes.has(u.passcodeHash)
            ? u.passcodeHash
            : undefined;
          return { ...u, role, permissions, passcodeHash };
        });
        return {
          ...parsed,
          bankAccounts: ensureAtLeastOneBankAccount(parsed.bankAccounts),
          users,
        };
      }
    }
  } catch {
    // Ignore corrupted local storage; start with an empty unlinked workspace.
  }
  const blank = createBlankStoreState('', 'Local Workspace');
  return { ...blank, users: [], products: [], customers: [], transactions: [], stockMovements: [], emailLogs: [] };
}

export default function App() {
  const [state, setState] = useState<StoreState>(() => loadInitialState());
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const stateEditedSinceMountRef = useRef(false);
  const [activePage, setActivePage] = useState<PageId>('home');
  const [lastAuthPrefs, setLastAuthPrefs] = useState<LastAuthPrefs>(() => loadLastAuthPrefs());

  // Always require the store password after a page reload. The workspace data remains cached locally.
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(() => safeStorageGet(DIRTY_SYNC_KEY) === '1' && (!safeStorageGet(DIRTY_SYNC_SHEET_KEY) || safeStorageGet(DIRTY_SYNC_SHEET_KEY) === state.settings.spreadsheetId));
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{ text: string; tone: 'ok' | 'err' } | null>(
    null
  );
  const storageWarningShownRef = useRef(false);
  const lastSyncErrorRef = useRef('');
  const pendingPushCountRef = useRef(0);

  // Refs prevent background 30s sync from overwriting local edits before push completes
  const hasUnsyncedChangesRef = useRef(safeStorageGet(DIRTY_SYNC_KEY) === '1' && (!safeStorageGet(DIRTY_SYNC_SHEET_KEY) || safeStorageGet(DIRTY_SYNC_SHEET_KEY) === state.settings.spreadsheetId));
  const dirtyRevisionRef = useRef(0);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const isConnectingWorkspaceRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const isSyncingRef = useRef(false);
  const settingsRef = useRef(state.settings);
  settingsRef.current = state.settings;

  const markDirtySync = useCallback((spreadsheetId = '', options: PushStateOptions = {}) => {
    dirtyRevisionRef.current += 1;
    hasUnsyncedChangesRef.current = true;
    setHasUnsyncedChanges(true);
    try {
      localStorage.setItem(DIRTY_SYNC_KEY, '1');
      if (spreadsheetId) localStorage.setItem(DIRTY_SYNC_SHEET_KEY, spreadsheetId);
      const mergedOptions = mergeAndStorePendingSyncOptions(options);
      if (mergedOptions.forceBackup || Object.values(mergedOptions.allowRemovedIds || {}).some(Boolean)) {
        localStorage.setItem(DIRTY_SYNC_OPTIONS_KEY, JSON.stringify(mergedOptions));
      }
    } catch { /* storage may be full */ }
    return dirtyRevisionRef.current;
  }, []);

  const clearDirtySync = useCallback(() => {
    hasUnsyncedChangesRef.current = false;
    setHasUnsyncedChanges(false);
    try {
      localStorage.removeItem(DIRTY_SYNC_KEY);
      localStorage.removeItem(DIRTY_SYNC_SHEET_KEY);
      localStorage.removeItem(DIRTY_SYNC_OPTIONS_KEY);
    } catch { /* ignore */ }
  }, []);

  // Every cloud write, including first-sheet initialization and manual sync,
  // passes through one queue. This prevents an older initialization snapshot
  // finishing after and overwriting a newer sale/customer update.
  const queuePushToSheets = useCallback((
    accessToken: string,
    spreadsheetId: string,
    nextState: StoreState,
    options: PushStateOptions = {},
    shouldRun?: () => boolean
  ) => {
    const task = syncQueueRef.current.then(() => {
      if (shouldRun && !shouldRun()) return null;
      return pushStateToSheets(accessToken, spreadsheetId, nextState, options);
    });
    syncQueueRef.current = task.then(() => undefined, () => undefined);
    return task;
  }, []);

  // Action modal state
  const [actionModal, setActionModal] = useState<{
    open: boolean;
    type: TransactionType;
    productId?: string;
    customerId?: string;
  }>({ open: false, type: 'sale' });

  // Quick Add Product & Customer modals accessible directly from Home "+" menu
  const [quickProdModalOpen, setQuickProdModalOpen] = useState(false);
  const [qpName, setQpName] = useState('');
  const [qpSku, setQpSku] = useState('');
  const [qpCategory, setQpCategory] = useState('General Merchandise');
  const [qpUnitType, setQpUnitType] = useState<UnitType>('Pack');
  const [qpUnitsPerPack, setQpUnitsPerPack] = useState('1');
  const [qpCost, setQpCost] = useState('');
  const [qpSell, setQpSell] = useState('');
  const [qpStock, setQpStock] = useState('10');

  const [quickCustModalOpen, setQuickCustModalOpen] = useState(false);
  const [qcName, setQcName] = useState('');
  const [qcBusiness, setQcBusiness] = useState('');
  const [qcPhone, setQcPhone] = useState('');
  const [qcEmail, setQcEmail] = useState('');
  const [qcLimit, setQcLimit] = useState('2500');
  const [qcHasOpeningDebt, setQcHasOpeningDebt] = useState(false);
  const [qcOpeningDebt, setQcOpeningDebt] = useState('0');

  // Confirmation modal for Workspace initializations, deletions, and emails
  const [confirmPrompt, setConfirmPrompt] = useState<ConfirmPromptState>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    onConfirm: () => {},
  });
  const [confirmBusy, setConfirmBusy] = useState(false);

  const showToast = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setToastMessage({ text, tone });
    window.setTimeout(() => {
      setToastMessage((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  // Persist local cache whenever store state updates; IndexedDB keeps a second recovery copy.
  useEffect(() => {
    const saved = saveStateLocallyWithBackup(state);
    const hasRecoverableWorkspace = Boolean(state.settings.spreadsheetId) || state.products.length > 0 || state.transactions.length > 0 || state.customers.length > 0 || state.stockMovements.length > 0 || state.users.length > 0;
    if (hasRecoverableWorkspace) {
      void saveIndexedDbSnapshot(state).catch(() => {
        // localStorage remains the synchronous primary cache; failures are surfaced if both stores fail.
      });
    }
    if (!saved && !storageWarningShownRef.current) {
      storageWarningShownRef.current = true;
      showToast('Browser storage could not save this workspace. Do not continue offline; reconnect Google Sheets and export a backup.', 'err');
    } else if (saved) {
      storageWarningShownRef.current = false;
    }
  }, [state, showToast]);

  // If browser localStorage was cleared/corrupted, recover the most recent workspace snapshot from IndexedDB.
  useEffect(() => {
    const activeId = safeStorageGet(ACTIVE_SHEET_ID_KEY);
    const activeRaw = activeId ? safeStorageGet(`${LOCAL_STORAGE_KEY}_${activeId}`) : null;
    const globalRaw = safeStorageGet(LOCAL_STORAGE_KEY);
    const isValidCache = (raw: string | null) => {
      if (!raw) return false;
      try { const parsed = JSON.parse(raw) as StoreState; return Array.isArray(parsed.products) && Array.isArray(parsed.transactions) && Array.isArray(parsed.customers) && (Boolean(parsed.settings?.spreadsheetId) || parsed.products.length > 0 || parsed.transactions.length > 0 || parsed.customers.length > 0 || parsed.stockMovements?.length > 0 || parsed.users?.length > 0); }
      catch { return false; }
    };
    if (isValidCache(activeRaw) || isValidCache(globalRaw)) return;
    let cancelled = false;
    void loadLatestIndexedDbSnapshot().then((recovered) => {
      if (cancelled || !recovered || stateEditedSinceMountRef.current) return;
      setState(recovered);
      saveStateLocallyWithBackup(recovered);
      showToast('Recovered your latest local workspace copy. Check Google Sheets sync status before continuing.', 'err');
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [showToast]);

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

  // Warn before a tab/window is closed while local changes still need to reach Sheets.
  useEffect(() => {
    if (!hasUnsyncedChanges) return;
    const warnBeforeClose = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeClose);
    return () => window.removeEventListener('beforeunload', warnBeforeClose);
  }, [hasUnsyncedChanges]);

  // Ask browsers that support it to protect this offline workspace from
  // automatic storage eviction. This is best-effort; users still need backups.
  useEffect(() => {
    if (navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => false);
    }
  }, []);

  // Monitor Firebase Auth state
  useEffect(() => {
    const unsub = initGoogleAuth(
      (user, token) => {
        if (token && user.email) {
          setIsGoogleConnected(true);
        }
      },
      () => {
        setIsGoogleConnected(false);
      }
    );
    return () => unsub();
  }, []);

  const syncDownFromGoogle = useCallback(
    async (token: string, spreadsheetId: string, force = false) => {
      if (!force && (hasUnsyncedChangesRef.current || isSyncingRef.current)) {
        return;
      }
      const revisionAtPullStart = dirtyRevisionRef.current;
      isSyncingRef.current = true;
      setIsSyncing(true);
      try {
        const pulled = await pullStateFromSheets(token, spreadsheetId, settingsRef.current);
        if (dirtyRevisionRef.current !== revisionAtPullStart) {
          showToast('A local change was made while Google Sheets was loading. The cloud response was not applied; your newer local work was kept.', 'err');
          return;
        }
        if (!force && hasUnsyncedChangesRef.current) {
          return;
        }

        // If this same spreadsheet previously had local business records but the
        // cloud response is now empty, keep the local cache and stop the pull.
        // This avoids turning a temporary/partial cloud read into an empty app.
        const cached = stateRef.current;
        const sameCachedSheet = cached.settings.spreadsheetId === spreadsheetId;
        const cachedHasBusinessRecords =
          cached.products.length > 0 ||
          cached.transactions.length > 0 ||
          cached.customers.length > 0 ||
          cached.bankAccounts.length > 0 ||
          cached.stockMovements.length > 0 ||
          cached.bankAccounts.length > 0;
        const remoteHasBusinessRecords =
          (pulled.products?.length || 0) > 0 ||
          (pulled.transactions?.length || 0) > 0 ||
          (pulled.customers?.length || 0) > 0 ||
          (pulled.bankAccounts?.length || 0) > 0 ||
          (pulled.stockMovements?.length || 0) > 0;
        if (sameCachedSheet && cachedHasBusinessRecords && !remoteHasBusinessRecords) {
          showToast(
            'Safety stop: Google Sheets returned no business records for this spreadsheet. Your device cache was kept unchanged; check Google Sheets version history before syncing.',
            'err'
          );
          return;
        }

        if (pulled.remoteFingerprint) rememberSpreadsheetFingerprint(spreadsheetId, pulled.remoteFingerprint);
        if (pulled.hasData) {
          setState((prev) => ({
            ...prev,
            products: pulled.products || prev.products,
            transactions: pulled.transactions || prev.transactions,
            customers: pulled.customers || prev.customers,
            bankAccounts: ensureAtLeastOneBankAccount(pulled.bankAccounts || prev.bankAccounts),
            stockMovements: pulled.stockMovements || prev.stockMovements,
            users: pulled.users && pulled.users.length > 0 ? pulled.users : prev.users,
            settings: pulled.settings || prev.settings,
          }));
          clearDirtySync();
          lastSyncErrorRef.current = '';
          setLastSyncedAt(new Date().toLocaleTimeString());
        }
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [clearDirtySync, showToast]
  );

  // Local-first save: write the browser copy synchronously, then queue Google
  // synchronization without making the form wait for the network.
  const syncStateToSheets = useCallback(
    (nextState: StoreState, localSuccessToast: string, options: PushStateOptions = {}) => {
      stateEditedSinceMountRef.current = true;
      const locallySaved = saveStateLocallyWithBackup(nextState);
      const spreadsheetId = nextState.settings.spreadsheetId;
      const effectiveOptions = mergeAndStorePendingSyncOptions(options);
      const revision = markDirtySync(spreadsheetId, effectiveOptions);
      const token = getWorkspaceAccessToken();
      if (!isGoogleConnected || !token || !spreadsheetId) {
        if (!locallySaved) showToast(`${localSuccessToast} could not be persisted by the browser. Reconnect Google and export a backup immediately.`, 'err');
        return;
      }

      if (!locallySaved) showToast(`${localSuccessToast} could not be saved locally; attempting cloud sync. Do not go offline.`, 'err');
      pendingPushCountRef.current += 1;
      setIsSyncing(true);
      const task = queuePushToSheets(token, spreadsheetId, nextState, effectiveOptions, () => revision === dirtyRevisionRef.current);
      void task.then((pushResult) => {
        if (!pushResult) return;
        if (revision === dirtyRevisionRef.current) {
          clearDirtySync();
          lastSyncErrorRef.current = '';
          setLastSyncedAt(new Date().toLocaleTimeString());
          if (pushResult.backupWarning) {
            showToast(`${localSuccessToast} Synced, but automatic Drive backup failed: ${pushResult.backupWarning}`, 'err');
          }
        }
      }).catch((err) => {
        const msg = formatGoogleWorkspaceError(err);
        if (lastSyncErrorRef.current !== msg) {
          lastSyncErrorRef.current = msg;
          showToast(`Saved on this device; Google Sheets sync is pending: ${msg}`, 'err');
        }
      }).finally(() => {
        pendingPushCountRef.current = Math.max(0, pendingPushCountRef.current - 1);
        if (pendingPushCountRef.current === 0) setIsSyncing(false);
      });
      // Deliberately do not await the network task: the UI remains responsive.
    },
    [clearDirtySync, isGoogleConnected, markDirtySync, queuePushToSheets, showToast]
  );

  // Retry the locally queued snapshot when connectivity returns or Google is reconnected.
  useEffect(() => {
    if (isConnectingWorkspaceRef.current || !isGoogleConnected || !hasUnsyncedChangesRef.current || !state.settings.spreadsheetId) return;
    const token = getWorkspaceAccessToken();
    if (token) void syncStateToSheets(state, 'Pending changes', loadPendingSyncOptions());
  }, [isGoogleConnected, state.settings.spreadsheetId, syncStateToSheets]);

  useEffect(() => {
    const retry = () => {
      const token = getWorkspaceAccessToken();
      if (token && stateRef.current.settings.spreadsheetId && hasUnsyncedChangesRef.current) {
        void syncStateToSheets(stateRef.current, 'Offline changes', loadPendingSyncOptions());
      }
    };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [syncStateToSheets]);

  // Real-time background pull interval when Google Sheets is connected
  useEffect(() => {
    if (!isGoogleConnected || !state.settings.spreadsheetId) return;
    const intervalSec = state.settings.autoSyncIntervalSec;
    if (!intervalSec || intervalSec <= 0) return;

    const timer = window.setInterval(async () => {
      if (isSyncingRef.current) return;
      const token = getWorkspaceAccessToken();
      if (!token || !settingsRef.current.spreadsheetId) return;
      try {
        if (hasUnsyncedChangesRef.current) {
          await syncStateToSheets(stateRef.current, 'Pending changes', loadPendingSyncOptions());
        } else {
          await syncDownFromGoogle(token, settingsRef.current.spreadsheetId);
        }
      } catch {
        // silent background retry next tick
      }
    }, intervalSec * 1000);

    return () => window.clearInterval(timer);
  }, [isGoogleConnected, state.settings.spreadsheetId, state.settings.autoSyncIntervalSec, syncDownFromGoogle, syncStateToSheets]);

  const handleGoogleLogin = async (options: GoogleLoginOptions = { mode: 'existing' }) => {
    isConnectingWorkspaceRef.current = true;
    setAuthError(null);
    setIsAuthenticating(true);
    try {
      if (options.mode === 'new' && (options.adminPassword || '').trim().length < 4) {
        throw new Error('Create an admin password of at least 4 characters before creating a new sheet.');
      }
      const result = await signInWithGoogleWorkspace();
      if (!result) return;
      const { user, accessToken } = result;
      const email = (user.email || '').toLowerCase();
      if (!email) throw new Error('Google did not provide an email address for this account.');
      const displayName = user.displayName || email.split('@')[0];

      let targetSheetId = '';
      let targetUrl = '';
      let targetTitle = '';
      let createdNew = false;

      if (options.mode === 'new') {
        const created = await createNewDayBookSpreadsheet(
          accessToken,
          options.newSheetTitle || 'DayBook Store Database'
        );
        targetSheetId = created.spreadsheetId;
        targetUrl = created.spreadsheetUrl;
        targetTitle = created.title;
        createdNew = true;
      } else {
        const sheetInput = options.spreadsheetInput || state.settings.spreadsheetId;
        const connected = await connectExistingDayBookSpreadsheet(accessToken, sheetInput);
        targetSheetId = connected.spreadsheetId;
        targetUrl = connected.spreadsheetUrl;
        targetTitle = connected.title;
      }

      if (createdNew) {
        const baseState = options.seedStarterData
          ? createInitialSeedState(email)
          : createBlankStoreState(email, displayName, targetTitle);
        const secureAdminHash = await hashPasscodeSecure(options.adminPassword || '');
        let adminUser = baseState.users.find((u) => u.email.toLowerCase() === email);
        if (!adminUser) {
          adminUser = {
            id: `usr-${crypto.randomUUID()}`,
            email,
            name: displayName,
            role: 'admin',
            permissions: getDefaultPermissionsForRole('admin'),
            active: true,
            addedAt: new Date().toISOString(),
            passcodeHash: secureAdminHash,
          };
          baseState.users = [adminUser, ...baseState.users];
        } else {
          adminUser = { ...adminUser, role: 'admin', permissions: getDefaultPermissionsForRole('admin'), passcodeHash: secureAdminHash };
          baseState.users = baseState.users.map((u) => u.id === adminUser!.id ? adminUser! : u);
        }
        const nextState: StoreState = {
          ...baseState,
          settings: {
            ...baseState.settings,
            businessName: targetTitle,
            currencySymbol: options.currencySymbol || baseState.settings.currencySymbol,
            currencyCode: options.currencyCode || baseState.settings.currencyCode,
            calendarType: options.calendarType || 'gregorian',
            spreadsheetId: targetSheetId,
            spreadsheetUrl: targetUrl,
            spreadsheetTitle: targetTitle,
          },
        };

        stateEditedSinceMountRef.current = true;
        setState(nextState);
        saveStateLocallyWithBackup(nextState);
        setCurrentUser(adminUser);
        setIsGoogleConnected(true);
        const prefs: LastAuthPrefs = { method: 'password', identifier: email };
        setLastAuthPrefs(prefs);
        saveLastAuthPrefs(prefs);
        setActivePage('home');

        // Initialize the new sheet in the background. The local workspace opens
        // immediately; a pending indicator remains until Google confirms the write.
        const revision = markDirtySync(targetSheetId);
        setIsSyncing(true);
        isSyncingRef.current = true;
        void queuePushToSheets(accessToken, targetSheetId, nextState, {}, () => revision === dirtyRevisionRef.current)
          .then((pushResult) => {
            if (!pushResult) return;
            if (revision === dirtyRevisionRef.current) {
              clearDirtySync();
              setLastSyncedAt(new Date().toLocaleTimeString());
              showToast(pushResult.backupWarning ? pushResult.backupWarning : `Created and initialized "${targetTitle}".`, pushResult.backupWarning ? 'err' : 'ok');
            }
          })
          .catch((pushErr) => {
            // The dirty marker was set before queueing. Do not bump its revision
            // here: a newer save may already be queued behind this failed write.
            showToast(`Workspace is ready on this device; initial Google Sheets sync is pending: ${formatGoogleWorkspaceError(pushErr)}`, 'err');
          })
          .finally(() => {
            isSyncingRef.current = false;
            setIsSyncing(false);
          });
        return;
      }

      const samePreviouslyLinkedSheet = state.settings.spreadsheetId === targetSheetId;
      const wasUnlockedSameUserOnThisSheet = Boolean(
        currentUser &&
        currentUser.email.toLowerCase() === email &&
        samePreviouslyLinkedSheet
      );
      const targetCache = samePreviouslyLinkedSheet ? state : (() => {
        try {
          const raw = localStorage.getItem(`${LOCAL_STORAGE_KEY}_${targetSheetId}`);
          if (raw) {
            const parsed = JSON.parse(raw) as StoreState;
            if (parsed?.settings?.spreadsheetId === targetSheetId) return parsed;
          }
        } catch { /* use a blank target cache */ }
        return createBlankStoreState(email, displayName, targetTitle);
      })();
      const targetCacheBelongsToSheet = targetCache.settings.spreadsheetId === targetSheetId;
      const dirtySheetId = safeStorageGet(DIRTY_SYNC_SHEET_KEY);
      const hadPendingLocalChanges = hasUnsyncedChangesRef.current &&
        (dirtySheetId === targetSheetId || (!dirtySheetId && samePreviouslyLinkedSheet));
      const pulled = await pullStateFromSheets(accessToken, targetSheetId, {
        ...targetCache.settings,
        spreadsheetId: targetSheetId,
        spreadsheetUrl: targetUrl,
        spreadsheetTitle: targetTitle,
      });

      const cachedHasBusinessRecords = !isBusinessStateEmpty(targetCache) && (
        targetCache.products.length + targetCache.transactions.length + targetCache.customers.length + targetCache.stockMovements.length + targetCache.bankAccounts.length > 0
      );
      const remoteHasBusinessRecords = (pulled.products?.length || 0) + (pulled.transactions?.length || 0) +
        (pulled.customers?.length || 0) + (pulled.stockMovements?.length || 0) + (pulled.bankAccounts?.length || 0) > 0;
      const knownSheetFingerprint = getRememberedSpreadsheetFingerprint(targetSheetId);
      if (hadPendingLocalChanges && pulled.remoteFingerprint && knownSheetFingerprint && pulled.remoteFingerprint !== knownSheetFingerprint) {
        throw new Error('Sync conflict detected: Google Sheets changed after this device last synchronized. Your offline changes were preserved locally and were not uploaded. Open Settings, pull the latest sheet, and reconcile the changes before syncing.');
      }
      if (hadPendingLocalChanges && pulled.hasData && !knownSheetFingerprint) {
        throw new Error('Safety stop: this device has pending offline edits but no saved cloud baseline to compare. Your local data was preserved. Export a backup and use Pull Latest before attempting to reconcile.');
      }
      if (targetCacheBelongsToSheet && cachedHasBusinessRecords && !remoteHasBusinessRecords && !hadPendingLocalChanges) {
        throw new Error('Safety stop: this spreadsheet returned no business records although this device has a local copy. The local copy was preserved. Do not sync until the correct Google Sheet has been checked.');
      }

      if (pulled.remoteFingerprint && !hadPendingLocalChanges) {
        rememberSpreadsheetFingerprint(targetSheetId, pulled.remoteFingerprint);
      }

      let resolvedUsers = pulled.users && pulled.users.length > 0
        ? pulled.users
        : (samePreviouslyLinkedSheet ? targetCache.users : []);
      let matchedUser = resolvedUsers.find((u) => u.email.toLowerCase() === email);
      let userWasAdded = false;
      let passwordWasJustSet = false;
      const hasActiveAdmin = resolvedUsers.some((u) => u.active && u.role === 'admin');

      if (!hasActiveAdmin) {
        if ((options.adminPassword || '').trim().length < 4) {
          throw new Error('This spreadsheet has no active DayBook administrator yet. Set an initial admin password (at least 4 characters) before connecting.');
        }
        const secureAdminHash = await hashPasscodeSecure(options.adminPassword || '');
        matchedUser = {
          id: matchedUser?.id || `usr-${crypto.randomUUID()}`,
          email,
          name: displayName,
          role: 'admin',
          permissions: getDefaultPermissionsForRole('admin'),
          active: true,
          addedAt: matchedUser?.addedAt || new Date().toISOString(),
          passcodeHash: secureAdminHash,
        };
        resolvedUsers = [...resolvedUsers.filter((u) => u.email.toLowerCase() !== email), matchedUser];
        userWasAdded = true;
        passwordWasJustSet = true;
      } else if (!matchedUser) {
        // Do not silently provision arbitrary Google accounts as store employees.
        // The administrator must add the account in Settings first.
        throw new Error(`The Google account ${email} is not registered for this store. Ask the store administrator to add it in Settings first.`);
      } else if (!matchedUser.passcodeHash && matchedUser.role === 'admin' && (options.adminPassword || '').trim().length >= 4) {
        const secureAdminHash = await hashPasscodeSecure(options.adminPassword || '');
        matchedUser = { ...matchedUser, passcodeHash: secureAdminHash };
        resolvedUsers = resolvedUsers.map((u) => u.id === matchedUser!.id ? matchedUser! : u);
        userWasAdded = true;
        passwordWasJustSet = true;
      }

      const pulledState: Partial<StoreState> = pulled.hasData ? pulled : {};
      const pendingOptions = loadPendingSyncOptions();
      const baseState: StoreState = {
        ...targetCache,
        products: hadPendingLocalChanges ? (pendingOptions.allowRemovedIds?.Products ? targetCache.products : mergeById(targetCache.products, pulled.products || [])) : pulledState.products || targetCache.products,
        transactions: hadPendingLocalChanges ? mergeById(targetCache.transactions, pulled.transactions || []).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()) : pulledState.transactions || targetCache.transactions,
        customers: hadPendingLocalChanges ? (pendingOptions.allowRemovedIds?.Customers ? targetCache.customers : mergeById(targetCache.customers, pulled.customers || [])) : pulledState.customers || targetCache.customers,
        bankAccounts: ensureAtLeastOneBankAccount(hadPendingLocalChanges ? (pendingOptions.allowRemovedIds?.BankAccounts ? targetCache.bankAccounts : mergeById(targetCache.bankAccounts, pulled.bankAccounts || [])) : pulledState.bankAccounts || targetCache.bankAccounts),
        stockMovements: hadPendingLocalChanges ? mergeById(targetCache.stockMovements, pulled.stockMovements || []).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()) : pulledState.stockMovements || targetCache.stockMovements,
        users: hadPendingLocalChanges ? (pendingOptions.allowRemovedIds?.Users ? targetCache.users : mergeUsersByEmail(targetCache.users, resolvedUsers)) : resolvedUsers,
        settings: {
          ...(hadPendingLocalChanges
            ? { ...(pulled.settings || targetCache.settings), ...targetCache.settings }
            : (pulled.settings || targetCache.settings)),
          spreadsheetId: targetSheetId,
          spreadsheetUrl: targetUrl,
          spreadsheetTitle: targetTitle,
        },
      };

      // If the selected sheet is genuinely empty, initialize only a blank workspace
      // and never copy records from a different store/browser workspace into it.
      if (!pulled.hasData && !samePreviouslyLinkedSheet && !userWasAdded) {
        throw new Error('The selected spreadsheet is empty. Use Create New Sheet to set up a new DayBook business, or provide an initial admin password to initialize this spreadsheet.');
      }

      setState(baseState);
      saveStateLocallyWithBackup(baseState);
      setIsGoogleConnected(true);
      setActivePage('home');
      const prefs: LastAuthPrefs = { method: 'password', identifier: email };
      setLastAuthPrefs(prefs);
      saveLastAuthPrefs(prefs);

      // Google authorizes Sheets access; the separate DayBook password still
      // unlocks the business workspace on every later visit/device session.
      const initializedAdminNow = userWasAdded && matchedUser.role === 'admin' && passwordWasJustSet;
      if (initializedAdminNow || wasUnlockedSameUserOnThisSheet) {
        setCurrentUser(matchedUser);
        setAuthError(null);
      } else {
        setCurrentUser(null);
        setAuthError(matchedUser.passcodeHash
          ? 'Google access is connected. Enter your DayBook store password to unlock the workspace.'
          : 'Google access is connected, but this user has no DayBook password yet. Ask the store administrator to set one in Settings.');
      }

      if (hadPendingLocalChanges || userWasAdded || !pulled.hasData) {
        const revision = markDirtySync(targetSheetId);
        setIsSyncing(true);
        isSyncingRef.current = true;
        void queuePushToSheets(accessToken, targetSheetId, baseState, loadPendingSyncOptions(), () => revision === dirtyRevisionRef.current)
          .then((pushResult) => {
            if (!pushResult) return;
            if (revision === dirtyRevisionRef.current) {
              clearDirtySync();
              setLastSyncedAt(new Date().toLocaleTimeString());
              showToast(pushResult.backupWarning ? pushResult.backupWarning : (hadPendingLocalChanges ? 'Offline changes synchronized.' : 'DayBook workspace initialized.'), pushResult.backupWarning ? 'err' : 'ok');
            }
          })
          .catch((err) => {
            // Keep the dirty marker and allow later queued snapshots to retry.
            showToast(`Saved on this device; Google Sheets sync is pending: ${formatGoogleWorkspaceError(err)}`, 'err');
          })
          .finally(() => {
            isSyncingRef.current = false;
            setIsSyncing(false);
          });
      } else {
        clearDirtySync();
        setLastSyncedAt(new Date().toLocaleTimeString());
        showToast(`Connected to "${targetTitle}" as ${matchedUser.role}.`);
      }
    } catch (err) {
      setAuthError(formatGoogleWorkspaceError(err));
    } finally {
      isConnectingWorkspaceRef.current = false;
      setIsAuthenticating(false);
    }
  };

  const handlePasswordLogin = async (identifier: string, passcode: string) => {
    setAuthError(null);
    setIsAuthenticating(true);
    try {
      const check = await verifyUserPasscodeSecure(state.users, identifier, passcode);
      if (check.index === -1) {
        setAuthError(check.error || 'Invalid credentials.');
        return;
      }
      let loggedInUser = state.users[check.index];
      if (check.needsRehash) {
        const secureHash = await hashPasscodeSecure(passcode);
        loggedInUser = { ...loggedInUser, passcodeHash: secureHash };
        const nextState = {
          ...state,
          users: state.users.map((user) => user.id === loggedInUser.id ? loggedInUser : user),
        };
        stateEditedSinceMountRef.current = true;
        setState(nextState);
        saveStateLocallyWithBackup(nextState);
      }
      setCurrentUser(loggedInUser);
      const prefs: LastAuthPrefs = { method: 'password', identifier: loggedInUser.email };
      setLastAuthPrefs(prefs);
      saveLastAuthPrefs(prefs);
      setActivePage('home');

      const token = getWorkspaceAccessToken();
      if (isGoogleConnected && token && state.settings.spreadsheetId) {
        if (hasUnsyncedChangesRef.current) {
          syncStateToSheets(state, 'Unlocked workspace.');
        } else {
          void syncDownFromGoogle(token, state.settings.spreadsheetId).catch(() => {});
        }
      }
    } catch (err) {
      setAuthError(formatGoogleWorkspaceError(err));
    } finally {
      setIsAuthenticating(false);
    }
  };

  // Locks the workspace back to the router-style Password screen without disconnecting the linked Google Sheet
  const handleLogout = () => {
    const prefs: LastAuthPrefs = {
      method: 'password',
      identifier: currentUser?.email || lastAuthPrefs.identifier,
    };
    setLastAuthPrefs(prefs);
    saveLastAuthPrefs(prefs);
    setCurrentUser(null);
    setActivePage('home');
  };

  const handleDisconnectGoogleAccount = async () => {
    await signOutGoogleWorkspace();
    setIsGoogleConnected(false);
    showToast('Disconnected Google session. Unlock with password or choose another Sheet.');
  };

  const promptPushToSheets = useCallback(
    async (nextState: StoreState, _reasonSummary: string) => {
      const token = getWorkspaceAccessToken();
      if (!isGoogleConnected || !token || !nextState.settings.spreadsheetId) {
        return;
      }
      isSyncingRef.current = true;
      setIsSyncing(true);
      const revisionAtStart = dirtyRevisionRef.current;
      try {
        const pushResult = await queuePushToSheets(token, nextState.settings.spreadsheetId, nextState, loadPendingSyncOptions());
        if (!pushResult) return;
        if (revisionAtStart === dirtyRevisionRef.current) clearDirtySync();
        setLastSyncedAt(new Date().toLocaleTimeString());
        showToast(pushResult.backupWarning
          ? `Synced, but automatic Drive backup failed: ${pushResult.backupWarning}`
          : `Synced changes to Google Sheets${pushResult.backupName ? ' · Backup created in Google Drive' : ''}.`,
          pushResult.backupWarning ? 'err' : 'ok');
      } catch (err) {
        showToast(formatGoogleWorkspaceError(err), 'err');
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [clearDirtySync, isGoogleConnected, queuePushToSheets, showToast]
  );

  const triggerGmailWithConfirm = useCallback(
    (to: string, subject: string, bodyText: string, trigger: string) => {
      const recipient = to.trim();
      if (!recipient) {
        showToast('No recipient email address specified.', 'err');
        return;
      }
      const token = getWorkspaceAccessToken();
      setConfirmPrompt({
        open: true,
        title: 'Send Email via Gmail?',
        description: `Review and confirm sending this email to ${recipient}.`,
        confirmLabel: 'Send Email',
        details: [`To: ${recipient}`, `Subject: ${subject}`, `Trigger: ${trigger}`],
        onConfirm: async () => {
          setConfirmBusy(true);
          try {
            if (isGoogleConnected && token) {
              await sendGmailNotification(token, recipient, subject, bodyText);
              showToast(`Email sent to ${recipient} via Gmail.`);
            } else {
              showToast(
                `Email queued locally for ${recipient} (connect Google account to send via Gmail).`
              );
            }
            setState((prev) => ({
              ...prev,
              emailLogs: [
                {
                  id: `em-${crypto.randomUUID()}`, 
                  sentAt: new Date().toISOString(),
                  to: recipient,
                  subject,
                  trigger,
                  status: isGoogleConnected && token ? 'sent' : 'queued',
                },
                ...prev.emailLogs,
              ],
            }));
          } catch (err) {
            showToast(formatGoogleWorkspaceError(err), 'err');
          } finally {
            setConfirmBusy(false);
            setConfirmPrompt((p) => ({ ...p, open: false }));
          }
        },
      });
    },
    [isGoogleConnected, showToast]
  );

  const handleCancelTransaction = (transaction: Transaction) => {
    if (!currentUser?.permissions.canCancelTransactions || transaction.voidedAt) return;

    setConfirmPrompt({
      open: true,
      title: 'Cancel this transaction?',
      description: 'DayBook will mark this action as cancelled, reverse its stock, bank and customer-balance effects where applicable, and keep the record in the ledger for audit history.',
      confirmLabel: 'Cancel Transaction',
      tone: 'danger',
      details: [
        `${transaction.type.replace('_', ' ')} · ${transaction.dateISO}`,
        `${transaction.productName || transaction.customerName || transaction.expenseCategory || 'Business action'}`,
        `${state.settings.currencySymbol}${transaction.totalAmount.toFixed(2)}`,
      ],
      onConfirm: async () => {
        setConfirmBusy(true);
        try {
          const result = cancelTransactionInState(
            state,
            transaction.id,
            currentUser.name,
            new Date().toISOString()
          );
          if (!result.state) throw new Error(result.error || 'The transaction could not be cancelled.');
          stateEditedSinceMountRef.current = true;
          setState(result.state);
          syncStateToSheets(result.state, 'Transaction cancelled.');
          showToast('Transaction cancelled. Its effects have been reversed and the audit record retained.');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Could not cancel this transaction.', 'err');
        } finally {
          setConfirmBusy(false);
          setConfirmPrompt((prompt) => ({ ...prompt, open: false }));
        }
      },
    });
  };

  // Core Transaction Handler (Sale / Restock / Expense / Credit Repayment)
  const handleRecordAction = (payload: ActionSubmission) => {
    if (!currentUser) return;
    const now = new Date();
    const todayISO = getTodayISO(now);
    const txId = `tx-${crypto.randomUUID()}`;

    const product = payload.productId
      ? state.products.find((p) => p.id === payload.productId)
      : undefined;
    const customer = payload.customerId
      ? state.customers.find((c) => c.id === payload.customerId)
      : undefined;
    const account = payload.bankAccountId
      ? state.bankAccounts.find((b) => b.id === payload.bankAccountId)
      : undefined;

    if (!Number.isFinite(payload.totalAmount) || payload.totalAmount <= 0) {
      showToast('The transaction amount must be greater than zero.', 'err');
      return;
    }
    if (payload.type === 'credit_payment') {
      if (!customer) {
        showToast('Select a customer before recording a credit payment.', 'err');
        return;
      }
      if (payload.totalAmount > customer.creditBalance) {
        showToast(`Payment exceeds ${customer.name}'s outstanding debt of ${state.settings.currencySymbol}${customer.creditBalance.toFixed(2)}.`, 'err');
        return;
      }
    }
    if (payload.type === 'sale' || payload.type === 'restock') {
      if (!product || !Number.isFinite(payload.quantity) || (payload.quantity || 0) <= 0) {
        showToast('Select a product and enter a valid quantity greater than zero.', 'err');
        return;
      }
      if (payload.type === 'sale' && (payload.quantity || 0) > product.stockQty) {
        showToast(`Insufficient stock: only ${product.stockQty} ${product.unitType.toLowerCase()}(s) remain.`, 'err');
        return;
      }
    }

    const newTx: Transaction = {
      id: txId,
      timestamp: now.toISOString(),
      dateISO: todayISO,
      type: payload.type,
      productId: product?.id,
      productName: product?.name,
      quantity: payload.quantity,
      unitPrice: payload.unitPrice,
      totalAmount: payload.totalAmount,
      paymentMethod: payload.paymentMethod,
      bankAccountId: account?.id,
      bankAccountName: account?.name,
      customerId: customer?.id,
      customerName: customer?.name,
      expenseCategory: payload.expenseCategory,
      notes: payload.notes,
      recordedBy: currentUser.name,
    };

    let nextProducts = state.products;
    let nextMovements = state.stockMovements;
    let nextAccounts = state.bankAccounts;
    let nextCustomers = state.customers;

    // 1. Inventory & Stock Movement updates
    if ((payload.type === 'sale' || payload.type === 'restock') && product && payload.quantity) {
      const delta = payload.type === 'sale' ? -payload.quantity : payload.quantity;
      nextProducts = state.products.map((p) =>
        p.id === product.id
          ? {
              ...p,
              stockQty: Math.max(0, p.stockQty + delta),
              updatedAt: now.toISOString(),
            }
          : p
      );

      const movement: StockMovement = {
        id: `mov-${crypto.randomUUID()}`,
        timestamp: now.toISOString(),
        dateISO: todayISO,
        productId: product.id,
        productName: product.name,
        unitType: product.unitType,
        unitsPerPack: product.unitsPerPack,
        direction: payload.type === 'sale' ? 'out' : 'in',
        quantity: payload.quantity,
        reason: payload.type === 'sale' ? 'Sale' : 'Restock',
        referenceId: txId,
        recordedBy: currentUser.name,
      };
      nextMovements = [movement, ...state.stockMovements];
    }

    // 2. Bank Account Balance updates
    if (account && payload.paymentMethod !== 'credit') {
      const cashDelta =
        payload.type === 'sale' || payload.type === 'credit_payment'
          ? payload.totalAmount
          : -payload.totalAmount;
      nextAccounts = state.bankAccounts.map((acc) =>
        acc.id === account.id
          ? {
              ...acc,
              balance: Math.round((acc.balance + cashDelta) * 100) / 100,
              updatedAt: now.toISOString(),
            }
          : acc
      );
    }

    // 3. Customer Credit & Loyalty updates
    if (customer) {
      nextCustomers = state.customers.map((c) => {
        if (c.id !== customer.id) return c;
        if (payload.type === 'sale') {
          const earned = calculatePointsEarned(payload.totalAmount);
          const nextPoints = c.loyaltyPoints + earned;
          const nextCredit =
            payload.paymentMethod === 'credit'
              ? Math.round((c.creditBalance + payload.totalAmount) * 100) / 100
              : c.creditBalance;
          return {
            ...c,
            creditBalance: nextCredit,
            loyaltyPoints: nextPoints,
            loyaltyTier: calculateLoyaltyTier(nextPoints),
            totalSpent: Math.round((c.totalSpent + payload.totalAmount) * 100) / 100,
            orderCount: c.orderCount + 1,
            lastOrderDate: todayISO,
          };
        }
        if (payload.type === 'credit_payment') {
          return {
            ...c,
            creditBalance: Math.max(
              0,
              Math.round((c.creditBalance - payload.totalAmount) * 100) / 100
            ),
          };
        }
        return c;
      });
    }

    const nextState: StoreState = {
      ...state,
      products: nextProducts,
      transactions: [newTx, ...state.transactions],
      customers: nextCustomers,
      bankAccounts: nextAccounts,
      stockMovements: nextMovements,
    };

    stateEditedSinceMountRef.current = true;
    setState(nextState);
    setActionModal((m) => ({ ...m, open: false }));

    const label =
      payload.type === 'sale'
        ? 'Sale recorded.'
        : payload.type === 'restock'
        ? 'Restock recorded.'
        : payload.type === 'expense'
        ? 'Expense recorded.'
        : 'Credit payment recorded.';

    void syncStateToSheets(nextState, label);

    // Check low-stock automated alert
    if (payload.type === 'sale' && product && payload.quantity) {
      const updatedProd = nextProducts.find((p) => p.id === product.id);
      if (
        updatedProd &&
        updatedProd.stockQty <= updatedProd.reorderLevel &&
        state.settings.notifications.lowStockAlerts &&
        state.settings.notifications.alertRecipientEmail &&
        isGoogleConnected
      ) {
        triggerGmailWithConfirm(
          state.settings.notifications.alertRecipientEmail,
          `Low Stock Alert: ${updatedProd.name} (${updatedProd.stockQty} ${updatedProd.unitType}s left)`,
          `Hello,\n\n${updatedProd.name} (SKU: ${updatedProd.sku}) dropped to ${updatedProd.stockQty} ${updatedProd.unitType}(s), which is at or below your reorder level of ${updatedProd.reorderLevel}.\n\nPlease schedule a restock.`,
          'Low Stock Threshold'
        );
      }
    }
  };

  // Product Management Handlers (returns created Product for inline ActionModal selection)
  const createAndReturnProduct = (data: Omit<Product, 'id' | 'updatedAt'>): Product => {
    const now = new Date().toISOString();
    const created: Product = {
      ...data,
      id: `prod-${crypto.randomUUID()}`, 
      updatedAt: now,
    };
    const nextState: StoreState = {
      ...state,
      products: [created, ...state.products],
    };
    stateEditedSinceMountRef.current = true;
    setState(nextState);
    void syncStateToSheets(nextState, `Added "${created.name}".`);
    return created;
  };

  const handleSaveProduct = (
    data: Omit<Product, 'id' | 'updatedAt'>,
    existingId?: string
  ) => {
    if (!existingId) {
      createAndReturnProduct(data);
      return;
    }
    const now = new Date().toISOString();
    const nextProducts = state.products.map((p) =>
      p.id === existingId ? { ...p, ...data, updatedAt: now } : p
    );
    const nextState = { ...state, products: nextProducts };
    stateEditedSinceMountRef.current = true;
    setState(nextState);
    void syncStateToSheets(nextState, 'Product updated.');
  };

  const handleDeleteProduct = (product: Product) => {
    setConfirmPrompt({
      open: true,
      title: `Delete "${product.name}"?`,
      description:
        'Removing this product deletes it from your active catalog. Existing historical sales records will remain intact.',
      confirmLabel: 'Delete Product',
      tone: 'danger',
      details: [`SKU: ${product.sku}`, `Current Stock: ${product.stockQty} ${product.unitType}s`],
      onConfirm: async () => {
        setConfirmBusy(true);
        const nextState: StoreState = {
          ...state,
          products: state.products.filter((p) => p.id !== product.id),
        };
        stateEditedSinceMountRef.current = true;
        setState(nextState);
        syncStateToSheets(nextState, `Deleted "${product.name}".`, {
          allowRemovedIds: { Products: true },
          forceBackup: true,
        });
        setConfirmBusy(false);
        setConfirmPrompt((p) => ({ ...p, open: false }));
      },
    });
  };

  // Customer Management Handlers (returns created Customer for inline ActionModal selection)
  type NewCustomerInput = Omit<
    Customer,
    'id' | 'loyaltyPoints' | 'loyaltyTier' | 'totalSpent' | 'orderCount' | 'lastOrderDate' | 'creditBalance'
  > & { creditBalance?: number };

  const createAndReturnCustomer = (data: NewCustomerInput): Customer => {
    const now = new Date();
    const openingDebt = Math.max(0, Math.round(Number(data.creditBalance || 0) * 100) / 100);
    const created: Customer = {
      ...data,
      id: `cust-${crypto.randomUUID()}`, 
      creditBalance: openingDebt,
      loyaltyPoints: 0,
      loyaltyTier: 'Bronze',
      totalSpent: 0,
      orderCount: 0,
      lastOrderDate: '',
    };
    const openingBalanceTransaction: Transaction | null = openingDebt > 0 ? {
      id: `tx-${crypto.randomUUID()}`,
      timestamp: now.toISOString(),
      dateISO: getTodayISO(now),
      type: 'opening_balance',
      totalAmount: openingDebt,
      paymentMethod: 'credit',
      customerId: created.id,
      customerName: created.name,
      notes: 'Existing customer debt recorded at registration.',
      recordedBy: currentUser?.name || 'Admin',
    } : null;
    const nextState: StoreState = {
      ...state,
      customers: [created, ...state.customers],
      transactions: openingBalanceTransaction ? [openingBalanceTransaction, ...state.transactions] : state.transactions,
    };
    stateEditedSinceMountRef.current = true;
    setState(nextState);
    syncStateToSheets(nextState, `Added customer ${created.name}${openingDebt > 0 ? ` with ${state.settings.currencySymbol}${openingDebt.toFixed(2)} opening debt` : ''}.`);
    return created;
  };

  const handleAddCustomer = (data: NewCustomerInput) => {
    createAndReturnCustomer(data);
  };

  const handleUpdateCreditLimit = (customerId: string, newLimit: number) => {
    const nextState: StoreState = {
      ...state,
      customers: state.customers.map((c) =>
        c.id === customerId ? { ...c, creditLimit: newLimit } : c
      ),
    };
    stateEditedSinceMountRef.current = true;
    setState(nextState);
    void syncStateToSheets(nextState, 'Customer credit limit updated.');
  };

  const handleAddBankAccount = (accData: Omit<BankAccount, 'id' | 'updatedAt'>) => {
    const created: BankAccount = {
      ...accData,
      id: `acc-${crypto.randomUUID()}`, 
      updatedAt: new Date().toISOString(),
    };
    const nextState: StoreState = {
      ...state,
      bankAccounts: [...state.bankAccounts, created],
    };
    stateEditedSinceMountRef.current = true;
    setState(nextState);
    void syncStateToSheets(nextState, `Added account "${created.name}".`);
  };

  const handleRemoveBankAccount = (acc: BankAccount) => {
    setConfirmPrompt({
      open: true,
      title: `Remove "${acc.name}"?`,
      description:
        'This removes the account from your active balance breakdown. Past transactions remain in history.',
      confirmLabel: 'Remove Account',
      tone: 'danger',
      onConfirm: async () => {
        setConfirmBusy(true);
        const nextState: StoreState = {
          ...state,
          bankAccounts: state.bankAccounts.filter((b) => b.id !== acc.id),
        };
        stateEditedSinceMountRef.current = true;
        setState(nextState);
        await syncStateToSheets(nextState, `Removed "${acc.name}".`, { allowRemovedIds: { BankAccounts: true }, forceBackup: true });
        setConfirmBusy(false);
        setConfirmPrompt((p) => ({ ...p, open: false }));
      },
    });
  };

  const openQuickProductFromHome = () => {
    setQpName('');
    setQpSku(`SKU-${Math.floor(100 + Math.random() * 900)}`);
    setQpCategory('General Merchandise');
    setQpUnitType('Pack');
    setQpUnitsPerPack('1');
    setQpCost('');
    setQpSell('');
    setQpStock('10');
    setQuickProdModalOpen(true);
  };

  const handleQuickProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qpName.trim()) return;
    createAndReturnProduct({
      sku: qpSku.trim() || `SKU-${Date.now().toString().slice(-4)}`,
      name: qpName.trim(),
      category: qpCategory.trim() || 'General',
      unitType: qpUnitType,
      unitsPerPack: Math.max(1, Number(qpUnitsPerPack) || 1),
      costPrice: Math.max(0, Number(qpCost) || 0),
      sellPrice: Math.max(0, Number(qpSell) || 0),
      stockQty: Math.max(0, Number(qpStock) || 0),
      reorderLevel: 5,
    });
    setQuickProdModalOpen(false);
  };

  const openQuickCustomerFromHome = () => {
    setQcName('');
    setQcBusiness('');
    setQcPhone('');
    setQcEmail('');
    setQcLimit('2500');
    setQcHasOpeningDebt(false);
    setQcOpeningDebt('0');
    setQuickCustModalOpen(true);
  };

  const handleQuickCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qcName.trim()) return;
    if (qcHasOpeningDebt && !(Number(qcOpeningDebt) > 0)) { showToast('Enter a starting debt greater than zero.', 'err'); return; }
    createAndReturnCustomer({
      name: qcName.trim(),
      businessName: qcBusiness.trim() || undefined,
      phone: qcPhone.trim(),
      email: qcEmail.trim(),
      creditLimit: Math.max(0, Number(qcLimit) || 0),
      creditBalance: qcHasOpeningDebt ? Math.max(0, Number(qcOpeningDebt) || 0) : 0,
    });
    setQuickCustModalOpen(false);
  };

  // Show LoginScreen if not authenticated
  if (!currentUser) {
    const adminHintEmail = state.users.find((u) => u.role === 'admin' && u.active)?.email;
    const staffHintEmail = state.users.find((u) => u.role === 'staff' && u.active)?.email;
    return (
      <LoginScreen
        onGoogleLogin={handleGoogleLogin}
        onPasswordLogin={handlePasswordLogin}
        onDisconnectGoogle={handleDisconnectGoogleAccount}
        isAuthenticating={isAuthenticating}
        isGoogleConnected={isGoogleConnected}
        authError={authError}
        savedSpreadsheetId={state.settings.spreadsheetId}
        savedSpreadsheetTitle={state.settings.spreadsheetTitle}
        defaultAuthTab={lastAuthPrefs.method}
        defaultIdentifier={lastAuthPrefs.identifier}
        adminHintEmail={adminHintEmail}
        staffHintEmail={staffHintEmail}
      />
    );
  }

  const todayISO = getTodayISO();
  const permissions = currentUser.permissions;

  const navItems: Array<{ id: PageId; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Home', icon: <Home className="h-5 w-5" aria-hidden="true" /> },
    { id: 'reports', label: 'Reports', icon: <BarChart3 className="h-5 w-5" aria-hidden="true" /> },
    { id: 'inventory', label: 'Inventory', icon: <Boxes className="h-5 w-5" aria-hidden="true" /> },
    { id: 'customers', label: 'Customers', icon: <Users className="h-5 w-5" aria-hidden="true" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="h-5 w-5" aria-hidden="true" /> },
  ];

  const pageTitles: Record<PageId, string> = {
    home: "Today's Ledger & Balances",
    reports: 'Sales & Credit Analytics',
    inventory: 'Inventory & Warehouse',
    customers: 'Customer Profiles & Credit',
    settings: 'Roles, Sheets Sync & Preferences',
  };

  return (
    <div className="min-h-screen bg-[#f4f6f9] pb-28">
      <OfflineIndicator />

      {/* Compact Sticky Header: 3 clean zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6 lg:px-8">
          {/* Left Zone: Brand & Page Context */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setActivePage('home')}
              className="flex items-center gap-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <img
                src="/icon.svg"
                alt=""
                className="h-8 w-8 shrink-0 rounded-lg shadow-xs"
              />
              <span className="font-display text-base font-bold tracking-tight text-slate-900">
                DayBook
              </span>
            </button>

            <span className="hidden h-4 w-px bg-slate-200 md:block" aria-hidden="true" />
            <div className="hidden min-w-0 items-center gap-2 md:flex">
              <h1 className="truncate text-sm font-semibold text-slate-800">
                {pageTitles[activePage]}
              </h1>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-xs font-medium text-slate-500 capitalize whitespace-nowrap">
                {currentUser.role}
                {isGoogleConnected ? ' · Google Synced' : ''}
              </span>
            </div>
          </div>

          {/* Right Zone: Actions */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <PWAInstallButton />
            <span
              role="status"
              title={!isOnline ? 'Offline: changes are saved locally and will sync when connection returns.' : isSyncing ? 'Synchronizing with Google Sheets.' : hasUnsyncedChanges ? 'Changes are saved locally and waiting to sync.' : !isGoogleConnected || !state.settings.spreadsheetId ? 'Workspace is currently saved on this device.' : `Google Sheets connected${lastSyncedAt ? ` · Last sync ${lastSyncedAt}` : ''}`}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium ${!isOnline || hasUnsyncedChanges ? 'bg-amber-50 text-amber-800' : !isGoogleConnected || !state.settings.spreadsheetId ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-800'}`}
            >
              {!isOnline ? <CloudOff className="h-3.5 w-3.5" aria-hidden="true" /> : isSyncing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : hasUnsyncedChanges ? <Cloud className="h-3.5 w-3.5" aria-hidden="true" /> : !isGoogleConnected || !state.settings.spreadsheetId ? <CloudOff className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
              <span className="hidden sm:inline">{!isOnline ? 'Offline' : isSyncing ? 'Syncing' : hasUnsyncedChanges ? 'Sync pending' : !isGoogleConnected || !state.settings.spreadsheetId ? 'Local' : 'Synced'}</span>
            </span>

            {state.settings.spreadsheetId &&
              (isGoogleConnected ? (
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void promptPushToSheets(state, 'Manual sync requested.')}
                  aria-label={isSyncing ? 'Syncing to Google Sheets' : 'Sync to Google Sheets'}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    hasUnsyncedChanges
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    {isSyncing ? 'Syncing...' : hasUnsyncedChanges ? 'Sync Pending' : 'Sync Sheets'}
                  </span>
                  <span className="sm:hidden">
                    {isSyncing ? 'Sync...' : hasUnsyncedChanges ? 'Retry' : 'Sync'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isAuthenticating}
                  onClick={() =>
                    handleGoogleLogin({
                      mode: 'existing',
                      spreadsheetInput: state.settings.spreadsheetId,
                    })
                  }
                  aria-label="Reconnect Google Sheet"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Reconnect Sheet</span>
                  <span className="sm:hidden">Reconnect</span>
                </button>
              ))}

            <button
              type="button"
              disabled={!permissions.canRecordSales}
              onClick={() => setActionModal({ open: true, type: 'sale' })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-40 whitespace-nowrap sm:px-3"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Quick Sale</span>
              <span className="sm:hidden">Sale</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign Out"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Feedback */}
      {toastMessage && (
        <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6 lg:px-8">
          <div
            role="status"
            className={`rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xs ${
              toastMessage.tone === 'err'
                ? 'border-red-200 bg-red-50 text-red-800'
                : 'border-teal-200 bg-teal-50 text-teal-900'
            }`}
          >
            {toastMessage.text}
          </div>
        </div>
      )}

      {/* Main Viewport */}
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        {activePage === 'home' && (
          <HomeView
            todayISO={todayISO}
            bankAccounts={state.bankAccounts}
            transactions={state.transactions}
            currencySymbol={state.settings.currencySymbol}
            canCancelTransactions={permissions.canCancelTransactions}
            onCancelTransaction={handleCancelTransaction}
            permissions={permissions}
            onOpenAction={(type) => setActionModal({ open: true, type })}
            onAddBankAccount={handleAddBankAccount}
            onRemoveBankAccount={handleRemoveBankAccount}
            onOpenAddProduct={openQuickProductFromHome}
            onOpenAddCustomer={openQuickCustomerFromHome}
            onChangeCurrency={(symbol, code) => {
              const nextState: StoreState = {
                ...state,
                settings: {
                  ...state.settings,
                  currencySymbol: symbol,
                  currencyCode: code,
                },
              };
              stateEditedSinceMountRef.current = true;
              setState(nextState);
              void syncStateToSheets(nextState, `Store currency switched to ${code}.`);
            }}
          />
        )}

        {activePage === 'reports' && (
          <ReportsView
            transactions={state.transactions}
            customers={state.customers}
            canCancelTransactions={permissions.canCancelTransactions}
            onCancelTransaction={handleCancelTransaction}
            currencySymbol={state.settings.currencySymbol}
            permissions={permissions}
            onEmailReport={(subject, body) =>
              triggerGmailWithConfirm(
                state.settings.notifications.alertRecipientEmail,
                subject,
                body,
                'Scheduled / On-Demand Report'
              )
            }
          />
        )}

        {activePage === 'inventory' && (
          <InventoryView
            products={state.products}
            stockMovements={state.stockMovements}
            currencySymbol={state.settings.currencySymbol}
            permissions={permissions}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onQuickRestock={(productId) =>
              setActionModal({ open: true, type: 'restock', productId })
            }
          />
        )}

        {activePage === 'customers' && (
          <CustomersView
            customers={state.customers}
            transactions={state.transactions}
            currencySymbol={state.settings.currencySymbol}
            permissions={permissions}
            onAddCustomer={handleAddCustomer}
            onUpdateCreditLimit={handleUpdateCreditLimit}
            onRecordCreditPayment={(customerId) =>
              setActionModal({ open: true, type: 'credit_payment', customerId })
            }
            onEmailCustomer={(customer) =>
              triggerGmailWithConfirm(
                customer.email,
                `${state.settings.businessName}: Account & Credit Summary`,
                `Hello ${customer.name},\n\nHere is your current account standing with ${state.settings.businessName}:\n- Outstanding Credit Balance: ${state.settings.currencySymbol}${customer.creditBalance.toFixed(
                  2
                )}\n- Approved Credit Limit: ${state.settings.currencySymbol}${customer.creditLimit.toFixed(
                  2
                )}\n- Loyalty Tier: ${customer.loyaltyTier} (${customer.loyaltyPoints} points)\n\nThank you for your continued business.`,
                'Customer Statement'
              )
            }
          />
        )}

        {activePage === 'settings' && (
          <SettingsView
            currentUser={currentUser}
            isGoogleConnected={isGoogleConnected}
            isSyncing={isSyncing}
            lastSyncedAt={lastSyncedAt}
            users={state.users}
            bankAccounts={state.bankAccounts}
            settings={state.settings}
            emailLogs={state.emailLogs}
            onConnectGoogle={() => handleGoogleLogin({ mode: 'existing' })}
            onPushToSheets={() => void promptPushToSheets(state, 'Manual full sync to Google Sheets.')}
            onPullFromSheets={async () => {
              const token = getWorkspaceAccessToken();
              if (!token || !state.settings.spreadsheetId) return;
              const performPull = async () => {
                setConfirmBusy(true);
                try {
                  await syncDownFromGoogle(token, state.settings.spreadsheetId, true);
                  showToast('Pulled latest data from Google Sheets.');
                } catch (err) {
                  showToast(formatGoogleWorkspaceError(err), 'err');
                } finally {
                  setConfirmBusy(false);
                  setConfirmPrompt((prompt) => ({ ...prompt, open: false }));
                }
              };
              if (hasUnsyncedChangesRef.current) {
                setConfirmPrompt({
                  open: true,
                  title: 'Replace pending local changes with Google Sheets data?',
                  description: 'This will discard unsynchronized changes in this browser and load the current Google Sheet. Download a JSON backup first if those local changes may be needed.',
                  confirmLabel: 'Pull Latest & Discard Local',
                  tone: 'danger',
                  onConfirm: performPull,
                });
                return;
              }
              await performPull();
            }}
            onDownloadBackup={() => {
              const backup = {
                exportedAt: new Date().toISOString(),
                app: 'DayBook',
                spreadsheetId: state.settings.spreadsheetId,
                state,
              };
              const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `daybook-backup-${state.settings.spreadsheetId || 'local'}-${new Date().toISOString().slice(0, 10)}.json`;
              link.click();
              URL.revokeObjectURL(url);
              showToast('A local DayBook backup was downloaded. Store it somewhere safe.');
            }}
            onLinkSpreadsheetId={async (newId) => {
              const token = getWorkspaceAccessToken();
              if (!token) return;
              if (hasUnsyncedChangesRef.current) {
                showToast('Sync or download a backup of pending changes before switching spreadsheets.', 'err');
                return;
              }
              try {
                const meta = await getSpreadsheetMetadata(token, newId);
                setState((prev) => ({
                  ...prev,
                  settings: {
                    ...prev.settings,
                    spreadsheetId: meta.spreadsheetId,
                    spreadsheetUrl: meta.spreadsheetUrl,
                    spreadsheetTitle: meta.title,
                  },
                }));
                await syncDownFromGoogle(token, meta.spreadsheetId, true);
                showToast(`Switched to "${meta.title}".`);
              } catch (err) {
                showToast(formatGoogleWorkspaceError(err), 'err');
              }
            }}
            onUpdateSettings={(nextSettings) => {
              const nextState = { ...state, settings: nextSettings };
              stateEditedSinceMountRef.current = true;
              // Update the local calendar preference immediately so date labels
              // rerender using the newly selected calendar before cloud sync finishes.
              try {
                const serializedSettingsState = JSON.stringify(nextState);
                localStorage.setItem(LOCAL_STORAGE_KEY, serializedSettingsState);
                // Keep the active-sheet cache in step with display preferences
                // so reloads and calendar formatting cannot read an old value.
                const activeSheetId = localStorage.getItem(ACTIVE_SHEET_ID_KEY);
                if (activeSheetId) {
                  localStorage.setItem(`${LOCAL_STORAGE_KEY}_${activeSheetId}`, serializedSettingsState);
                }
              } catch (error) {
                console.warn('Could not persist DayBook preferences locally.', error);
              }
              setState(nextState);
              void syncStateToSheets(nextState, 'Preferences updated.');
            }}
            onAddUser={(u) => {
              const created: AppUser = {
                ...u,
                id: `usr-${Date.now()}`,
                addedAt: new Date().toISOString(),
              };
              const nextState = { ...state, users: [...state.users, created] };
              stateEditedSinceMountRef.current = true;
              setState(nextState);
              void syncStateToSheets(nextState, `Added ${created.name} (${created.role}).`);
            }}
            onUpdateUserPermissions={(userId, role, perms) => {
              const nextState = {
                ...state,
                users: state.users.map((u) =>
                  u.id === userId ? { ...u, role, permissions: perms } : u
                ),
              };
              stateEditedSinceMountRef.current = true;
              setState(nextState);
              if (currentUser.id === userId) {
                setCurrentUser((c) => (c ? { ...c, role, permissions: perms } : c));
              }
              void syncStateToSheets(nextState, 'User permissions updated.');
            }}
            onUpdateUserPassword={async (userId, newPasscode) => {
              const hashed = await hashPasscodeSecure(newPasscode);
              const nextState = {
                ...state,
                users: state.users.map((u) =>
                  u.id === userId ? { ...u, passcodeHash: hashed } : u
                ),
              };
              stateEditedSinceMountRef.current = true;
              setState(nextState);
              saveStateLocallyWithBackup(nextState);
              if (currentUser.id === userId) {
                setCurrentUser((c) => (c ? { ...c, passcodeHash: hashed } : c));
              }
              syncStateToSheets(nextState, 'Store password updated.');
            }}
            onRemoveUser={(userId) => {
              const target = state.users.find((u) => u.id === userId);
              if (!target) return;
              if (target.id === currentUser.id) {
                showToast('You cannot remove the account that is currently signed in.', 'err');
                return;
              }
              if (target.role === 'admin' && target.active && state.users.filter((u) => u.active && u.role === 'admin').length <= 1) {
                showToast('The store must retain at least one active administrator.', 'err');
                return;
              }
              setConfirmPrompt({
                open: true,
                title: `Revoke access for ${target.name}?`,
                description: `${target.email} will be removed from authorized store users.`,
                confirmLabel: 'Remove User',
                tone: 'danger',
                onConfirm: async () => {
                  setConfirmBusy(true);
                  const nextState = {
                    ...state,
                    users: state.users.filter((u) => u.id !== userId),
                  };
                  stateEditedSinceMountRef.current = true;
                  setState(nextState);
                  await syncStateToSheets(nextState, `Removed ${target.name}.`, { allowRemovedIds: { Users: true }, forceBackup: true });
                  setConfirmBusy(false);
                  setConfirmPrompt((p) => ({ ...p, open: false }));
                },
              });
            }}
            onAddBankAccount={handleAddBankAccount}
            onRemoveBankAccount={handleRemoveBankAccount}
            onSendTestEmail={(recipient) => {
              const totalSales = state.transactions
                .filter((t) => t.dateISO === todayISO && t.type === 'sale')
                .reduce((s, t) => s + t.totalAmount, 0);
              triggerGmailWithConfirm(
                recipient,
                `${state.settings.businessName} — Daily Digest (${todayISO})`,
                `Daily Digest for ${todayISO}:\n- Today's Sales: ${state.settings.currencySymbol}${totalSales.toFixed(
                  2
                )}\n- Active SKUs: ${state.products.length}\n- Total Customers: ${state.customers.length}`,
                'Manual Digest'
              );
            }}
            onSwitchDemoRole={import.meta.env.DEV ? (role) => {
              const target = state.users.find((u) => u.role === role);
              setCurrentUser(
                target || {
                  id: `demo-${role}`,
                  email: `${role}@daybook.example`,
                  name: role === 'admin' ? 'Store Owner (Admin)' : 'Showroom Cashier',
                  role,
                  permissions: getDefaultPermissionsForRole(role),
                  active: true,
                  addedAt: new Date().toISOString(),
                }
              );
              showToast(
                role === 'admin'
                  ? 'Switched to Admin Workspace.'
                  : 'Switched to Staff Access.'
              );
            } : undefined}
          />
        )}
      </main>

      {/* Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Main navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md shadow-[0_-4px_20px_-4px_rgba(15,23,42,0.06)]"
      >
        <div className="mx-auto grid h-16 max-w-3xl grid-cols-5 items-center px-1 sm:px-4">
          {navItems.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-full min-h-[44px] flex-col items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                  active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-0.5 w-10 rounded-full bg-teal-600"
                  />
                )}
                <span className={active ? 'scale-105 transition-transform' : ''}>{item.icon}</span>
                <span
                  className={`text-[11px] leading-none tracking-tight ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Action Modal */}
      <ActionModal
        open={actionModal.open}
        initialType={actionModal.type}
        initialProductId={actionModal.productId}
        initialCustomerId={actionModal.customerId}
        products={state.products}
        customers={state.customers}
        bankAccounts={state.bankAccounts}
        currencySymbol={state.settings.currencySymbol}
        permissions={permissions}
        onClose={() => setActionModal((m) => ({ ...m, open: false }))}
        onSubmit={handleRecordAction}
        onQuickAddProduct={createAndReturnProduct}
        onQuickAddCustomer={createAndReturnCustomer}
      />

      {/* Quick Add Product Modal from Home "+" menu */}
      {quickProdModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-add-product-title"
        >
          <div className="flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <h2
                id="home-add-product-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Add New Product
              </h2>
              <button
                type="button"
                onClick={() => setQuickProdModalOpen(false)}
                aria-label="Close product form"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleQuickProductSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 sm:px-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="home-prod-name" className="block text-xs font-medium text-slate-700">
                      Product Name
                    </label>
                    <input
                      id="home-prod-name"
                      type="text"
                      required
                      value={qpName}
                      onChange={(e) => setQpName(e.target.value)}
                      placeholder="e.g. Velvet Comforter Pack"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-prod-sku" className="block text-xs font-medium text-slate-700">
                      SKU Code
                    </label>
                    <input
                      id="home-prod-sku"
                      type="text"
                      required
                      value={qpSku}
                      onChange={(e) => setQpSku(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="home-prod-cat" className="block text-xs font-medium text-slate-700">
                      Category
                    </label>
                    <input
                      id="home-prod-cat"
                      type="text"
                      required
                      value={qpCategory}
                      onChange={(e) => setQpCategory(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-prod-unit" className="block text-xs font-medium text-slate-700">
                      Unit Type
                    </label>
                    <select
                      id="home-prod-unit"
                      value={qpUnitType}
                      onChange={(e) => setQpUnitType(e.target.value as UnitType)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    >
                      {QUICK_UNIT_TYPES.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="home-prod-pcs" className="block text-xs font-medium text-slate-700">
                      Items per {qpUnitType}
                    </label>
                    <input
                      id="home-prod-pcs"
                      type="number"
                      min="1"
                      required
                      value={qpUnitsPerPack}
                      onChange={(e) => setQpUnitsPerPack(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="home-prod-cost" className="block text-xs font-medium text-slate-700">
                      Cost ({state.settings.currencySymbol.trim()})
                    </label>
                    <input
                      id="home-prod-cost"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={qpCost}
                      onChange={(e) => setQpCost(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-prod-sell" className="block text-xs font-medium text-slate-700">
                      Sell ({state.settings.currencySymbol.trim()})
                    </label>
                    <input
                      id="home-prod-sell"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={qpSell}
                      onChange={(e) => setQpSell(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-prod-stock" className="block text-xs font-medium text-slate-700">
                      Stock Qty
                    </label>
                    <input
                      id="home-prod-stock"
                      type="number"
                      min="0"
                      required
                      value={qpStock}
                      onChange={(e) => setQpStock(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => setQuickProdModalOpen(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap sm:flex-initial"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap sm:flex-initial"
                >
                  Add Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Add Customer Modal from Home "+" menu */}
      {quickCustModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-add-customer-title"
        >
          <div className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
              <h2
                id="home-add-customer-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Add New Customer
              </h2>
              <button
                type="button"
                onClick={() => setQuickCustModalOpen(false)}
                aria-label="Close customer form"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleQuickCustomerSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 sm:px-6">
                <div>
                  <label htmlFor="home-cust-name" className="block text-xs font-medium text-slate-700">
                    Customer Full Name
                  </label>
                  <input
                    id="home-cust-name"
                    type="text"
                    required
                    value={qcName}
                    onChange={(e) => setQcName(e.target.value)}
                    placeholder="e.g. Hanna Kebede"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="home-cust-biz" className="block text-xs font-medium text-slate-700">
                    Business / Shop Name (optional)
                  </label>
                  <input
                    id="home-cust-biz"
                    type="text"
                    value={qcBusiness}
                    onChange={(e) => setQcBusiness(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="home-cust-phone" className="block text-xs font-medium text-slate-700">
                      Phone
                    </label>
                    <input
                      id="home-cust-phone"
                      type="tel"
                      required
                      value={qcPhone}
                      onChange={(e) => setQcPhone(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="home-cust-limit" className="block text-xs font-medium text-slate-700">
                      Credit Limit ({state.settings.currencySymbol.trim()})
                    </label>
                    <input
                      id="home-cust-limit"
                      type="number"
                      min="0"
                      step="50"
                      required
                      value={qcLimit}
                      onChange={(e) => setQcLimit(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input type="checkbox" checked={qcHasOpeningDebt} onChange={(e) => setQcHasOpeningDebt(e.target.checked)} className="rounded border-slate-300 text-teal-700 focus:ring-teal-600" />
                    Does this customer already owe money?
                  </label>
                  {qcHasOpeningDebt && (
                    <div className="mt-2">
                      <label htmlFor="home-cust-opening-debt" className="block text-xs font-medium text-slate-700">Starting debt ({state.settings.currencySymbol.trim()})</label>
                      <input id="home-cust-opening-debt" type="number" min="0.01" step="0.01" required value={qcOpeningDebt} onChange={(e) => setQcOpeningDebt(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-teal-700 focus:outline-none" />
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor="home-cust-email" className="block text-xs font-medium text-slate-700">
                    Email (optional)
                  </label>
                  <input
                    id="home-cust-email"
                    type="email"
                    value={qcEmail}
                    onChange={(e) => setQcEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => setQuickCustModalOpen(false)}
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

      {/* Explicit Workspace Mutation Confirmation Dialog */}
      <ConfirmDialog
        prompt={confirmPrompt}
        isLoading={confirmBusy}
        onClose={() => setConfirmPrompt((p) => ({ ...p, open: false }))}
      />
    </div>
  );
}
