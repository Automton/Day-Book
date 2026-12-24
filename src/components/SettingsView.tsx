import React, { useState } from 'react';
import {
  Building2,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Shield,
  Table2,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  AppUser,
  BankAccount,
  EmailLogItem,
  RolePermissions,
  StoreSettings,
  UserRole,
} from '../types';
import {
  CURRENCY_OPTIONS,
  formatCurrency,
  getDefaultPermissionsForRole,
  hashPasscodeSecure,
  resolveCurrencyOption,
} from '../utils/ledger';

interface SettingsViewProps {
  currentUser: AppUser;
  isGoogleConnected: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  users: AppUser[];
  bankAccounts: BankAccount[];
  settings: StoreSettings;
  emailLogs: EmailLogItem[];
  onConnectGoogle: () => void;
  onPushToSheets: () => void;
  onPullFromSheets: () => void;
  onDownloadBackup: () => void;
  onLinkSpreadsheetId: (spreadsheetId: string) => void;
  onUpdateSettings: (next: StoreSettings) => void;
  onAddUser: (user: Omit<AppUser, 'id' | 'addedAt'>) => void;
  onUpdateUserPermissions: (userId: string, role: UserRole, permissions: RolePermissions) => void;
  onUpdateUserPassword: (userId: string, newPasscode: string) => void | Promise<void>;
  onRemoveUser: (userId: string) => void;
  onAddBankAccount: (acc: Omit<BankAccount, 'id' | 'updatedAt'>) => void;
  onRemoveBankAccount: (acc: BankAccount) => void;
  onSendTestEmail: (recipient: string) => void;
  onSwitchDemoRole?: (role: UserRole) => void;
}

const PERMISSION_LABELS: Array<{ key: keyof RolePermissions; label: string }> = [
  { key: 'canViewBalanceDissection', label: 'Balance Breakdown' },
  { key: 'canRecordSales', label: 'Record Sales' },
  { key: 'canRecordRestock', label: 'Restock' },
  { key: 'canRecordExpense', label: 'Expenses' },
  { key: 'canManageCreditLimits', label: 'Credit Limits' },
  { key: 'canManageProducts', label: 'Edit Products' },
  { key: 'canViewReports', label: 'View Reports' },
  { key: 'canManageSettings', label: 'Admin Settings' },
  { key: 'canCancelTransactions', label: 'Cancel / Void Transactions' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  isGoogleConnected,
  isSyncing,
  lastSyncedAt,
  users,
  bankAccounts,
  settings,
  emailLogs,
  onConnectGoogle,
  onPushToSheets,
  onPullFromSheets,
  onDownloadBackup,
  onLinkSpreadsheetId,
  onUpdateSettings,
  onAddUser,
  onUpdateUserPermissions,
  onUpdateUserPassword,
  onRemoveUser,
  onAddBankAccount,
  onRemoveBankAccount,
  onSendTestEmail,
  onSwitchDemoRole,
}) => {
  const isAdmin = currentUser.permissions.canManageSettings;

  const [sheetIdInput, setSheetIdInput] = useState(settings.spreadsheetId);

  // Add User state
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userRole, setUserRole] = useState<UserRole>('staff');
  const [userPasscode, setUserPasscode] = useState('');
  const [userFormError, setUserFormError] = useState('');

  // Inline password reset per user
  const [editingPasswordForId, setEditingPasswordForId] = useState<string | null>(null);
  const [passwordDraft, setPasswordDraft] = useState('');

  // Add Bank Account state
  const [accName, setAccName] = useState('');
  const [accBank, setAccBank] = useState('');
  const [accType, setAccType] = useState<'bank' | 'cash' | 'mobile'>('bank');
  const [accMask, setAccMask] = useState('');
  const [accBalance, setAccBalance] = useState('0');

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
            Admin Permission Required
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
            Signed in as <strong>{currentUser.name}</strong> ({currentUser.role}). Managing user
            roles, bank accounts, and Google Sheets configuration is restricted to Administrators.
          </p>
          {onSwitchDemoRole && !isGoogleConnected && (
            <button
              type="button"
              onClick={() => onSwitchDemoRole('admin')}
              className="mt-5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Switch to Admin Preview Role
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleAddUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userEmail.trim() || !userName.trim()) return;
    if (userPasscode.trim().length < 4) {
      setUserFormError('Every DayBook user needs a password of at least 4 characters.');
      return;
    }
    setUserFormError('');
    const passcodeHash = await hashPasscodeSecure(userPasscode.trim());
    onAddUser({
      email: userEmail.trim().toLowerCase(),
      name: userName.trim(),
      role: userRole,
      permissions: getDefaultPermissionsForRole(userRole),
      active: true,
      passcodeHash,
    });
    setUserName('');
    setUserEmail('');
    setUserRole('staff');
    setUserPasscode('');
  };

  const handleAddBankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    onAddBankAccount({
      name: accName.trim(),
      institution: accBank.trim() || 'Bank',
      type: accType,
      accountNumberMasked: accMask.trim() || 'New',
      balance: Number(accBalance) || 0,
    });
    setAccName('');
    setAccBank('');
    setAccMask('');
    setAccBalance('0');
  };

  return (
    <div className="space-y-6">
      {/* 1. Google Sheets & Google Drive Backend */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <Table2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Google Sheets &amp; Google Drive Sync
              </h2>
              <p className="text-xs text-slate-500">
                {isGoogleConnected
                  ? `Connected to "${settings.spreadsheetTitle}" · ${
                      lastSyncedAt ? `Last synced ${lastSyncedAt}` : 'Ready'
                    }`
                  : 'Running in local workspace mode. Connect Google to persist everything in Google Sheets on Drive.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onDownloadBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download Backup
            </button>
            {isGoogleConnected ? (
              <>
                {settings.spreadsheetUrl && (
                  <a
                    href={settings.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Open in Sheets
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onPullFromSheets}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Pull Latest
                </button>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onPushToSheets}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Sync to Sheets
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onConnectGoogle}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                Connect Google Account
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sheet-id-link" className="block text-xs font-medium text-slate-700">
              Active Google Spreadsheet ID (share with Staff so everyone uses the same Sheet)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="sheet-id-link"
                type="text"
                value={sheetIdInput}
                onChange={(e) => setSheetIdInput(e.target.value)}
                placeholder="Auto-created when connected to Google"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              {isGoogleConnected && sheetIdInput.trim() && (
                <button
                  type="button"
                  onClick={() => onLinkSpreadsheetId(sheetIdInput.trim())}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Switch Sheet
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="sync-interval" className="block text-xs font-medium text-slate-700">
              Real-Time Background Sync Interval (seconds)
            </label>
            <select
              id="sync-interval"
              value={settings.autoSyncIntervalSec}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  autoSyncIntervalSec: Number(e.target.value),
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              <option value={15}>Every 15 seconds</option>
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every 60 seconds</option>
              <option value={0}>Manual sync only</option>
            </select>
          </div>
        </div>
      </section>

      {/* 2. User Roles & Permissions */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                User Roles &amp; Limited Access Permissions
              </h2>
              <p className="text-xs text-slate-500">
                Control which staff members can view bank balances, edit products, adjust credit
                limits, or view analytics
              </p>
            </div>
          </div>

          {onSwitchDemoRole && !isGoogleConnected && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Preview as:</span>
              <button
                type="button"
                onClick={() => onSwitchDemoRole('staff')}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Test Staff View
              </button>
            </div>
          )}
        </div>

        {/* Add User Row */}
        {userFormError && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{userFormError}</p>}
        <form
          onSubmit={(e) => void handleAddUserSubmit(e)}
          className="mt-4 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            value={userName}
            onChange={(e) => setUserName(e.target.value)}
            placeholder="Staff full name"
            aria-label="New user name"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
          />
          <input
            type="email"
            required
            value={userEmail}
            onChange={(e) => setUserEmail(e.target.value)}
            placeholder="Google account email"
            aria-label="New user email"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={4}
            value={userPasscode}
            onChange={(e) => setUserPasscode(e.target.value)}
            placeholder="Password (4+ characters)"
            aria-label="New user password"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
          />
          <select
            value={userRole}
            onChange={(e) => setUserRole(e.target.value as UserRole)}
            aria-label="New user role"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
          >
            <option value="staff">Staff (Limited)</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin (Full)</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add User
          </button>
        </form>

        {/* Users List & Granular Permission Toggles */}
        <div className="mt-4 divide-y divide-slate-200">
          {users.map((u) => {
            const isSelf = u.email.toLowerCase() === currentUser.email.toLowerCase();
            const isEditingPass = editingPasswordForId === u.id;
            return (
              <div key={u.id} className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-display text-sm font-semibold text-slate-900">
                      {u.name} {isSelf ? '(You)' : ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      {u.email} · {u.passcodeHash ? 'Password active' : 'Google Sign-In only'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isEditingPass ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!passwordDraft.trim()) return;
                          void onUpdateUserPassword(u.id, passwordDraft.trim());
                          setEditingPasswordForId(null);
                          setPasswordDraft('');
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="password"
                          required
                          minLength={4}
                          value={passwordDraft}
                          onChange={(e) => setPasswordDraft(e.target.value)}
                          placeholder="New password"
                          aria-label={`New password for ${u.name}`}
                          className="w-32 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPasswordForId(null);
                            setPasswordDraft('');
                          }}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPasswordForId(u.id);
                          setPasswordDraft('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <KeyRound className="h-3 w-3" aria-hidden="true" />
                        Set Password
                      </button>
                    )}

                    <select
                      value={u.role}
                      disabled={isSelf}
                      aria-label={`Role for ${u.name}`}
                      onChange={(e) => {
                        const nextRole = e.target.value as UserRole;
                        onUpdateUserPermissions(
                          u.id,
                          nextRole,
                          getDefaultPermissionsForRole(nextRole)
                        );
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 disabled:opacity-60"
                    >
                      <option value="admin">Admin</option>
                      <option value="manager">Manager</option>
                      <option value="staff">Staff</option>
                    </select>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => onRemoveUser(u.id)}
                        aria-label={`Remove ${u.name}`}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-3">
                  {PERMISSION_LABELS.map((perm) => (
                    <label
                      key={perm.key}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={u.permissions[perm.key]}
                        disabled={isSelf && perm.key === 'canManageSettings'}
                        onChange={(e) =>
                          onUpdateUserPermissions(u.id, u.role, {
                            ...u.permissions,
                            [perm.key]: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Automated Email Notifications (Gmail) & Bank Accounts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Gmail Notifications */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <Mail className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-slate-900">
                Automated Email Alerts (Gmail)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onSendTestEmail(settings.notifications.alertRecipientEmail)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Send Digest Now
            </button>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor="alert-email" className="block text-xs font-medium text-slate-700">
                Admin Alert Recipient Email
              </label>
              <input
                id="alert-email"
                type="email"
                value={settings.notifications.alertRecipientEmail}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    notifications: {
                      ...settings.notifications,
                      alertRecipientEmail: e.target.value,
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="space-y-2 pt-1">
              {(
                [
                  { key: 'lowStockAlerts', label: 'Alert when any product falls below reorder level' },
                  { key: 'creditLimitAlerts', label: 'Alert when customer exceeds 80% credit limit' },
                  { key: 'dailySummaryEmail', label: 'Enable daily sales & cashflow summary email' },
                  { key: 'customerPaymentReceipts', label: 'Send customer email on credit repayment' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 text-xs text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={settings.notifications[item.key]}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        notifications: {
                          ...settings.notifications,
                          [item.key]: e.target.checked,
                        },
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            {emailLogs.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="text-xs font-medium text-slate-500">Recent Email Activity</div>
                <div className="mt-2 space-y-1.5">
                  {emailLogs.slice(0, 3).map((em) => (
                    <div key={em.id} className="text-xs text-slate-600">
                      <span className="font-medium text-slate-800">{em.subject}</span> · {em.to} (
                      {em.status})
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Bank Accounts & System Preferences */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
            <Building2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Bank Accounts &amp; Store Preferences
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="biz-name" className="block text-xs font-medium text-slate-700">
                Store / Business Name
              </label>
              <input
                id="biz-name"
                type="text"
                value={settings.businessName}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, businessName: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="currency-sym" className="block text-xs font-medium text-slate-700">
                Store Currency
              </label>
              <select
                id="currency-sym"
                value={resolveCurrencyOption(settings.currencySymbol).symbol}
                onChange={(e) => {
                  const chosen = resolveCurrencyOption(e.target.value);
                  onUpdateSettings({
                    ...settings,
                    currencySymbol: chosen.symbol,
                    currencyCode: chosen.code,
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.symbol}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="calendar-type" className="block text-xs font-medium text-slate-700">
                Calendar System
              </label>
              <select
                id="calendar-type"
                value={settings.calendarType === 'ethiopian' ? 'ethiopian' : 'gregorian'}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    calendarType: e.target.value as 'gregorian' | 'ethiopian',
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                <option value="gregorian">Gregorian calendar</option>
                <option value="ethiopian">Ethiopian calendar</option>
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                Changes the date format across DayBook. Your choice is saved with this workspace.
              </p>
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="text-xs font-medium text-slate-700">Configured Accounts</div>
            <div className="mt-2 divide-y divide-slate-100">
              {bankAccounts.map((acc) => (
                <div key={acc.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900">{acc.name}</span>
                    <span className="ml-1.5 text-slate-500">
                      ({acc.institution} · {acc.accountNumberMasked})
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(acc.balance, settings.currencySymbol)}
                    </span>
                    {bankAccounts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveBankAccount(acc)}
                        aria-label={`Remove ${acc.name}`}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddBankSubmit} className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                required
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Account label"
                aria-label="New account name"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
              <input
                type="text"
                value={accBank}
                onChange={(e) => setAccBank(e.target.value)}
                placeholder="Bank / Till name"
                aria-label="Bank institution"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
              />
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as 'bank' | 'cash' | 'mobile')}
                aria-label="Account type"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="bank">Bank Account</option>
                <option value="mobile">Mobile Wallet</option>
                <option value="cash">Cash Drawer</option>
              </select>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  value={accBalance}
                  onChange={(e) => setAccBalance(e.target.value)}
                  placeholder="Opening bal"
                  aria-label="Opening balance"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900"
                />
                <button
                  type="submit"
                  aria-label="Add bank account"
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>

      {/* 4. App Icon & Hosting Kit */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <img
              src="/pwa-512x512.png"
              alt="DayBook app icon preview"
              className="h-14 w-14 shrink-0 rounded-2xl shadow-sm"
            />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                App Icon &amp; Install Assets
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Used automatically for browser tabs, Android/Desktop PWA install, and iOS Home
                Screen. Download the icon files below for external hosting.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/pwa-512x512.png"
              download="daybook-icon-512.png"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download PNG (512px)
            </a>
            <a
              href="/icon.svg"
              download="daybook-icon.svg"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download Vector SVG
            </a>
          </div>
        </div>
      </section>
    </div>
  );
};

