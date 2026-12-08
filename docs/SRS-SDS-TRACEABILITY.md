# SIM SRS/SDS Traceability Status — BLOCKED

**Candidate:** `integration/hardening` (KantinFlow SIM; React/Vite + Express + MongoDB)
**Check date:** 2026-12-09 WITA
**Status:** **BLOCKED — no SIM-specific SRS/SDS was located.**

## Evidence

- Searched `D:\GitHub\04-Academic` for `.docx` files. The available KantinFlow documentation files (`KantinFlow-Documentation\Laporan-KantinFlow-UAS*.docx`, including `final\Laporan-KantinFlow-UAS-Final.docx` and `work\KF-DOC-003\...`) are **PBO desktop/Java** documents, not SIM SRS/SDS.
- A read-only text probe of the final DOCX found `Java=28`, `SQLite=20`, `PDFBox=7`, `PBKDF2=3`, and **zero** hits for `React`, `MongoDB`, `JWT`, `SRS`, `SDS`, or `FR-001`. It cannot be used as SIM requirement evidence or as a source for SIM screenshots/test counts.
- No file named `KantinFlow SRS SDS.docx` or an explicitly identified SIM revision was found in the workspace.
- No DOCX was edited. No requirement identity, FR/NFR, screenshot, or test count was fabricated.

## Required evidence checklist for academic reconciliation

1. Authoritative SIM SRS/SDS revision (file name, revision ID, date, author/owner).
2. Requirement list (FR/NFR identifiers and definitions) that matches the SIM web app, not the Java PBO app.
3. Proposed Bab 3.4 prototype screenshots from the actual candidate: login, dashboard, items/batches, receipt preview, FEFO usage, disposal, transactions, admin report, and role-restriction/403 states — dated and tied to the candidate SHA.
4. Bab 4 verified test evidence: backend **54/54**, frontend **24/24**, build **PASS**, manual browser probes, and explicit gaps (no automated Playwright/E2E, no axe/Lighthouse, export absent).
5. Bab 5 access instructions: local prerequisites, replica-set requirement, environment variable names (no values), demo setup warning, and no claim of online/production readiness.
6. Mapping table from each SIM FR/NFR to implementation file/route/test; unresolved requirements must remain marked BLOCKED or NOT VERIFIED rather than inferred.

## Boundary

The absence of the SIM SRS/SDS is an academic documentation blocker, not a reason to alter application behavior. The original DOCX and unrelated PBO materials were not modified.
