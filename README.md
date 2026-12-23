# DayBook

DayBook is a React + TypeScript inventory, sales, expense and customer-credit management application. It uses Google Sheets/Drive as its current cloud data store and browser storage as its local-first cache.

## Run locally on Windows

Prerequisite: install Node.js (LTS).

Open Command Prompt in this folder (File Explorer address bar → type `cmd`) and run:

```cmd
npm install
npm run dev
```

Open `http://localhost:3000`. Keep the Command Prompt window open while testing.

For type checks and domain tests:

```cmd
npm run lint
npm test
npm run build
```

## Google setup

The app uses Firebase Google Sign-In and the signed-in user's Google Sheets/Drive access. Add `localhost` to Firebase Authentication → Settings → Authorized domains for local testing. For Cloudflare Pages, add the project's exact `pages.dev` hostname as well. The DayBook password is an app/workspace lock; it does not replace Google authorization.

## Data safety

- Saves are first written to this browser's local storage and then synchronized in the background.
- A visible pending-sync state means cloud synchronization has not yet completed. Do not clear site data while it is pending.
- Settings has a **Download Backup** action. Backup JSON files contain customer and business information; keep them private and never commit them to GitHub.
- The app attempts a daily Drive copy before updates, but backup creation depends on Google Drive authorization. Verify that backup files appear in Drive and can be opened.
- Read `SECURITY-AUDIT.md` and `DEPLOYMENT-NOTES.md` before using real business data or multiple devices.

## Deployment

For Cloudflare Pages, use `npm run build` as the build command and `dist` as the output directory. No purchased domain is required; Cloudflare provides a `pages.dev` hostname. See `DEPLOYMENT-NOTES.md` for OAuth and security configuration.
