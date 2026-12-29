# Cloudflare Workers release checks

SEZA's production Worker is `pos-sezapos`. The dashboard manages the existing custom domains, encrypted secrets, runtime variables, GitHub production branch (`main`) and rollback history.

The committed Wrangler file and pinned Cloudflare Vite v1 adapter replace the ephemeral framework auto-configuration that ran during an earlier production deployment. Workers Builds can now use its existing build and deploy commands for both production and branch versions.

- `npm ci` installs pinned dependencies. `npm run build` creates client assets, the Worker server bundle and generated Wrangler configuration.
- `npm run verify:worker` compiles the version upload in dry-run mode; it never publishes a version. GitHub quality CI runs this before Android checks.
- `src/server.ts` is the custom entrypoint, retaining host routing, CORS, noindex and private page security headers. The standalone Android Vite configuration is separate.
- Keep credentials in Cloudflare runtime settings. Do not add secrets or dashboard domain routes to generated build files. `keep_vars` retains existing dashboard variables.
- Check the Cloudflare branch upload and GitHub quality check before approving production merge. Production is automatically deployed by Cloudflare when main changes. Verify all existing hosts, health endpoint, secure Admin login, branding, and support before using live mutations. Roll back to the previously active Worker version if checks fail.
