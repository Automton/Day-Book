# DayBook security and data-integrity review

Review scope: the supplied React/TypeScript/PWA codebase and the client-side Google Sheets/Drive integration. This is a source review, not a penetration test, external dependency audit, or production configuration review.

## Changes made in this revision

- Saves are written to browser storage first, then queued for Google Sheets in the background. The UI does not wait for the network before returning from ordinary save handlers.
- A pending-sync state is persisted and a `beforeunload` warning is shown while local changes still need to reach Sheets.
- Per-spreadsheet browser recovery snapshots are retained (up to five small snapshots) and Settings provides a manual JSON backup download. JSON backups contain business/customer data and must be stored securely.
- Before writing, DayBook checks the remote sheet fingerprint and compares record IDs. If this browser appears stale or is missing cloud records, the write is refused rather than silently replacing those records.
- All seven tabs are now written/truncated in a single Google Sheets `spreadsheets.batchUpdate` request. This is atomic at the API request level, unlike the previous separate values-write and clear calls.
- A Drive copy is attempted once per day before normal sync. A destructive removal requests a forced Drive copy first; if that copy fails, the cloud deletion is stopped.
- Fingerprints now cover the same seven tabs during pull, preflight, and post-write verification.
- A transaction cancellation is a void/audit entry, not a hard delete. Its stock, bank and customer balance effects are reversed where applicable. Cancelled entries remain visible in activity history but are omitted from financial summaries.
- New customer opening debt is recorded as an `opening_balance` ledger entry, not a sale, so it does not inflate sales revenue.
- New employee accounts must be given an eight-character-or-longer password at creation, matching the separate DayBook password-unlock flow.
- Password values are salted PBKDF2-SHA-256 hashes (310,000 iterations) in new/updated records. Legacy hashes are upgraded at successful login.
- Demo role switching is limited to development builds.
- Basic browser security headers are added for Cloudflare Pages via `public/_headers`.


### Spreadsheet selection and accidental creation protection

The Google Sheets `spreadsheets.create` call creates a new file ID; it does not replace or delete an existing spreadsheet. The updated Create New Sheet flow checks Drive for a same-named spreadsheet first and stops if one is found. Continue Existing Sheet no longer falls back to the first arbitrary spreadsheet in Drive: it requires one unambiguous DayBook candidate or an exact spreadsheet ID/link. These checks reduce accidental duplicates and wrong-workbook connections, but the Drive duplicate check depends on the Google `drive.file` scope making the existing app-created file visible.

## Findings that still matter before real business use

### Critical: there is no trusted server-side authorization boundary

The React application calls Google APIs directly from the browser. Role permissions and the DayBook password check run client-side. A technically capable user can modify browser code/state, inspect local storage, or call Google APIs using their own authorized Google access token. The DayBook password is a workspace lock, not server-enforced authentication. PBKDF2 makes stored password hashes harder to guess offline; it does not make client-side authorization authoritative.

**Required production change:** move authorization and business writes behind a trusted backend (for example a Cloudflare Worker plus a server-side database). Enforce user identity, role permissions, tenant isolation, and rate limits on that backend. Never put service-account private keys or other server secrets in the browser bundle.

### High: a Google Sheets Editor can bypass DayBook

Anyone with Editor access to the underlying spreadsheet can open the raw tabs and change or delete records outside the application. DayBook's UI permissions cannot prevent this. Sheet protection can reduce accidental edits but is not a substitute for backend authorization.

### High: spreadsheet sync cannot fully serialize simultaneous edits

The fingerprint comparison detects changes that occurred before a device's preflight read. It cannot eliminate a race in which two devices both read the same fingerprint and then write at nearly the same time. Google Sheets is also not a transactional inventory database. For several employees working concurrently, use a backend database with atomic updates and treat Sheets as export/reporting/backup.

### High: browser storage is not encrypted

The local state is stored synchronously in `localStorage`, with additional rolling recovery snapshots in IndexedDB. Both are readable by someone with access to the browser profile or developer tools and may contain customer names, phone/email addresses, balances, transaction history and password hashes. Either store can be cleared by browser cleanup, user action, profile removal or storage quota pressure. IndexedDB provides a second recovery layer, not encryption or a guarantee against device loss. The app now warns on local-storage write failure, but this does not make browser storage durable or encrypted.

**Operational safeguard:** use device-level disk encryption and a separate Windows/macOS login, keep the browser profile private, download regular backups, and verify Google Drive backups. Do not use an unmanaged/shared computer for customer data.

### Medium: Google OAuth requests broad permissions

The current OAuth provider requests Google Sheets access, `drive.file`, and Gmail send access. Gmail send is only needed for email features; remove that scope if those features are not used. Review the OAuth consent screen and only request permissions the product actually needs. Google publishing/verification remains a Cloud Console task.

### Medium: Firebase web config is public client configuration

`firebase-applet-config.json` contains the Firebase web app configuration/API key. A Firebase web API key is not a service-account secret, but it must be restricted in Google Cloud to the intended APIs and application domains. Configure Firebase Authorized Domains for localhost and the production `pages.dev` hostname, and configure OAuth consent/publishing appropriately.

### Medium: backup availability depends on OAuth/Drive permission

The app attempts to create a daily Drive copy using the signed-in user's Google authorization. This can fail if Drive scope/permissions are insufficient, the file is not accessible through the granted scope, or the user revokes access. Normal sync reports a warning when this happens. Forced cloud deletion is stopped when a required copy cannot be made. A Drive backup is not guaranteed until you have verified the copy appears in Drive.

### Medium: export files contain private business data

The Settings JSON backup includes the full local state, which may include customer contact details and password hashes. Store it in a private location and never commit it to GitHub or send it through public channels.

### Low: automated dependency vulnerability audit is still required

The repository's package tree must be checked with `npm audit` after dependencies install successfully. This environment did not complete a registry-backed install/audit, so no claim is made that every dependency is free of known vulnerabilities. Keep packages and the lockfile current, review audit output, and test upgrades before deployment.

## Configuration and secret scan

- No Google service-account private key or OAuth client secret was found in the reviewed source tree.
- `.env.example` contains a placeholder value, not a usable secret.
- Firebase web configuration is present and is public client configuration; restrict it as described above.
- Do not add `.env.local`, real Gemini API keys, OAuth client secrets, service-account JSON, or private signing keys to GitHub. If a private credential was ever committed, rotate it; deleting the file in a later commit does not remove it from Git history.

## Known limits of the data-safety changes

- The app still writes complete snapshots to Sheets; the atomic batch prevents a partial multi-call write, and the preflight blocks known stale/missing records, but the simultaneous-writer race remains.
- Local browser backups are per browser profile/device and are not shared across devices.
- The Drive daily-backup date is tracked in that browser's local storage; a different device may create another copy on the same day.
- The standard read ranges currently cover rows 1–5000. If a tab grows beyond that, the app needs pagination/expanded-range support before relying on it at that scale.
- No backup system replaces testing a restore. Verify the backup copy opens and contains the expected tabs/records.

## Verification limitations

- The 19 domain/ledger tests pass in the available isolated test run, and the ledger plus Google Workspace service type-check successfully.
- All TS/TSX files passed syntax parsing.
- A full Vite build and registry-backed `npm audit` were not completed: dependency installation timed out in this environment. Run `npm audit` and the repository's lint/test/build scripts after a successful local `npm install` before deployment.
