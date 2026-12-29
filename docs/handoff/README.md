# Intersect engineering handoff

This is the starting point for an agent taking over Intersect. It includes the later conversation and report-correction changes in the working tree. Read the [knowledge graph](KNOWLEDGE_GRAPH.md) for ownership, dependencies and source files, then the [delivery plan](PLAN.md) for verification history, release blockers and acceptance checks.

## Start here

1. Work from the repository root (`d:\intersect`). Run `git status --short --branch` and inspect both `d:\intersect` (source of truth, currently at `dc1c93b` with uncommitted working-tree changes) and `d:\intersect\manager\.staging\manager-5mjt39k8` (the existing standalone Manager Git checkout for Vercel). The handoff folder is ignored by Git, so include it explicitly when sharing the workspace.
2. Preserve existing edits and `.git` inside `manager/.staging/manager-5mjt39k8`. Keep both `bdm/` and `manager/` folders together for local development.
3. Use [the root README](../../README.md), [BDM guide](../../bdm/README.md) and [Manager guide](../../manager/README.md) for baseline operations. Earlier plans in [docs/README.md](../README.md) and [vercel readme](../../vercel%20readme/docs/README.md) mention Django/PostGIS; the built apps use **FastAPI + SQLAlchemy** with Python spatial checks and **React/Vite** frontends.
4. Keep actual `.env` files, credentials, database URIs, browser data and real retail exports private. Note that `.env.example` files were removed in `dc1c93b`; `scripts/intersect_local.py` no longer requires them when `.env` exists (and includes built-in fallback templates).

---

## BDM and Manager conversations

**Survey permissions and duplicates.** Follow-up lists group by the outlet record, with territory and individual conversations inside each group. From their own visit history or outlet report, a BDM can choose **Request survey edit** and explain the change. The manager can grant or decline it under **Open work**. A grant opens the prefilled survey once. The manager can also use **Survey review and permissions** on any valid submitted survey to request a revision, including after approval. Survey approval runs separately from GPS evidence review and commercial decisions.

**Needs action → Survey duplicates** compares live surveys for the same outlet in the current India calendar month. Matching answers on the same day are highlighted, while distinct visits remain visible for comparison. **Remove from reports** archives the selected survey with a reason, and the archive offers **Restore to reports**. Archived surveys leave active survey counts and BDM outlet reports. The visit receipt, coverage, order, collection and action history are retained. This uses the existing office action history table. Existing saved standalone visit notes remain readable, and new edits require permission.

**Usability pass.** BDM My beat shows synced assignments and local pending follow-ups together, and opens the linked conversation. Outlet actions sit above longer histories, visit history is searchable, and check-in labels distinguish captured location from a pending reading. Manager drawers provide shortcuts to reports, conversations and response forms. Monthly reports and beat revisions use labeled rows on phones and retain the table layout at larger widths. The apps keep their existing navigation, colors and API contracts.

The BDM opens **Activity → Follow-ups → Manager inbox**. The manager starts from **Needs action → Open work**, **Waiting on BDM**, **BDM responses** or **Closed**. Each action has its own conversation tied to the outlet and, for visit-based work, to the exact visit and the BDM who submitted it. The BDM can add context to a pending promise, order, collection or flagged visit before a manager writes a decision. A temporary-cover visitor can respond to a decision about their own report after the cover date. Dated cover requests and transfers still use their existing cover screens.

| Manager action or source | BDM response | What happens next |
| --- | --- | --- |
| Send a message or acknowledge | Optional message | The conversation updates and the current owner and due date stay in place. A BDM message is visible under **BDM responses**. |
| Return a survey for revision | Prefilled comparison dates, purchase review, blocker and survey answers, plus a message explaining the revision | The same visit report shows the amended survey and returns to the manager for a decision. The original submission, GPS, card and visitor attribution remain in the audit record. A legacy **Return for clarification** on a conversation also offers **Revise survey as well**. |
| Ask for clarification or a pin correction | A written answer with supporting details, such as an address or landmark | **Send requested response** hands it back to the manager. The recorded outlet pin and the original visit evidence stay intact. |
| Request order correction | Corrected model or order details, quantity and an explanation | The order goes back to the manager for **Accept order** or further review. |
| Request collection correction | Corrected amount, reference or payment details, and an explanation | The collection goes back for review. A promised payment remains a promise. |
| Assign an outlet task, master-data task, or BDM-owned promise | Open the outlet where available, acknowledge, start, or complete with the outcome | Completion can be confirmed by the other party. The BDM can initiate work on their own promise without waiting for a manager message. |
| Accept, resolve, dispute, cancel or reopen | Confirm, explain a disagreement, ask to reopen, or send a message as the current state allows | A confirmation stays optional. A dispute or reopen routes the action to the role responsible for the next decision. |

Both visible, online apps check the authenticated `/api/conversation-version` every four seconds and refresh when the revision count changes. Focus and reconnection also refresh. An open conversation updates without closing the drawer. If someone is composing when the thread changes, they keep their draft and review the latest update before sending. The offline BDM outbox keeps the complete response and structured fields. A stale or invalid response is held in its own conversation for **Edit saved response**, so other queued work can continue.

Amendments are stored in new revisions of the existing `action_history.command` JSON. No database migration or realtime service is needed. Refresh flags and public reports use the original evidence and the latest permitted content revision. The source for the next release is this workspace. Regenerate the Manager package from [prepare_vercel.py](../../manager/prepare_vercel.py) and release both apps together so their message schemas agree.

Implementation and tests: [shared conversation state](../../bdm/backend/src/modules/coordination/store.py), [BDM inbox](../../bdm/frontend/src/modules/coordination/ManagerInbox.tsx), [Manager drawer](../../manager/frontend/src/modules/Details.tsx), [API regression](../../manager/backend/tests/test_conversations.py), [browser regression](../../manager/backend/tests/browser.cjs).

---

## Added after the previous handoff (`9f609c9`)

Everything below was implemented and verified after the initial `9f609c9` handoff. Items marked **[Uncommitted]** are present in the working tree on top of `dc1c93b` (and synced to `manager/.staging/manager-5mjt39k8` where applicable).

### 1. Rebrand, Launcher Resilience & Vercel Auth
- **Complete UI rebrand (`beatline` → `Intersect`):** Updated BDM [SignIn.tsx](../../bdm/frontend/src/modules/auth/SignIn.tsx), loading card ([main.tsx](../../bdm/frontend/src/main.tsx)), and CSS `.brand` typography while preserving internal compatibility identifiers (`X-Beatline`, `beatline-postgres`, session cookies, `BEATLINE_OFFICE`). *(Committed in `54f35e5`.)*
- **Resilient Windows launcher:** Updated [start_intersect.cmd](../../start_intersect.cmd) and [scripts/intersect_local.py](../../scripts/intersect_local.py) to auto-complete missing setup steps (venv, deps, frontend builds, DB seed if empty) whether `initial_intersect.cmd` ran or not. *(Committed in `54f35e5`.)*
- **No `.env.example` dependency [Uncommitted]:** Updated `configure_files()` in [scripts/intersect_local.py](../../scripts/intersect_local.py) to skip `.env.example` whenever `.env` already exists and fall back to built-in `DEFAULT_ENV_TEMPLATES` if missing. Also added `ALLOW_DROPDOWN_LOGIN` and `ALLOW_PASSWORDLESS_LOGIN` to `LOCAL_KEYS`.
- **Hosted passwordless BDM dropdown:** Added `allow_dropdown_login: bool = False` in [config.py](../../bdm/backend/src/shared/config.py), separated `app.state.dropdown_login` from loopback `app.state.local_accounts` in [application.py](../../bdm/backend/src/application.py), and updated [auth/routes.py](../../bdm/backend/src/modules/auth/routes.py). Setting `ALLOW_DROPDOWN_LOGIN=1` on Vercel shows the BDM account dropdown without requiring `PASSWORD_HASHES` (keeping loopback checks disabled). *(Committed in `dc1c93b`.)*
- **Hosted passwordless Manager login [Uncommitted]:** Added `PASSWORDLESS` flag in [manager/backend/office/config.py](../../manager/backend/office/config.py) (reads `ALLOW_PASSWORDLESS_LOGIN=1` or `ALLOW_DROPDOWN_LOGIN=1`) and updated [manager/backend/office/application.py](../../manager/backend/office/application.py) so `GET /api/account` hides the password field and `POST /api/login` succeeds without `MANAGER_PASSWORD_HASH`.

### 2. Mobile Responsiveness & Manager/BDM Navigation UX
- **BDM & Manager responsive CSS:** Verified across `320px`, `390px`, and `1360px` — fixed `ManagerInbox` mobile card wrapping (`.directory .call:not(:has(.tile))`), stacked `.split` rows at `<= 420px`, safe-area padding, and `.map-pack-head .badge` wrapping. *(Committed in `54f35e5`.)*
- **Manager logo-click sidebar & mobile top-nav removal:** Clicking the Intersect logo opens a slide-out `<dialog className="nav-drawer">` sidebar with sections and account sign-out. On `<= 850px`, the horizontal `<nav>` bar is hidden (desktop keeps it), with a compact single-line `320px` header. *(Committed in `54f35e5`.)*
- **Manager `#work .chips` horizontal scroll controls:** Added `.chips-bar` with explicit `ChevronLeft` / `ChevronRight` scroll buttons for mobile usability. *(Committed in `54f35e5`.)*
- **Fixed light `Navigate` button on BDM hero card [Uncommitted]:** Scoped `.hero .row button:not(.button)` and styled `.hero .button` with crisp white text, `1px solid #ffffff8c` border, and `#ffffff22` fill in [bdm/frontend/src/style.css](../../bdm/frontend/src/style.css).
- **Merged `Follow-ups` + `Activity` into one `Activity` tab [Uncommitted]:** Reduced BDM navigation from 5 tabs to **4 tabs** (`My beat`, `Outlets`, `Activity`, `Cover`) in [bdm/frontend/src/main.tsx](../../bdm/frontend/src/main.tsx). Inside `Activity`, toggle pills switch between **Follow-ups** (live `followCount` badge; renders untouched `<ManagerInbox />` and **Outlet follow-ups**) and **Visit history** (live `records.length` badge; renders all receipts, `EditReview`, and auto-cancelled badges). Updated all `Cover` tab references from index `4` → `3`.

### 3. Full-Month Calendar & Monthly Temporary-Cover Exclusion
- **Full-month BDM calendar picker [Uncommitted]:** Replaced the 7-day strip on **My beat** with [MonthCalendar.tsx](../../bdm/frontend/src/modules/planning/MonthCalendar.tsx) — Month & Year dropdowns (`todayYear - 3` to `todayYear + 3`), `<` / `>` month buttons, Monday–Sunday grid, loaded-week tint, stop dots, and visible mobile `Today / Back to today` link. Clicking dates inside the loaded week works offline; other weeks load via `f.sync(mondayOf(iso))` online. Verified with zero overflow at `320px`, `390px`, and `1360px`.
- **Approved temporary cover removes outlets from requester's beats for that entire month [Uncommitted]:**
  - Added shared `covered_month_codes(threads, owner)` helper in [cover.py](../../bdm/backend/src/modules/coordination/cover.py) matching `category == "Cover"`, `owner == owner`, `state != "Cancelled"`, keyed by `due[:7]`.
  - Updated `propose()` in [planning/service.py](../../bdm/backend/src/modules/planning/service.py), `pack()` and `validate_plan()` (returns `409` if re-added in same month) in [planning/routes.py](../../bdm/backend/src/modules/planning/routes.py), `delegated` in [bdm/frontend/src/main.tsx](../../bdm/frontend/src/main.tsx), `Planner.tsx` suggestions/dropdown, and [manager/backend/office/overview/service.py](../../manager/backend/office/overview/service.py).
  - Covering BDM's visit *authority* remains strictly scoped to the assigned date; the shop returns to the requester's beats in the next calendar month (or immediately if cancelled).
  - Synced all 4 updated backend files into `manager/.staging/manager-5mjt39k8`.

### 4. Card/Shop Code Mismatch Auto-Cancel Middleware
- Added [bdm/backend/src/modules/visits/middleware.py](../../bdm/backend/src/modules/visits/middleware.py) (`check_card_mismatch`, `auto_cancel_result`, `register_shop_code_middleware`), wired into BDM `application.py`, `visits/service.py`, `visits/routes.py`, `coordination/cover.py`, Manager `overview/service.py`, and BDM frontend `models.ts`, `main.tsx`, and `VisitForm.tsx`.
- Returns `200 OK` with `status: "Auto-cancelled"`, `cancelled: true`, `card: "Mismatch"`, and header `X-Visit-Auto-Cancelled: 1`. Auto-cancelled visits do not earn visit/cover credit or create open BDM follow-ups. *(Committed in `54f35e5`.)*

### 5. Offline PWA (Phase 0), Offline Maps & All 12 Territories (Phase 1) + Realtime Pass 1
- **Phase 0 offline PWA hardening:** Added PNG icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`), Workbox `autoUpdate` + `skipWaiting` + `clientsClaim` + `mjs` precaching (`3 MB` file cap), `Cache-Control: no-cache` on `/sw.js`, `/index.html`, `/`, header `Offline · N` indicator, >12 h offline continuation without lockout, and storage readout in Sync status. *(Committed in `54f35e5`.)*
- **Phase 1 offline maps & storage management:**
  - Installed `maplibre-gl` and `pmtiles` in `bdm/frontend`; lazy-loaded [OfflineMapView.tsx](../../bdm/frontend/src/modules/maps/OfflineMapView.tsx) with explicit Vite MapLibre v6 worker URL (`maplibre-gl-worker.mjs?url`).
  - Added backend [maps/routes.py](../../bdm/backend/src/modules/maps/routes.py) (`/api/offline-maps/catalog`, `/route`, `/beat-bundle`, `/{pack_id}/tiles.pmtiles`, `/{pack_id}/graph.json`) and [scripts/build_offline_maps.py](../../scripts/build_offline_maps.py).
  - Downloaded **all 12 real OSM territory road graphs** in [bdm/backend/maps_data/](../../bdm/backend/maps_data/catalog.json) (`Chennai`, `Coimbatore`, `Dindigul`, `Erode`, `Karur`, `Madurai`, `Salem`, `Thanjavur`, `Tirunelveli`, `Tirupur`, `Trichy`, `Vellore` — **810,245 nodes, 1,730,033 edges, 170,257 roads; 89.9 MB raw / 19.9 MB gzipped**). No `pmtiles` CLI is installed locally, so `.graph.json` handles both road rendering and offline A* routing.
  - Added isolated `intersect-maps-meta` IndexedDB (+ OPFS) storage via [store.ts](../../bdm/frontend/src/modules/maps/store.ts), **Offline maps** ([OfflineMapsPanel.tsx](../../bdm/frontend/src/modules/maps/OfflineMapsPanel.tsx)) and **Storage management** ([StoragePanel.tsx](../../bdm/frontend/src/modules/maps/StoragePanel.tsx)) inside **Profile** above **Sign out**.
  - Added smart **morning beat download prompt**, **mid-day new-stop update prompt**, automatic next-day `cleanupExpiredBeatPacks(today)`, and offline **Navigate** interception modal.
- **Pass 1 realtime navigation & no-GPS upgrades:**
  - Added **`GZipMiddleware(minimum_size=1024)`** in [bdm/backend/src/application.py](../../bdm/backend/src/application.py) (shrinks downloads ~4.5×; largest pack Chennai is **3.2 MB gzipped**, fitting under Vercel's 4.5 MB serverless response limit).
  - Added **GPS accuracy filter** (`<= 45 m`; weak GPS shows amber dot & pauses auto-reroute), **2-fix off-route confirmation (`> 65 m`) + 8 s cooldown**, **auto-advancing turn steps** with current-step highlighting, **behind-you route trimming** (`passedRouteLine` muted dashed grey trail), **Layer 1 smart no-GPS anchors** (**Last visit**, **Last GPS** with age, **Prev stop**, plus map crosshair), dynamic `ResizeObserver` clearance for map buttons, and removed the `isStyleLoaded()` gate on GeoJSON `setData`. *(Committed in `54f35e5`.)*

---

## Current Verification & Known Open Items

### Verified
- **Backend tests:** `bdm/backend` `pytest -q` → **6 passed**; `manager/backend` `pytest -q` → **17 passed** with survey lifecycle coverage. Both frontend builds passed.
- **Conversation browser test:** Verified grouped conversations, survey edit approval and resubmission, duplicate comparison, archive and restore. The same run covered live replies, offline revision recovery, GPS comparison, temporary cover and 320 px layouts.
- **Monthly cover removal:** Verified end-to-end against `BDM002`/`BDM003` (`OA0242` removed from December 2026 beats and Manager overview, `409` on manual re-add in `2026-12`, `200` allowed on `2027-01-01`).
- **Frontend build:** `npm --prefix bdm\frontend run build` (`tsc --noEmit && vite build`) passes cleanly (`20 precache entries`).
- **Offline maps catalog & gzip:** All 12 `.graph.json` packs return HTTP `200` with `Content-Encoding: gzip` and valid JSON.
- **Headless Chrome E2E:** Verified Phase 0 offline PWA, Phase 1 real Karur offline route, Pass 1 weak-GPS guard / 2-fix reroute / manual anchor / control clearance (`11px`), full-month calendar (`320px`/`390px`/`1360px`), fixed `Navigate` button contrast, and merged 4-tab `Activity` view (`320px`/`390px`/`1360px`) with zero console/JS errors.
- **404 evidence check:** `GET /api/visits/BDM002/e0af7ee0-b4f4-43ad-aa06-e6529f33d2e2/evidence` exists in Neon and returns HTTP `200` on current code (the earlier 404 came from a stale running Manager uvicorn process predating `evidence.py`).

### Open / Pending
1. **Push pending commits & set Vercel env vars:**
   - Commit/push uncommitted edits in `d:\intersect` (BDM) and `d:\intersect\manager\.staging\manager-5mjt39k8` (Manager).
   - `https://intersect-bdm.vercel.app/api/accounts` currently returns `{"accounts":null}` — set **`ALLOW_DROPDOWN_LOGIN=1`** in Vercel BDM Environment Variables and **Redeploy**.
   - On Vercel Manager project, set **`ALLOW_PASSWORDLESS_LOGIN=1`** (or `ALLOW_DROPDOWN_LOGIN=1`) and **Redeploy**.
2. **Conversation verification on hosted previews:** Repeat the [local browser regression](../../manager/backend/tests/browser.cjs) after publishing both apps. Verify refresh cadence and conflicts with the hosted PostgreSQL connections.
3. **Offline Navigation Pass 2 & Pass 3 (planned, not built):** Offline street/junction search using `.graph.json`, manual turn checklist with "Re-anchor here", local road-name labels, quick `sms:`, rotating heading arrow, Web Worker A* with higher cap for dense metros (Chennai `118k` / Coimbatore `106k` currently cap at `40,000` node expansions), and optional compass overlay.
4. **Vercel hardening notes:** Consider moving `bdm/backend/maps_data/` (89.9 MB raw) to Vercel Blob/R2 if bundle upload or cold start grows heavy, and watch `GET /api/offline-maps/beat-bundle` sequential OSRM timeouts (`3.5 s` each) under Vercel Hobby's 10 s function limit.

---

## Business & Product Snapshot

The supplied synthetic snapshot has **820 outlet rows, 12 BDMs, 2,142 outlet-month billing rows and 5,904 historical visit rows**. In July 2026, **1,957 historical logs touched 737 outlet codes**, while **31 of 279 positive billers had no July log** (**6 of 30 in Karur**, **2 of 20 in Madurai**). **108 outlets lack a pin** and **40 codes share pins in 20 pairs**. Billing measures purchases from the distributor; historical reach measures log presence; live coverage measures supported or manager-accepted conversations.

### Shop Classification Logic (Quick Reference)
1. **`type`** — directly from `outlets.csv` (`General Trade`, `Mobile Specialist`, `Premium Reseller`, `Multi-Yard`).
2. **`eligible`** — `status` not in `("hold", "inactive")`, not `shared` (duplicate exact pin), `name != code`, and `onboarded <= today`.
3. **`reason`** (strict priority order) — `Review account` → `Restart billing` (`gap > 0` & `current == 0`) → `Below avg. value` (`gap > 0`) → `Replenishment` (`current > 0`) → `Check demand` (complete, zero) / `New account` (incomplete, zero).
4. **`score`** — `45 * current_rank + 40 * gap_rank + 15 * min(1, age / 30)` within each territory; `propose()` reserves ~20% (`recovery_share`) for recovery stops and skips monthly covered-away outlets.

---

## Run Locally & Environment Variables

- **Local Windows run:** Double-click [start_intersect.cmd](../../start_intersect.cmd) (starts BDM on [port 8078](http://127.0.0.1:8078) and Manager on [port 8079](http://127.0.0.1:8079); completes missing setup automatically, requires `.env` only — not `.env.example`).
- **Required hosted env vars (defaults handle `SHOP_CARDS={}`, `CLOSED_MONTH=""`, `STOPS_PER_DAY=6`, `RECOVERY_SHARE=0.2`, `MANAGER_NAME="Regional Manager"`):**

| Service | Required env vars | Optional / demo flags |
| --- | --- | --- |
| **BDM** (Vercel root: `bdm`) | `DATABASE_URL`, `MANAGER_DATABASE_URL`, `SESSION_SECRET` (≥ 32 chars) | `ALLOW_DROPDOWN_LOGIN=1` *(or `PASSWORD_HASHES` for password auth)*, `SHOP_CARDS`, `CLOSED_MONTH`, `STOPS_PER_DAY`, `RECOVERY_SHARE` |
| **Manager** (deploy from `manager/.staging/manager-5mjt39k8`) | `DATABASE_URL`, `BDM_DATABASE_URL`, `MANAGER_SESSION_SECRET` (≥ 32 chars) | `ALLOW_PASSWORDLESS_LOGIN=1` *(or `MANAGER_PASSWORD_HASH` for password auth)*, `MANAGER_NAME`, `STOPS_PER_DAY` |

## Prompt to start the next agent

> You are taking over Intersect, a React/Vite and FastAPI field-sales app for one regional manager and 12 BDMs. Read `docs/handoff/README.md`, `docs/handoff/KNOWLEDGE_GRAPH.md` and `docs/handoff/PLAN.md`. HEAD is `dc1c93b` with uncommitted working-tree changes (and synced backend updates inside `manager/.staging/manager-5mjt39k8`, which has its own `.git` repo). Preserve all edits, `.git` folders, and compatibility identifiers (`X-Beatline`, `beatline-postgres`, cookies, `BEATLINE_OFFICE`). Keep `intersect-maps-meta` isolated from `beatline-postgres`. Keep credentials private. Continue with my next requested task and verify it with the relevant tests and builds.
