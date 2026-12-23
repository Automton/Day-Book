# DayBook data-safety hotfix

This revision adds two fail-safe checks after a serious synchronization/data-loss report:

1. Before a full snapshot is written to Google Sheets, DayBook checks the existing record IDs in each main data tab. If a tab currently contains records but the local snapshot has zero records for that tab, the write is refused before any values are changed.
2. When pulling from the same previously linked spreadsheet, DayBook refuses to replace a populated local cache with an empty business-data response. It shows a warning and preserves the local cache.

## Important

- This is a protective hotfix, not a complete synchronization redesign. It does not solve all multi-device conflicts or protect against every partial/stale snapshot.
- Do not use it as a substitute for restoring the lost Google Sheets data from version history.
- Recover and verify the spreadsheet first. Make a copy of the recovered version before resuming DayBook.
- Do not press Sync while any safety warning is visible.
- Build/type checks require installing the project's dependencies.
