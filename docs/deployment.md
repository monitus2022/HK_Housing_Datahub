# Deployment

Current public deployment:

- **Frontend:** <https://hk-housing.monitus.org>
- **Snapshot host:** <https://hk-housing-datahub.monitus.org>

The frontend is a static Vite build. The snapshot is a separate R2 public host.
The two are connected by the build-time `VITE_DASHBOARD_BASE_URL` value.

> **Current status:** the schema-9 snapshot (`20261202unitref24`) is live and
> backward compatible; it adds `unit_recent` (84,798 flats). `main` is at
> `2565b94`; production serves `assets/index-CcQxnlNW.js` with 9,750 estates, the
> estate directory and Units search, search/filtering, the estate drawer, deep
> links, sale/rent trends, distributions, segments, RVD benchmarks, the map,
> recent transactions, the catalogue, Wikipedia links, and the dark-blue palette.
>
> Verified in the `2565b94` bundle (`assets/index-CcQxnlNW.js`):
>
> - the top-estates chart has the **All / 1st hand / 2nd hand** sale-type
>   selector and defaults to 2nd hand when coverage supports it;
> - the RVD panel plots classes **A–E together** as multiple lines with
>   saleable-area definitions, and the estate drawer shows the matching
>   regional benchmark;
> - the Units view loads `unit_recent`, applies price and net-ft filters to the
>   reference price, shows Similar sales with its basis, keeps the last sale
>   separate, and exposes the formula in keyboard-accessible `?` helpers;
> - the housing mark is used as the favicon, the Apple touch icon, and the
>   header logo.
>
> R2 public read and CORS for `https://hk-housing.monitus.org` are verified, and
> the Pages build includes
> `VITE_DASHBOARD_BASE_URL=https://hk-housing-datahub.monitus.org`.

## Before redeploying

1. **R2 public read** — verified: the manifest and versioned data files are
   publicly readable from `https://hk-housing-datahub.monitus.org`.
2. **R2 CORS** — verified: `https://hk-housing.monitus.org` is allowed for
   `GET`/`HEAD`, with the response headers exposed.
3. **Pages environment variables** — set
   `VITE_DASHBOARD_BASE_URL=https://hk-housing-datahub.monitus.org` for both
   Production and Preview. `VITE_FEATURE_NL_SEARCH=true` is already in
   `frontend/.env.production`; set it to `false` in Pages to disable natural-language
   search without a code change.
4. **Redeploy** — Vite bakes these variables at build time; changing one does not
   update an existing bundle. The Pages production branch is `main`, so merge
   `dev` into `main` (a human action) to publish new frontend changes.

## Cloudflare Pages settings

| Setting | Value |
|---|---|
| Git repository | `monitus2022/HK_Housing_Datahub` |
| Production branch | `main` |
| Framework preset | **React (Vite)** |
| Root directory | `frontend` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| Node version | `22` (`NODE_VERSION=22`) |
| Environment variable | `VITE_DASHBOARD_BASE_URL=https://hk-housing-datahub.monitus.org` |
| Feature flag | `VITE_FEATURE_NL_SEARCH=true` (default in `frontend/.env.production`) |

A trailing slash is tolerated. Set `VITE_DASHBOARD_BASE_URL` for **Production**
and **Preview**; Vite bakes it into the bundle at build time, so changing it
requires a new deployment.

The repo also has `frontend/.env.production` with the public host as a
build-time fallback. A Pages environment variable with the same name overrides
it, so the build still points at the correct snapshot if the dashboard variable
is missed.

The live custom domain is `hk-housing.monitus.org`; add it under Pages →
Custom domains. If the domain is in Cloudflare, the CNAME is created
automatically.

## R2 snapshot host and CORS

The bucket must allow public reads for the snapshot path. A custom domain is
recommended over the rate-limited `r2.dev` URL.

CORS policy example:

```json
[
  {
    "AllowedOrigins": [
      "https://hk-housing.monitus.org"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": [
      "Content-Type",
      "Content-Length",
      "Content-Encoding",
      "Cache-Control",
      "ETag"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

If preview deployments must work, either add every preview origin or use
`"AllowedOrigins": ["*"]`. The snapshot is public data, so a wildcard origin is
acceptable; never put write credentials in the frontend.

The frontend requests:

```text
https://hk-housing-datahub.monitus.org/dashboard/manifest.json
https://hk-housing-datahub.monitus.org/dashboard/{build_id}/{file from manifest.files}
```

`estate_summary` and `district_monthly` load on startup for the Overview.
`transaction_recent` loads when the top-estates panel approaches the viewport,
`estate_monthly` loads when an estate view opens, and `catalog` loads when the
Catalogue tab opens. The map fetches OpenStreetMap tiles from
`tile.openstreetmap.org`. All snapshot files come from
the same R2 host, so the existing CORS rule covers them.

## Verify the snapshot host

```bash
# Public manifest
curl -I https://hk-housing-datahub.monitus.org/dashboard/manifest.json

# CORS for the Pages origin
curl -I -H "Origin: https://hk-housing.monitus.org" \
  https://hk-housing-datahub.monitus.org/dashboard/manifest.json

# Gzip data file (build ID from the current manifest)
curl -I -H "Accept-Encoding: gzip" \
  https://hk-housing-datahub.monitus.org/dashboard/20261202unitref24/unit_recent.json.gz
```

Expected: `200`, `cache-control` matching the snapshot contract,
`access-control-allow-origin: https://hk-housing.monitus.org`, and
`content-encoding: gzip` on the `.json.gz` request.

## Rebuild and release

A merge or push to `main` triggers a new Pages production deployment. You can
also use **Retry deployment** / **Create deployment** in the Pages dashboard.

Important: setting `VITE_DASHBOARD_BASE_URL` after a deployment does not update
the existing bundle. Redeploy after changing it.

## Troubleshooting

| Symptom | Likely cause | Action |
|---|---|---|
| Site loads but shows “Could not load the snapshot” | `VITE_DASHBOARD_BASE_URL` was empty at build time | Confirm it is set for Production and Preview, then redeploy |
| Error card with a JSON parse error / “Unexpected token '<'” | Empty base URL, or a bare host without `https://`; Pages returned `index.html` for the manifest path | Set exactly `https://hk-housing-datahub.monitus.org` and redeploy |
| Network request goes to `https://hk-housing.monitus.org/hk-housing-datahub.monitus.org/...` | Env var is a bare host, so the browser treats it as a relative path | Prefix the value with `https://` and redeploy |
| Only the error card with `Request failed (404)` | Wrong snapshot host or manifest path | Check `https://hk-housing-datahub.monitus.org/dashboard/manifest.json` |
| Browser blocks the request (CORS) | R2 CORS lacks the Pages origin | Add `https://hk-housing.monitus.org` to `AllowedOrigins` |
| Gzip data fails to parse | Snapshot host is not serving `Content-Encoding: gzip` / CORS exposes it incorrectly | Prefer the R2 custom domain; ensure the publisher uploaded the `.json.gz` files |
| New snapshot not visible | Manifest pointer is cached or was not updated | Confirm `dashboard/manifest.json` was uploaded last; wait for the 60s cache |

## Security

- Only public read credentials/URLs belong in the frontend.
- R2 write credentials stay in `.env` and the backend publisher.
- Do not commit `.env`, `node_modules/`, or `dist/`.
