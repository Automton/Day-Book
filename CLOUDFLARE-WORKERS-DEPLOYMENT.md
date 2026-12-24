# DayBook — Cloudflare Workers deployment

This project is a Vite application. A production Worker must serve the compiled `dist/` directory, not the source `index.html` or `/src/main.tsx` entry point.

## Worker configuration

The root `wrangler.jsonc` configures static assets from `./dist` and enables SPA fallback for client-side routes.

In Cloudflare Workers Builds (GitHub-connected Worker), configure:

- Root directory: `/` (repository root, where `package.json` and `wrangler.jsonc` are located)
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Build output directory: not used by the Workers deploy command; Wrangler reads `assets.directory` from `wrangler.jsonc`

Make sure the production branch is the branch containing this `wrangler.jsonc` file. Do not set the Worker to upload the repository root as static assets.

## Verify after deployment

1. Open the Worker URL and refresh.
2. In Chrome DevTools → Network, filter by `JS`.
3. The main module should load from a generated path under `/assets/` with a JavaScript MIME type, not from `/src/main.tsx`.
4. If an asset still returns HTML, inspect the failed request URL and check that the deployed build includes that exact file under `dist/`.

Do not delete previous working deployments until the new Worker has been tested.
