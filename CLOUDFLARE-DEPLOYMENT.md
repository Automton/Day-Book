# DayBook — Cloudflare Pages deployment

This project is a Vite static web application. The archive root is the project root (the `package.json` file is at the top level).

## Cloudflare Pages settings

- Framework preset: **Vite**
- Production branch: use a separate testing branch first (for example `daybook-reliability-test`)
- Root directory: `/`
- Build command: `npm run build`
- Build output directory: `dist`
- Node.js version environment variable: `NODE_VERSION=22.16.0`

Do not configure a server-side `npm start` command; Pages serves the static files produced by Vite.

## Before deploying

1. Commit the entire project root, including `package.json`, `vite.config.ts`, `tsconfig.json`, `src/`, `public/`, `firebase-applet-config.json`, and `.nvmrc`.
2. Do not commit `node_modules/`, `dist/`, `.env.local`, Google service-account keys, OAuth client secrets, local DayBook JSON backups, or customer-data exports.
3. In Firebase Authentication → Settings → Authorized domains, add the exact Pages hostname after the first preview deployment exists.
4. In Google Cloud, configure the OAuth consent screen and required APIs/scopes for the Google account flow. Cloudflare deployment does not remove Google's OAuth test-user restrictions by itself.
5. Test with a disposable Google Sheet and test accounts before using a real business spreadsheet.

## Important application limitations

- Google Sheets and Drive are accessed directly from the browser using each user's Google OAuth token.
- The DayBook password is a client-side workspace lock, not server-side authentication or tenant isolation.
- The application has local-first browser storage and conflict checks, but a Google Sheets snapshot architecture cannot guarantee safe concurrent writes from multiple devices or users.
- Automatic Drive backups are best-effort. Verify that backup copies are actually created and periodically download an independent backup.
- Offline browser storage is device- and browser-specific. It is not a cross-device offline database.

## Build verification status

The production build was **not verified in the packaging environment** because `npm install` timed out while accessing the package registry. Run `npm install` and `npm run build` locally or let the Cloudflare preview build run, and review its build log before promoting the deployment.
