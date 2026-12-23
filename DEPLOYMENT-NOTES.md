# DayBook deployment and account setup

## What changed in this revision

- The app now returns to the password screen on every page reload; it no longer restores an unlocked user session automatically.
- A newly created spreadsheet requires an admin password of at least 8 characters. The old visible quick-fill demo-password shortcuts were removed.
- Local changes are marked as pending before attempting a Sheets write. Offline or disconnected saves remain in the browser's local cache and are retried when connectivity/Google access returns.
- Saves are local-first: the UI returns immediately after persisting to the browser, and Google Sheets writes run through one serial background queue.
- The seven-tab snapshot is replaced and truncated in one atomic Sheets `spreadsheets.batchUpdate` request.
- Before each write, the app compares the current cloud fingerprint and record IDs with the last pulled/synced baseline. Stale or incomplete devices are stopped instead of overwriting newer cloud data.
- It attempts a dated Drive copy before normal daily writes and a forced copy before explicit deletions. Verify that backups appear in Drive; OAuth or Drive permissions can still prevent them.
- A persistent header status indicates that device-local changes are waiting to sync, and the browser is asked to keep local storage persistent where supported.

## Cloudflare Pages: no purchased domain required

Cloudflare Pages gives each project a free address like `https://your-project.pages.dev`. You can deploy and use that address without buying a domain.

Recommended Pages settings:

- Build command: `npm run build`
- Build output directory: `dist`
- Framework preset: Vite (or None, with the same build/output settings)
- Root directory: `/`

Connect the GitHub repository in Cloudflare Pages and deploy. Every deployment will use the Pages subdomain unless you later attach a custom domain.

## Google sign-in: removing the test-user restriction

This app calls Google Sheets and Drive APIs using the signed-in user's Google access token. A store password is an app/workspace unlock; it does **not** grant permission to read or write that person's Google Drive. Therefore Google OAuth cannot safely be removed from this browser-only architecture while keeping per-user Sheets access.

To stop manually adding each Google account as an OAuth test user:

1. Open Google Cloud Console for the project configured in `firebase-applet-config.json`.
2. Open Google Auth Platform / OAuth consent screen (the menu wording may vary).
3. Set the audience to External, complete the required app details, and change Publishing status from Testing to In production.
4. Complete Google's verification requirements for the sensitive scopes used by this app (Google Sheets, Drive, and Gmail send). Google may show an unverified-app warning or impose limits until verification is complete.
5. In Firebase Console → Authentication → Settings → Authorized domains, add the exact Cloudflare hostname, e.g. `your-project.pages.dev`.
6. Confirm the OAuth client used by Firebase has the Firebase auth handler URI configured as an authorized redirect URI. Do not add a made-up callback URL.

Publishing to Production is the step that removes the OAuth test-user allowlist. It does not guarantee Google will waive verification for sensitive scopes.

## Offline behavior and important limitation

Offline changes are saved in this browser's local storage and are flagged as pending. When the browser is online and Google access is connected, DayBook retries the queued latest state automatically. Do not clear browser site data while the pending-sync indicator is showing. Local browser storage is device/browser-specific; it is not a separate Word/text file and it is not automatically copied to another device.

## Before using with real business data

- Replace the sample starter catalog and sample balances when creating the real store sheet (uncheck starter data if you want an empty store).
- Keep a separate Google Drive backup/version history for the spreadsheet and periodically verify that a copied workbook can be opened.
- Download the DayBook JSON backup regularly and keep it outside the repository on a private drive.
- The store password is a client-side workspace lock, not a server-enforced multi-tenant security boundary. Anyone who can inspect the browser's local data or the Google Sheet with Editor access may be able to access the stored data. For stronger account isolation, the next architecture step is a Cloudflare Worker/API with server-side identity and a controlled Google service account or OAuth token flow.


## Creating versus connecting spreadsheets

- `Create New Sheet` calls the Google Sheets create API, which produces a new spreadsheet ID and a separate file in the signed-in user's Drive; it does not overwrite the existing DayBook file. The app now checks for an existing same-named workbook first and stops to prevent accidental duplicates. Use a distinct name only when intentionally creating a second business.
- `Continue Existing Sheet` uses the remembered Spreadsheet ID, a pasted exact ID/link, or one unambiguous DayBook match. It never attaches to an arbitrary first spreadsheet. If more than one candidate exists, paste the intended Spreadsheet ID.
- Normal saves are local-first and background-synced. First-time Google authorization and first spreadsheet creation still require network access. After a full reload, the Google access token is intentionally kept out of browser storage; the user may need to reconnect Google before cloud synchronization resumes. The separate DayBook password unlocks the local workspace.
