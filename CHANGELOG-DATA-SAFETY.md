# DayBook data-safety and workflow update

## Saving and synchronization

- Ordinary changes are committed to browser storage immediately; Google Sheets sync is queued in the background so a form save does not wait for the network.
- Pending changes remain marked until the cloud write completes. If the browser is about to close while changes are pending, it requests confirmation.
- A failed browser-storage write now generates a visible warning. Offline work must not continue when browser persistence has failed.
- The sync process checks a seven-tab cloud fingerprint and record IDs before writing. A stale or incomplete device snapshot is refused.
- All seven Sheets tabs are updated and truncated in one atomic Sheets `batchUpdate` request.
- A dated local recovery snapshot is kept per spreadsheet (where browser quota permits), and Settings offers a JSON backup download.
- The app attempts one Google Drive copy per spreadsheet per day. A user-confirmed removal requests a fresh copy; if Drive backup creation fails, the removal is not sent to Google Sheets.

## Password and employee login

- The first administrator sets a password (minimum eight characters) while creating/initializing the DayBook workspace.
- On later visits, the workspace requires the separate DayBook password. Google authorization remains a separate permission to read/write the spreadsheet.
- New employee accounts must be assigned a password (minimum eight characters) when created. Admin can reset a user's password in Settings.
- New password hashes use PBKDF2-SHA-256 with a random salt and 310,000 iterations. Existing legacy hashes are upgraded after a successful login.

## New customer opening debt

- Customer creation includes an optional Existing Outstanding Debt field.
- A positive amount updates the customer's credit balance and creates an `opening_balance` ledger record. It is not treated as a new sale or sales revenue.

## Cancel a saved action

- Admins and managers can cancel (void) transactions from Home activity and Reports.
- The original record remains visible as Cancelled for audit history; it is excluded from reports/sales summaries.
- Applicable stock, bank, customer credit, loyalty-point and order-count effects are reversed.
- Cancellation is refused when it would make stock negative or when later credit repayments need to be cancelled first.
- Staff do not receive cancellation permission by default; an administrator can adjust individual permissions.

## Notes

This revision is still a browser-to-Google-Sheets application. See `SECURITY-AUDIT.md` for important limitations and the backend/database architecture recommended before multi-user production use.


## Spreadsheet selection guard

- Create New Sheet checks Drive for an exact same-name spreadsheet and stops instead of creating an accidental duplicate. The Google Sheets create request itself creates a separate spreadsheet; it does not replace an existing file.
- Continue Existing Sheet no longer chooses the first arbitrary spreadsheet in Drive. It requires an unambiguous DayBook match or the exact Spreadsheet ID/link.

## Verification performed in this environment

- Parsed all 18 TypeScript/TSX source files successfully (syntax check).
- Type-checked the standalone ledger/domain logic and Google Workspace service successfully with TypeScript.
- Ran the ledger unit tests: 19 passed, 0 failed.
- A complete Vite production build and `npm audit` were not completed because npm dependency installation timed out in this environment. Run `npm install`, `npm run lint`, `npm test`, and `npm run build` on your computer before deployment.


## Additional improvements in this revision

- Kept Google Sheets as the cloud source of truth; no database migration was introduced.
- Normal record saves no longer generate success popups for each background sync. Sync state is shown as a compact header indicator; meaningful errors and backup failures remain visible.
- Added a second local recovery layer using IndexedDB. It keeps up to ten recent snapshots per spreadsheet and can restore the newest saved workspace if the localStorage cache is missing or invalid. The existing localStorage cache remains the synchronous save path.
- The header now shows Offline, Syncing, Sync pending, Local, or Synced status. Pending work is retried when connectivity returns; manual retry remains available.
- Customer creation now asks whether the customer already has debt and only shows/requires the starting balance when the answer is yes. The amount continues to be recorded as an opening-balance ledger entry, not sales revenue.
- Replaced the app mark with a simpler ledger/check icon. Updated PWA icon PNGs to match.

## Important operating note

IndexedDB and localStorage are both browser/device storage, not a substitute for Google Drive backups. Browser cleanup, device loss, or profile removal can still remove local copies. Verify that dated Drive backup copies are appearing, and periodically download a separate JSON backup. Google Sheets concurrent-edit limitations and client-side authorization limitations documented in `SECURITY-AUDIT.md` still apply.
