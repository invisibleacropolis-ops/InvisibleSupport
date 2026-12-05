# Invisible Support production health

The smoke test exercises the two Supabase paths a visitor depends on. It uses no secret, session, database password, or AI agent, and it does not create uploads or modify data when it runs.

| Probe | Expected response | Credentials |
| --- | --- | --- |
| `/rest/v1/invisible_support_health?select=status,schema_version&status=eq.ok&limit=1` | HTTP 200 and one `{ "status": "ok", "schema_version": 1 }` row | `apikey` header: browser **publishable** key from `src/shared/config/supabase.js` |
| `/storage/v1/object/public/invisible-support-public-images/_health/invisible-support-v1.png` | HTTP 200, `Content-Type: image/png`, and the bytes in `tests/fixtures/production-health.png` | None |

Both paths are relative to the Supabase project URL, **not** the GitHub Pages URL. The health table contains only a synthetic row and grants anonymous `SELECT` under RLS; it does not grant any access to `public.assets`. The PNG is an operator-owned test fixture in the same public bucket used for shared links. It is not in the owner's gallery and does not use the owner's files. The image probe verifies the serving path, not upload or publish authorization.

## Run it

```sh
npm run test:health    # Local tests; no network access
npm run health:check   # Live read-only checks; exit code 1 if either fails
```

The live script needs only Node.js 22+ and the repo files; no `npm install` required. Both checks run even if one fails. Network failures, HTTP 429, and 5xx responses get one retry; validation failures and other 4xx responses do not.

## Turn on scheduling and alerts

- **GitHub Actions:** Once `.github/workflows/production-health.yml` is on this repository's default branch, use **Actions → Production health → Run workflow** to verify it. It runs at 02:23, 10:23, and 18:23 UTC, and on relevant pushes to `main`. Enable failed-workflow notifications in your GitHub settings. GitHub can disable scheduled runs after 60 days of public-repo inactivity even if those runs were passing.
- **External monitoring:** For a repo that sits idle, schedule `node /path/to/InvisibleSupport/scripts/check-production.mjs` on an always-on host or a hosted scripted monitor, notify on nonzero exit, and alert if no run is received in 24 hours. Three runs per day are enough for monitoring. If you only have HTTP checks, configure two GET monitors from the table above: require the health row in the database response and `200` for the image (and `image/png` if supported). Do not give the monitor a service-role key. Use one primary schedule rather than running duplicate jobs just for traffic.

A successful probe shows the endpoints worked at the time of the check. It does not guarantee that a Free plan project won't pause. See [Supabase's pausing policy](https://supabase.com/docs/guides/platform/free-project-pausing) and [GitHub's scheduling policy](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows).

## Provision or restore the fixture

Only an operator needs Supabase CLI access for this one-time step; the monitor itself never uses the CLI. This example uses CLI 3.5 from the repo root. Confirm the target and pending migrations at the dry-run step, then review the push prompt:

```sh
supabase db push --remote=<project-ref> --dry-run --skip-vault
supabase db push --remote=<project-ref> --skip-vault
supabase storage cp --experimental --remote=<project-ref> --content-type image/png --cache-control 'max-age=60' tests/fixtures/production-health.png ss:///invisible-support-public-images/_health/invisible-support-v1.png
npm run health:check
```

For a fresh backend, apply `supabase/schema.sql` first as described in [Setup](../Setup.md). For an already provisioned project, the health migration is `supabase/migrations/20261205010000_production_health.sql`. Restore the exact checked-in PNG if it goes missing; use a new versioned object key and update the check if the fixture bytes ever change.
