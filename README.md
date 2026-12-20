# KantinFlow SIM

**Canteen inventory and expiry management system** — a full-stack web app for batch-level stock, atomic FEFO allocation, H-3 expiry alerts, and waste-cost reporting.

[![Live application](https://img.shields.io/badge/Live_app-Vercel-000000?style=flat-square&logo=vercel&logoColor=white)](https://kantinflow-sim.vercel.app/)
[![Release 757ae6a](https://img.shields.io/badge/Release-757ae6a-004635?style=flat-square)](https://github.com/Skiidig/kantinflow-sim/commit/757ae6a)
[![Regression tests](https://img.shields.io/badge/Tests-49_FE_pass_%2F_52_BE_pass-004635?style=flat-square)](#testing-and-verification)

**Live application:** [https://kantinflow-sim.vercel.app/](https://kantinflow-sim.vercel.app/) — sign-in required; no public production credentials are distributed in this repository. See [Local development](#local-development) for an isolated demo with synthetic data.

> **Scope:** KantinFlow **SIM** is this React/Vite + Express + MongoDB web application. It is separate from **KantinFlow PBO**, a Java desktop implementation with its own codebase, architecture, and API. The active SIM SRS/SDS is `KantinFlow SRS SDS.docx` at the repository root (status IDENTIFIED; see [`docs/SRS-SDS-TRACEABILITY.md`](docs/SRS-SDS-TRACEABILITY.md)). The document is kept untracked in git and is not modified by release commits; a separate KantinFlow PBO (Java desktop) project has its own codebase and documents.

---

## Screenshots

Captured from a local instance using synthetic demo data and the final KantinFlow identity (Pandan green, Instrument Sans, Space Mono, light and dark themes).

**Light dashboard** — active items, low stock, H-3 expiry batches, and expired stock awaiting disposal.

![KantinFlow SIM light dashboard with stock KPIs, expiry warnings, and expired batches](docs/media/dashboard-light.jpg)

**Dark dashboard** — the same operational view in the neutral-charcoal dark theme.

![KantinFlow SIM dark dashboard with stock KPIs and expiry warnings](docs/media/dashboard-dark.jpg)

**Inventory and batch management** — FEFO-ordered batch details with usable/physical stock, unit cost, and expiry status.

![KantinFlow SIM batch detail modal showing FEFO order and expiry status](docs/media/inventory-batches.jpg)

**Transaction history** — chronological receipts, FEFO usages, and disposals with admin-only cost visibility.

![KantinFlow SIM transaction history with receipts, usages, disposals, and costs](docs/media/transaction-history.jpg)

---

## Overview

KantinFlow SIM was built for a canteen course project in the Information Systems Study Program at Primakara University and engineered as a production-style application. Instead of tracking only aggregate quantities, it stores every receipt as a batch with unit cost, receipt date, and expiry date. Stock deductions consume the earliest-expiring usable batches first, expired stock is excluded from normal use and flagged for disposal, and administrators receive exact waste-cost summaries.

The application runs as a Vite SPA and a stateless Express REST API backed by a MongoDB replica set. Operational dates are evaluated in `Asia/Makassar` (WITA, UTC+08:00) independently of the host timezone.

---

## Key features

- **Authentication and role-based access.** `bcryptjs` password hashing (10 rounds), HS256 bearer JWTs, uniform `401 INVALID_CREDENTIALS` responses, per-account/IP login throttling with `429 Retry-After`, and logout revocation by `jti`. Admins manage catalog, staff accounts, costs, and reports; *Petugas* perform daily stock operations and see cost-redacted history. Deactivated users cannot reuse existing tokens.
- **Batch-level inventory.** Search, status/low-stock filters, sorting, and pagination over the item catalog. Quantities use MongoDB `Decimal128` with configurable `quantityScale` (0–4) and exact `BigInt` decimal arithmetic. Items with history and zero physical stock are archived; items with stock are protected from deletion.
- **Atomic FEFO allocation.** Usages select only batches with remaining stock that have been received and are not expired, ordered by expiry, receipt date, and `_id`. The WITA server date is authoritative. Multi-document transactions and `stockRevision` locking prevent partial deductions and lost updates; insufficient usable stock returns `409 INSUFFICIENT_USABLE_STOCK`.
- **Expiry and low-stock monitoring.** The dashboard summarizes active items, low-stock items, near-expiry batches (H-3 by default; H-7/H-14 selectable), and expired batches awaiting disposal.
- **Idempotent writes and audit trail.** Receipts, usages, and disposals require an `Idempotency-Key` hashed with a canonical SHA-256 payload; retries replay the original response and conflicting payloads return `409`. Batch codes are generated server-side in WITA. A chronological ledger records every movement, with cost fields omitted for *Petugas*.
- **Disposal and waste-cost reporting.** Per-batch disposal prioritizes expired stock, requires a reason, and blocks archived items. Admin-only reports aggregate waste quantity and IDR cost by item, reason, and event.
- **CSV/PDF export.** Transaction history and the disposal report can be exported from the UI following the active filters (UTF-8 CSV with spreadsheet formula guard; PDF via jsPDF, loaded lazily on demand). Transaction export fetches all filtered pages up to 50,000 rows, and exported costs follow the same server-side role redaction as the screens.
- **Accessible responsive UI.** One stylesheet, no CSS framework runtime. Desktop sidebar, mobile drawer and bottom navigation, keyboard focus handling, and a persisted light/dark theme using the final KantinFlow brand.

---

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19.3.1, Vite 8.3.8, CSS Custom Properties, custom History API router |
| Backend | Node.js 22.12+, Express 5.3.0, modular `/api/v1` services/routes/middleware |
| Database | MongoDB 7 replica set (`rs0`) or Atlas; `Decimal128`, multi-document transactions, unique/composite/TTL indexes |
| Security | `jsonwebtoken` 9.0.3 (HS256), `bcryptjs` 3.0.3, server-side RBAC and cost-field redaction |
| Testing | Node Test Runner (`node:test`), Supertest 7.3.2 |
| Deployment | Vercel SPA + Serverless API (`backend/api/index.mjs`) or Node.js server (`backend/server.mjs`), MongoDB Atlas |

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>desktop / mobile"]
    SPA["React 19 + Vite 8 SPA<br/>History router · API client · WITA formatter"]
    API["Express 5 REST API /api/v1<br/>CORS · JWT · RBAC"]
    Services["Domain services<br/>items · dashboard · FEFO usage<br/>receipts · disposal · reports"]
    DB[("MongoDB 7 replica set<br/>users · items · batches · stockTransactions")]

    Browser --> SPA
    SPA -- "HTTPS / JSON + Bearer JWT<br/>+ Idempotency-Key" --> API
    API --> Services
    Services -- "ACID multi-document transactions<br/>Decimal128 · stockRevision lock" --> DB
```

**Engineering decisions:** exact decimal math instead of floating point; idempotency replay protection keyed to actor and payload fingerprint; `stockRevision` serialization of concurrent item writes; fail-closed replica-set and index preflights; one stateless Express app factory for both Vercel and long-running Node hosting.

### API surface (`/api/v1`)

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /health` | Public | Liveness probe (`{"status":"ok"}`) |
| `POST /auth/login` | Public | Throttled login and HS256 token issuance |
| `POST /auth/logout` | Bearer | Idempotent revocation by `jti` |
| `GET /users`, `POST /users`, `PATCH /users/:id` | `admin` | Staff account listing, creation, activation toggle |
| `GET /items`, `/items/:id`, `/items/:id/batches` | `admin`, `petugas` | Paginated catalog and FEFO-sorted batches |
| `POST /items`, `PATCH /items/:id`, `DELETE /items/:id` | `admin` | Item CRUD and safe delete/archive lifecycle |
| `POST /stock/receipts` | `admin`, `petugas` | Idempotent atomic stock-in with server batch code |
| `POST /stock/usages` | `admin`, `petugas` | Atomic cross-batch FEFO consumption |
| `POST /stock/disposals` | `admin`, `petugas` | Atomic per-batch disposal with required reason |
| `GET /dashboard` | `admin`, `petugas` | KPIs, low stock, near-expiry and expired batches |
| `GET /transactions` | `admin`, `petugas` | Paginated audit trail; costs admin-only |
| `GET /reports/disposals` | `admin` | Waste quantity and cost aggregation |

Full contracts are in [`backend/README.md`](backend/README.md) and the 21-request [Postman collection](docs/kantinflow.postman_collection.json).

---

## Local development

Use an isolated development database and synthetic data only. Never point `npm run seed` at shared or production data.

### Prerequisites

- Node.js **22.12+** (native `--env-file-if-exists`, `node:test`; verified on v26.13.1).
- MongoDB **7+ replica set**. The Windows helper downloads a portable MongoDB 7.0.14 single-node `rs0` into git-ignored `backend/.tools/` and `backend/.data/` (~1–2 GB). On macOS/Linux, provide your own replica-set URI.
- PowerShell users may need `npm.cmd` instead of `npm` if `npm.ps1` is blocked by execution policy.

### Setup

```powershell
git clone https://github.com/Skiidig/kantinflow-sim.git
cd kantinflow-sim

Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Set a random `JWT_SECRET` (at least 32 bytes) and local demo passwords in `backend/.env`. Leave `VITE_API_BASE_URL` empty in `frontend/.env` so Vite proxies `/api` to `http://127.0.0.1:3000`.

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
npm.cmd run db:start
npm.cmd run seed
npm.cmd start
```

`npm.cmd start` launches MongoDB, the backend at `http://127.0.0.1:3000/api/v1`, and the frontend at `http://localhost:5173`; press `Ctrl+C` to stop all three. Run `npm.cmd run db:stop` if you started MongoDB manually.

Local demo accounts in `kantinflow_dev`:

- **Admin:** `admin@kantinflow.local`
- **Petugas:** `petugas@kantinflow.local`

Passwords come from `DEMO_ADMIN_PASSWORD` and `DEMO_PETUGAS_PASSWORD` in the local `backend/.env`. `npm.cmd run seed` refreshes these accounts and the sample item; `--reset` also clears that item's batches and ledger history.

### Configuration highlights

`.env` files are ignored by Git. Use placeholders when sharing examples.

| Variable | Notes |
| --- | --- |
| `MONGODB_URI`, `MONGODB_DB` | Replica-set URI and database name; standalone MongoDB fails closed |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | HS256 secret (32+ bytes) and token lifetime (default `8h`) |
| `CORS_ORIGIN` | Exact comma-separated frontend origin allowlist |
| `TRUST_PROXY` | Numeric hop count or `loopback`; blanket `true` is rejected to prevent IP spoofing |
| `TEST_MONGODB_URI` | Replica-set URI for tests that create ephemeral databases |
| `VITE_API_BASE_URL` | Empty for the local Vite proxy; deployed backend origin without trailing slash otherwise |

See [`docs/DEMO_GUIDE.md`](docs/DEMO_GUIDE.md) for a step-by-step walkthrough.

---

## Testing and verification

```powershell
npm.cmd run db:start
npm.cmd run test:backend
npm.cmd run benchmark      # optional historical benchmark
npm.cmd run db:stop

npm.cmd run test:frontend
npm.cmd run build:frontend
```

**Verified on 2026-12-20 for commit `d01c6db` plus the scoped local hardening fixes in the same change set (pending push):**

- **Frontend:** 49/49 tests pass (formatting, WITA dates, idempotency, logout classification, rate-limit parsing, stock indicators, filter state, disposal error targeting, theme persistence, and CSV/PDF export builders).
- **Backend:** 52 pass + 2 skipped of 54 tests (the two standalone-MongoDB fixture checks are skipped in this environment). Coverage includes authentication/throttling, revocation, user management, item lifecycle, FEFO ordering and server-date authority, receipts, idempotency replay and rollback, batch-code guards, usages, disposals, waste reports, CORS/health, timezone consistency, and the RBAC matrix.
- **Production build:** pass — 243 modules transformed; HTML 1.70 kB (0.78 kB gzip), CSS 63.42 kB (11.57 kB gzip), main JS 356.86 kB (100.39 kB gzip) with the jsPDF/export chunks lazy-loaded separately on export.
- **Manual browser probes** covered login, focus handling, modals, responsive layouts, cost redaction, and logout. There is **no automated Playwright/E2E suite, axe scan, or Lighthouse certification**; these were manual checks, not WCAG certification.

Historical local benchmark figures are not reproduced here. The benchmark was not re-run for this final release, and results vary by hardware and network.

---

## Deployment and production status

Frontend and backend are separate origins. Configure `VITE_API_BASE_URL` to the deployed backend origin; an empty value only works with the local Vite proxy. The backend requires a writable MongoDB replica-set primary and fails closed on standalone MongoDB. Startup verifies required unique/TTL indexes; the deployment user needs `createIndex` and `listIndexes`. Legacy duplicate batch codes still fail closed with `503 BATCH_CODE_DUPLICATES`; remediation requires owner approval and no automatic rename or merge is performed. See [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md).

As of **2026-12-09**, release `962e5aa` was pushed, the documented duplicate batch-code remediation was applied, and both Vercel aliases were promoted to that commit. Earlier checks observed the SPA returning HTML and the separate backend `/api/v1/health` returning `{"status":"ok"}`; these are liveness checks only. Commit `d01c6db` (CSV/PDF export) and the subsequent scoped local fixes had not been promoted to the production aliases as of 2026-12-20; the verdict below is unchanged.

**Last recorded production verdict:** `PRODUCTION_ACTIVATION_STAGED — PROTECTED UI VERIFICATION BLOCKED`.

Remaining verification limits:

- Vercel Authentication on both projects redirects cross-origin API preflight requests to SSO, so a fresh protected login-to-dashboard session could not be completed during verification.
- Admin boundaries were verified in an earlier session; production **Petugas** boundaries remain **unverified**. Local demo credentials were rejected by production login with `401 INVALID_CREDENTIALS` and were not retried.
- No production account is published here. Do not interpret the live URL as a production-readiness certification or as verified end-to-end behavior.

---

## Known limitations

- The portable MongoDB helper is Windows/PowerShell specific; other platforms need their own replica-set URI.
- Session tokens live in `sessionStorage` for 8 hours by default. Legacy tokens without `jti` and local-only logout when the auth store is unreachable may remain valid until natural expiry.
- Self-service password reset, UI password updates, and scheduled notifications are not implemented. Item pickers load the first 100 active items by name; larger catalogs still need server-side search in those pickers.
- No automated E2E, axe, or Lighthouse suite exists; browser verification was manual.
- The interface and validation messages are in Indonesian to match the canteen operating context.
- SIM-specific SRS/SDS traceability is **blocked**; the available DOCX files describe the separate PBO project.

---

## Documentation

- [Backend technical reference](backend/README.md)
- [Frontend technical reference](frontend/README.md)
- [Demo walkthrough](docs/DEMO_GUIDE.md)
- [Deployment preflight and rollback runbook](docs/DEPLOYMENT_RUNBOOK.md)
- [SRS/SDS traceability status](docs/SRS-SDS-TRACEABILITY.md)
- [Postman collection v2.1 (21 requests)](docs/kantinflow.postman_collection.json)

Older engineering reports describe earlier release candidates; the figures above reflect commit `d01c6db` plus the scoped local fixes described above.

---

## Credits

Core libraries: [React](https://react.dev/) and [Vite](https://vite.dev/) (MIT), [Express](https://expressjs.com/) (MIT), [MongoDB Node.js driver](https://www.mongodb.com/docs/drivers/node/current/) (Apache-2.0), [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken) (MIT), [bcryptjs](https://github.com/dcodeIO/bcrypt.js) (BSD-3-Clause), and [Supertest](https://github.com/ladjs/supertest) (MIT).

Typography: Instrument Sans and Space Mono from [Google Fonts](https://fonts.google.com/) (SIL Open Font License 1.1). Icons are custom inline SVGs; the KantinFlow mark is defined in [`frontend/src/components/Brand.jsx`](frontend/src/components/Brand.jsx) and [`frontend/public/kantinflow-mark.svg`](frontend/public/kantinflow-mark.svg).

---

## License

This repository is publicly visible for educational and portfolio review. **No open-source license file is included**; all rights remain reserved by the repository author unless a license is explicitly added.
