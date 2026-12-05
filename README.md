# Invisible Support Portal

A static upload portal and personal image host. It runs directly from GitHub Pages with no build step. Supabase provides owner sign-in, private originals, and public direct links for images you choose to publish.

For a complete engineering, maintenance, and troubleshooting reference, see the [Code Manual](docs/CodeMan.md).

## Using the portal

- **Get a direct image link:** Upload a JPEG, PNG, GIF, WebP, or AVIF. Check **Publish direct links** on upload, or select an existing image and click **Publish image**. Click **Copy** and paste the HTTPS URL into a chat, forum, or web page. The URL returns the image itself without a sign-in or expiry token. Whether a service shows an inline preview depends on that service.
- **Keep an image private:** Publishing is off by default. **Unpublish** removes the public copy but keeps the original. Republish to get a new URL. Anyone who already cached or downloaded the image may retain it. Published files include their original embedded metadata.
- **Customize desktop:** Use **Move** to drag any panel, its lower-right grip to resize, or its placement menu to dock left, right, or full width. Movement and resizing snap to the 24 px background grid; displaced panels move down rather than overlap. Keyboard: arrow keys on Move or Resize, Shift for four cells. Layout saves in this browser; **Reset layout** restores the default. Mobile remains stacked.

---

## Architecture

The app is organized by feature rather than by technical layer. Documents, images, audio/video playback, dedicated media uploads, settings, storage UI, and shared services each live in their own modules under `src/`.

```mermaid
graph TD
    Index[index.html] --> Main[src/main.js]
    Main --> Auth[Supabase Auth]
    Main --> Storage[Supabase Storage Service]
    Main --> StorageManager[Storage Manager]
    Main --> Documents[Documents Slice]
    Main --> Images[Images Slice]
    Main --> Audio[Audio Library and Player]
    Main --> Video[Video Library and Player]
    Main --> MediaUpload[Audio and Video Uploads]
    Main --> Settings[Supabase Settings]
    Documents --> Storage
    Images --> Storage
    Audio --> Documents
    Video --> Documents
    MediaUpload --> Documents
    Storage --> Supabase[(Supabase)]
```

### Shared Services

- `src/shared/services/auth-client.js` manages Supabase email magic-link sign-in and session state.
- `src/shared/services/supabase-storage.js` uploads, downloads, lists, and deletes private assets through Supabase.
- `src/shared/services/storage-manager.js` tracks logical asset usage. Supabase plan limits still apply, including the space and bandwidth for public copies.
- `src/shared/config/supabase.js` contains the checked-in Supabase URL, publishable key, bucket names, and table name.

### Feature Slices

- Documents: upload queue, metadata store, library table, and document previewer.
- Images: image validation, upload flow, gallery, zoomable viewer, and metadata display.
- Audio: searchable audio-only library, native streaming player, looping controls, and an optional reorderable queue over document assets.
- Video: searchable video-only library, responsive native player, looping controls, and an optional reorderable queue over document assets.
- Media uploads: dedicated queued Audio Upload and Video Upload panels with type validation, quota checks, progress, and drag-and-drop.
- Settings: Supabase email sign-in, sign-out, storage usage, and connection test.

---

## Supabase Backend

The portal uses:

- Supabase email magic-link authentication.
- A private originals bucket: `invisible-support-assets`.
- A public raster-image bucket: `invisible-support-public-images`. Reads by URL are anonymous; management stays owner-only.
- An RLS-protected metadata table: `public.assets`.

**Existing deployment:** Run [`supabase/migrations/20261205000000_public_images.sql`](supabase/migrations/20261205000000_public_images.sql) in the Supabase SQL editor before deploying this code. It does not publish any existing image. For a fresh backend, run `supabase/schema.sql` first. See [Setup](Setup.md) for the live checks.

Only the Supabase publishable key belongs in browser code. Never commit a service role key.

---

## First Run

1. Create or open your Supabase project.
2. For a fresh project, run `supabase/schema.sql`, then apply the public images migration linked above.
3. In Supabase Auth settings, set the site URL to:
   `https://invisibleacropolis-ops.github.io/InvisibleSupport/`
4. Add redirect URLs for:
   `https://invisibleacropolis-ops.github.io/InvisibleSupport/`
   and `http://localhost:8080/**`.
5. Edit `src/shared/config/supabase.js` with your project URL and publishable key.
6. Create or invite the owner account in Supabase Auth. Disable public sign-ups for a personal host.
7. Open the portal, enter that email in **Supabase storage**, and click **Send magic link**.
8. After signing in, click **Test connection** and follow the public-link check in [Setup](Setup.md).

---

## Migration

Existing repo-backed assets can be migrated into Supabase with:

```powershell
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
$env:SUPABASE_MIGRATION_USER_ID = "<auth-user-uuid>"

npm run supabase:migrate -- -DryRun
npm run supabase:migrate
```

The migration script reads `storage/documents.json`, `storage/images.json`, and the matching files under `uploads/`, then uploads them into the private Supabase bucket and inserts metadata rows.

---

## Development

Use Node.js 22 or later. Serve locally with:

```sh
npm ci
npm run serve
```

Open `http://localhost:8080/`.

Run browser tests with:

```sh
npx playwright install chromium
npm test
```

To use a system Chromium on Termux, set `PLAYWRIGHT_BROWSERS_PATH=0` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path. `tests/sql/public-images.sql` validates grants, migration idempotency, and RLS in an empty disposable PostgreSQL cluster; it must not be run on the live project.

Run the real private-storage Supabase smoke test with a signed-in user access token:

```powershell
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_ANON_KEY = "<publishable-key>"
$env:SUPABASE_ACCESS_TOKEN = "<signed-in-user-access-token>"
$env:SUPABASE_TEST_USER_ID = "<auth-user-uuid>"

npm run supabase:smoke
```

The smoke script uploads a real temporary file, inserts metadata, reads it back, downloads the object, and deletes both row and object.

Run `npm run health:check` for a **read-only production smoke test** of the database and anonymous image delivery. See [Production health](docs/PRODUCTION_HEALTH.md) for scheduling, alerting, and fixture setup.
