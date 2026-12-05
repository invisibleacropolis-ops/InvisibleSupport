# Supabase Setup

Use this checklist to connect Invisible Support Portal to Supabase durable storage.

## 1. Create Supabase Resources

1. Open your Supabase project.
2. Go to **SQL Editor**.
3. On a fresh project, run `supabase/schema.sql`. On an existing Invisible Support project, leave the private bucket and data in place.
4. Run [`supabase/migrations/20261205000000_public_images.sql`](supabase/migrations/20261205000000_public_images.sql) before deploying the updated site. This is safe to re-run and does not publish existing images.
5. Confirm that:
   - `invisible-support-assets` exists and is **private**
   - `invisible-support-public-images` exists and is **public**, with the raster MIME allowlist from the migration
   - `public.assets.public_path` exists and RLS remains enabled on `public.assets` and `storage.objects`
6. In **Authentication → Users**, create or invite the owner if needed. Disable public sign-ups for a personal host; the portal only sends magic links to existing accounts.

## 2. Configure Auth URLs

In **Authentication → URL Configuration**:

- Site URL: `https://invisibleacropolis-ops.github.io/InvisibleSupport/`
- Redirect URLs:
  - `https://invisibleacropolis-ops.github.io/InvisibleSupport/`
  - `http://localhost:8080/**`

## 3. Configure the Static Site

Edit `src/shared/config/supabase.js`:

```js
export const SUPABASE_CONFIG = {
    projectUrl: 'https://<project-ref>.supabase.co',
    publishableKey: '<publishable-key>',
    bucket: 'invisible-support-assets',
    publicImagesBucket: 'invisible-support-public-images',
    assetsTable: 'assets',
    signedUrlExpiresInSeconds: 60 * 60,
};
```

Use the project URL and publishable key from **Project Settings → API**.

Do not put the service role key in this file.

## 4. Sign In and Test

1. Open the portal.
2. In **Supabase storage**, enter your email and click **Send magic link**.
3. Open the email link.
4. Click **Test connection**.
5. Upload a disposable PNG. With publishing unchecked, confirm there is no public URL.
6. Select the PNG, click **Publish image**, and copy the direct link. In an incognito window, load that URL without signing in. It should show the image, not the portal. `curl -fsS -D - -o /dev/null 'PASTE_DIRECT_URL'` should report HTTP 200 and `Content-Type: image/png` with no API key or bearer token.
7. Paste the same URL in your target chat. If the chat suppresses previews, confirm the raw link still opens in the browser.
8. Click **Unpublish** and confirm the private image still opens in the portal. Cached copies can outlive removal. Republish if needed; the new link should differ. Delete the test asset when done.

Publication uses a second Storage object. The portal meter counts each logical asset once; check Supabase for actual usage. If a publish fails during a network interruption, reload and check the viewer before retrying; the owner can inspect the public bucket in the Dashboard for an unreferenced copy under that asset’s folder.

## 5. Migrate Existing Repo Assets

Run a dry run first:

```powershell
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
$env:SUPABASE_MIGRATION_USER_ID = "<auth-user-uuid>"

npm run supabase:migrate -- -DryRun
```

Then run the real migration:

```powershell
npm run supabase:migrate
```

The service role key is used only by the local migration script. Never commit it.

## 6. Production Health Check

See [Production health](docs/PRODUCTION_HEALTH.md) for the optional read-only health migration, public PNG fixture, and scheduled smoke test. The monitor uses only the browser publishable key and never accesses private assets.
