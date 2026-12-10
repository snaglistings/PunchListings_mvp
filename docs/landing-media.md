# Landing Page Media Manager

Open **Admin Dashboard → Landing Media** with an administrator or sub-administrator account.
The existing CMS, marketplace sections, search controls, and authentication remain in place.

## Controls

- Upload up to eight JPG/JPEG, PNG, WEBP, MP4, or WEBM files together, with upload progress.
- Images are limited to 15 MB each, videos to 50 MB each, and batches to 120 MB.
- Preview, rename, replace, enable/disable, or permanently delete an item after confirmation.
- Drag cards to reorder, or use the earlier/later arrows on touch devices and keyboards.
- Configure individual duration, transition, focal position, and video start/end/playback mode.
- Blank duration/transition values inherit the global settings. A custom value overrides them.
- Configure slideshow enable/pause, default durations, fade/crossfade, zoom, overlay,
  muted autoplay, looping, hidden-tab pause, mobile image-only mode, and still/reduced-motion fallbacks.
- Save item settings separately from the global slideshow settings. The live preview uses current drafts.
- Saved changes appear on the next public page load without a code deployment.

The existing hero image remains the fallback when no active media is available. For fastest
loading, upload compressed landscape WEBP photos and short, web-optimized video clips.
Mobile visitors use images only by default. Videos are muted, inline, and paused outside
the hero or while the tab is hidden; reduced-motion visitors receive a still image.

## Storage and database

Binaries are saved in the project's private Replit App Storage bucket under `landing-page/`.
No production media is stored on the app filesystem or inside MongoDB.
The SDK uses `LANDING_MEDIA_BUCKET_ID` when supplied, otherwise its default-bucket discovery.
The selected bucket is also recorded in the project's `.replit` configuration.
Keep the same bucket accessible to the published application.

MongoDB collections:

- `landing_page_media`: file metadata, ordering, active status, playback configuration.
  Indexes: unique `id`; compound `isActive` / `displayOrder`.
- `landing_page_media_settings`: one `id: "global"` configuration, with a unique `id` index.

These collections are created on first use. No existing collections are reset or reseeded.

## API endpoints

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/landing-media` | Active media and safe public settings |
| GET | `/api/landing-media/assets/[id]` | Active files; inactive previews require an admin session |
| GET | `/api/admin/landing-media` | Admin/sub-admin |
| POST | `/api/admin/landing-media/upload` | Admin/sub-admin, multipart `files` |
| PATCH / DELETE | `/api/admin/landing-media/[id]` | Admin/sub-admin |
| POST | `/api/admin/landing-media/[id]/replace` | Admin/sub-admin, multipart `file` |
| POST | `/api/admin/landing-media/reorder` | Admin/sub-admin, complete ordered `ids` array |
| PUT | `/api/admin/landing-media/settings` | Admin/sub-admin |

Uploads validate extension, MIME type, size, and file signature on the server.
Public responses omit storage keys and administrative metadata. The asset proxy supports
HTTP byte ranges for video seeking without making the storage bucket public.

## Implementation files

- `frontend/components/CinematicMediaBackground.js`: reusable slideshow and public data loader.
- `frontend/components/admin-dashboard/LandingMediaTab.js`: media library and settings UI.
- `frontend/lib/landing-media-shared.js`: defaults, validation, safe projections.
- `frontend/lib/landing-media-storage.js`: App Storage adapter.
- `frontend/lib/landing-media-range.js`: byte-range parsing and streaming.
- API route files under `frontend/app/api/{admin/landing-media,landing-media}/`.
- Integration points: existing `frontend/app/page.js` and admin dashboard tabs.
- Shared button variants and theme token corrections: `frontend/components/ui/button.jsx`
  and `frontend/app/globals.css`.

Light-mode primary/accent foregrounds now use contrasting text; green primary and
destructive backgrounds were adjusted slightly for readable text. Shared outline and
ghost buttons use explicit foreground colors, and primary hover states keep their contrast.

## Verification commands

```sh
node --experimental-default-type=module --test frontend/tests/landing-media.test.mjs
cd frontend && node tests/landing-media.integration.mjs
cd frontend && NODE_ENV=production npm run build
```

The landing-media acceptance check uses isolated local storage and a disposable local
database. It creates temporary role accounts and tiny media fixtures, and removes its
own test data while restoring settings and existing media order. Do not run it against
production.

An additional real Object Storage check is opt-in and must use a dedicated
non-production bucket. Set `CONFIRM_OBJECT_STORAGE_QUALIFICATION=true` and
`OBJECT_STORAGE_TEST_BUCKET_ID` in the development environment, then run:

```sh
cd frontend
APP_ENV=development \
CONFIRM_OBJECT_STORAGE_QUALIFICATION=true \
OBJECT_STORAGE_TEST_BUCKET_ID=your-dedicated-non-production-bucket \
node tests/landing-media.object-storage.integration.mjs
```

It refuses production mode and a bucket matching either configured app or production
media bucket. It tests the real storage adapter, the public asset response and byte
ranges, replacement cleanup, and deletion. A `finally` block removes both possible
fixture objects and confirms they are absent. It does not use production media or
database records.

`frontend/tests/landing-media.browser.mjs` exercises the signed-in manager, upload/edit
persistence, search, signed-in AI, video playback/pause, reduced motion, mobile, and dark mode.
It uses the root-level Playwright development dependency and detects the workspace's Chromium;
set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` for another browser installation. Generated fixtures/screenshots are
excluded from Git and deployment in `generated-artifacts/`.

The acceptance checks also exposed an unavailable Groq model in the existing AI endpoint.
The provider and response contract are unchanged; the route now uses an available Groq
model and allows a non-secret `GROQ_CLASSIFICATION_MODEL` override.
