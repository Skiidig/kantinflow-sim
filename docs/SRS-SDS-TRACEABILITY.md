# SIM SRS/SDS Traceability — KantinFlow SRS SDS.docx

**Candidate:** `main` @ `d01c6db` (CSV/PDF export) plus scoped local hardening/docs fixes (pending push)
**Check date:** 2026-12-20 WITA
**Status:** **IDENTIFIED — authentic SIM SRS/SDS located; content mapping pass pending.**

## Evidence

- The SIM SRS/SDS is **`KantinFlow SRS SDS.docx`** at the repository root. The owner confirmed on 2026-12-20 that this file is the genuine KantinFlow SIM SRS/SDS document. This supersedes the earlier BLOCKED conclusion, which incorrectly treated the root DOCX as one of the separate PBO desktop/Java documents found elsewhere under `D:\GitHub\04-Academic` (those PBO materials exist separately and must not be confused with the SIM document).
- This change set does **not** edit or commit `KantinFlow SRS SDS.docx` (it remains untracked in git), and no requirement identifier is quoted here until a content-extraction pass over the document is completed.
- No FR/NFR mapping, screenshot claim, or test count is inferred from the PBO documents.

## Required evidence checklist for academic reconciliation

1. Extract the requirement list (FR/NFR identifiers and definitions) from `KantinFlow SRS SDS.docx` and record the document revision/date/owner as printed in the file.
2. Build the mapping table from each SIM FR/NFR to implementation file/route/test in the current candidate; unresolved requirements stay marked NOT VERIFIED rather than inferred.
3. Proposed Bab 3.4 prototype screenshots from the actual candidate: login, dashboard, items/batches, receipt preview, FEFO usage, disposal, transactions (incl. CSV/PDF export), admin report, and role-restriction/403 states — dated and tied to the candidate SHA.
4. Bab 4 verified test evidence from the 2026-12-20 run: backend **52 pass + 2 skipped of 54**, frontend **49/49**, production build **PASS** (243 modules transformed; jsPDF export chunks lazy-loaded), manual browser probes, and explicit gaps (no automated Playwright/E2E, no axe/Lighthouse certification; item pickers load the first 100 active items by name).
5. Bab 5 access instructions: local prerequisites, replica-set requirement, environment variable names (no values), demo setup warning, and no claim of online/production readiness beyond the recorded staging status in `README.md`.
6. Postman evidence: `docs/kantinflow.postman_collection.json` (21 requests, including manual logout + revoked-token 401 scenarios in the Auth folder — run those last).

## Boundary

The identification above resolves the earlier evidence blocker; it is not by itself a completed FR-by-FR traceability matrix. The DOCX file was not modified by this change set, and unrelated PBO materials were not used as SIM requirement evidence.
