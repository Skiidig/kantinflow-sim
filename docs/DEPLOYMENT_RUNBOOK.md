# KantinFlow SIM — Release Preflight & Rollback Runbook

**Scope:** `integration/hardening` release candidate for KantinFlow SIM (React/Vite + Express + MongoDB). This runbook is a gate checklist, not an authorization to deploy. Do not run any step against production data without the owner's explicit approval.

**Candidate:** `integration/hardening`, checkpoint `2723c3d` plus the scoped verification documentation/test changes in this run. Verify the exact final SHA with `git rev-parse HEAD` before release.

**Production status:** NOT VERIFIED. The 2026-12-08 audit observed historical online endpoints, but this run did not deploy, log in to an online environment, inspect production data, or provision production indexes.

---

## 1. Release preflight (read-only)

1. Confirm the candidate SHA, branch, clean status, and that `main` and `origin/main` are unchanged unless the owner explicitly approved movement.
2. Confirm local full suites and build on the exact candidate:
   ```powershell
   npm.cmd --prefix backend test
   npm.cmd --prefix frontend test
   npm.cmd --prefix frontend run build -- --outDir <external-temp-dir> --emptyOutDir
   ```
   Current verified result (2026-12-20, commit `d01c6db` plus scoped local fixes, pending push): backend **52 pass + 2 skipped** of 54, frontend **49/49**, production build **PASS** (243 modules transformed; jsPDF export chunks lazy-loaded). Manual browser probes are not a substitute for an automated E2E suite.
3. Confirm MongoDB target with a **read-only** `hello` command: `setName` is present and `isWritablePrimary` is true. Standalone MongoDB must fail closed (`503 TRANSACTIONS_UNAVAILABLE`), not return a false-green health response.
4. Confirm the deployment database user can `createIndex` and `listIndexes` on `batches` and the auth collections, and that the TTL monitor is enabled. Do not use a production URI from a local `.env`.
5. Back up `batches`, `items`, and `stockTransactions` using the owner's approved backup procedure. Record backup identifier and operator.

## 2. Read-only batch-code duplicate audit

Run this only against a target the owner explicitly authorized. It is **read-only** and must not be run against live production by this agent:

```js
db.batches.aggregate([
  { $match: { batchCode: { $type: 'string' } } },
  { $group: { _id: '$batchCode', count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } },
  { $sort: { _id: 1 } },
])
```

Expected clean result: no rows. If rows exist, **STOP**. Do not rename, merge, delete, or bulk-migrate automatically. The owner/operator must identify the authoritative batch, assess affected reports/ledger references, record approval, and remediate deliberately with a separate reviewed procedure. Startup will fail closed with `503 BATCH_CODE_DUPLICATES` until the data is corrected.

Also inspect the actual index specification (read-only):

```js
db.batches.getIndexes().filter((index) => index.name === 'batchCode_1')
```

Required: one index named `batchCode_1`, key `{ batchCode: 1 }`, `unique: true`, and partial filter `{ batchCode: { $type: 'string' } }`. A non-unique, wrong-key, or differently filtered same-name index is a deployment blocker (`503 BATCH_CODE_INDEX_INVALID`). Do not assume that a same-named index is safe; exact-spec verification is implemented and tested.

## 3. Environment and deployment order

- Frontend and backend are **separate origins**. Set `VITE_API_BASE_URL` to the backend origin (no trailing slash) and set backend `CORS_ORIGIN` to the exact frontend origin(s).
- Set `JWT_SECRET` to a fresh random value of at least 32 bytes. Do not reuse the example placeholder.
- Set `TRUST_PROXY` to a numeric hop count or `loopback`, not `true`. With no trusted proxy, rate limiting intentionally uses the account bucket only.
- Require a writable replica-set primary for both the long-running server and serverless entrypoint.
- Deploy backend and frontend as a coordinated release. The newer backend ignores legacy client `batchCode` input and returns the authoritative server-generated code; the newer frontend expects the logout endpoint and rate-limit UI.
- Do **not** roll back the backend alone to `37aebe7` while keeping the newer frontend: the older backend requires client-supplied batch codes and lacks the reviewed logout/idempotency contracts. A backend-only rollback to `da3d231` is receipt-contract-compatible but removes logout, revocation, throttling, FEFO-date, scale, and readiness protections; not recommended.
- The unique batch-code and auth indexes are additive. A rollback does not modify existing batch or ledger data; an index created by the candidate may remain and must be dropped only by an explicit owner decision.

## 4. Post-deploy smoke test (local/staging only)

1. `GET /api/v1/health` returns `200 {"status":"ok"}`; confirm the database readiness command independently.
2. Admin and Petugas login; Petugas cannot read `/users` or `/reports/disposals`; cost fields are absent for Petugas.
3. Receipt creates a server-generated `data.batchCode`; the batch list and ledger reconcile; replay with the same `Idempotency-Key` returns `200` without a second deduction; conflicting payload returns `409`.
4. Usage uses FEFO and the server WITA date; disposal reduces only the selected batch and report loss reconciles.
5. `POST /auth/logout` returns `204`; replaying the revoked token returns `401`; an unrelated session remains valid.
6. Repeated failed logins return `429 RATE_LIMITED` with `Retry-After` exposed to the allowed frontend origin.

## 5. Rollback

- Local Git rollback: revert or reset only the `integration/hardening` branch to the owner-approved checkpoint; never rewrite `main`, tags, or remote refs.
- Application rollback: revert backend and frontend together. Preserve data and indexes; do not bulk-delete auth counters or revocation records without an explicit retention decision.
- Emergency rollback does not make the candidate production-ready; record the rollback reason and re-run the release gate before another attempt.

## 6. Known residual limitations

- Batch-code duplicate cleanup is manual and owner-approved; real production duplicate status is **NOT VERIFIED**.
- Local-only logout on `401`/`404`/`503`/timeout/network can leave the token valid until natural expiry; the UI discloses this.
- Legacy no-`jti` tokens cannot be per-session revoked.
- No automated E2E, axe, or Lighthouse suite; browser checks are manual probes.
- CSV/PDF export is included (commit `d01c6db`, lazy-loaded chunks; transaction export capped at 50,000 rows per run). Expanded cost reporting beyond the disposal report is not implemented. Item pickers load the first 100 active items by name (larger catalogs need server-side search in those pickers).
