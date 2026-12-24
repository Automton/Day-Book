# DayBook — Cloudflare Workers deployment

This is a Vite + React single-page application. Cloudflare Workers must publish the generated `dist/` folder, not the repository source files.

## Workers Builds settings

Use these settings for the GitHub-connected Worker:

- Production branch: `main`
- Root directory: `/` (the folder containing this `package.json` and `wrangler.jsonc`)
- Build command: leave blank
- Deploy command: `npm run deploy`

The `deploy` script deliberately runs the Vite production build, checks that every local JavaScript/CSS/image reference in `dist/index.html` exists in `dist/`, and only then runs Wrangler. This prevents a deployment from silently publishing an incomplete output folder.

If your Workers Builds interface requires a Build command, set it to `npm run build`; keep the Deploy command as `npm run deploy`. The build will run twice, but the second run is safe and the verification still happens immediately before deployment.

Do not set the static assets directory to the repository root. `wrangler.jsonc` points Wrangler to `./dist` and enables SPA fallback for application routes. Cloudflare's static-assets routing serves matching generated assets directly; SPA fallback is for paths that do not match an asset. See the [Cloudflare Static Assets documentation](https://developers.cloudflare.com/workers/static-assets/).

## Verify after deployment

1. Open the Worker URL in a private/incognito window or hard-refresh it.
2. Open Chrome DevTools → Network and reload.
3. The main JavaScript request should be under `/assets/` and have a JavaScript content type.
4. If it still receives HTML, check the failed request's exact URL and the latest Workers Build log. A missing file in `dist/` is now caught before Wrangler deploys.

Keep the previous working deployment available until the new one has been tested.
