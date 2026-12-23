# Release status

This archive contains the DayBook Vite/React project source and is configured for Cloudflare Pages static hosting. Google Sheets remains the cloud data store; IndexedDB and localStorage provide local-first saving and recovery.

**Not certified for production use.** A complete production build was not run in the packaging environment because dependency installation timed out. All 19 existing ledger/domain tests passed, and all TypeScript/TSX files passed syntax transpilation. The following should be treated as a staging release until verified:

- `npm install`
- `npm run lint`
- `npm test` (ledger tests passed in this environment; rerun after installing dependencies)
- `npm run build`
- Google OAuth on the Pages hostname
- Disposable-sheet workflow tests (create, pull, save, cancel transaction, opening customer debt, backup, offline/reconnect)

Do not point it at the only copy of a live business spreadsheet until the staging tests and independent backup check pass.
