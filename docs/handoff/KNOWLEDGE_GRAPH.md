# Intersect knowledge graph

[Start here](README.md) · [Delivery plan](PLAN.md)

The diagrams map runtime relationships. The tables give the same relationships in searchable text and point to their implementation.

Updated **28 December 2026** (head `dc1c93b` + uncommitted working-tree changes documented in [Start here](README.md#added-after-the-previous-handoff-9f609c9)).

## Runtime and data ownership

```mermaid
flowchart LR
    CSV["Four source CSVs"] -->|snapshot import| I["Field importer"]
    I -->|upsert master, billing and legacy logs| FD[("bdm PostgreSQL")]
    OSM["Overpass OSM API"] -->|build_offline_maps.py| MG["12 territory .graph.json + catalog.json"]
    B["BDM PWA (SW + offline)"] <-->|draft, pack and queue| L[("IndexedDB: beatline-postgres")]
    B <-->|packs, graphs, routes and prefs| LM[("IndexedDB: intersect-maps-meta + OPFS")]
    B <-->|same-origin API (gzip JSON)| F["BDM FastAPI"]
    F -->|serve catalog, graphs, OSRM proxy| MG
    F <-->|assigned shops, plans and events| FD
    F <-->|requests, replies, pulse and optional location| OD[("manager PostgreSQL")]
    M["Manager web app"] <-->|same-origin overview and decisions| O["Manager FastAPI"]
    O -->|read field data through shared models| FD
    O <-->|decisions, cover and coverage cohorts| OD
```

| Entity | Owns or relates to | Storage or reference |
| --- | --- | --- |
| **Rep** | One primary territory per imported BDM. Owns multiple permanent outlets. Can also be the actual visitor or a temporary assignee. | `bdm.reps`. `rep.code` is an internal key. Use name and territory in UI. |
| **Outlet** | One permanent owner. Holds the outlet type, status, contacts, normalized coordinates, monthly billing and legacy visit history. | `bdm.outlets`, with source data in `Outlet.data`. Importer joins billing and legacy logs by outlet code. |
| **Plan** | One BDM plus week (Monday, India time). Maps dates to ordered primary outlet codes and includes a revision. Excludes approved (non-cancelled) covered-away outlets for that entire calendar month (`due[:7]`). | `bdm.plans`. `beat` events hold edits, hours, appointments and the baseline when available. Cover is overlaid by date for the assignee and excluded by month for the requester. |
| **Field event** | One stable operation ID per actor. A visit belongs to an actual BDM and outlet and can reference a cover request. A physical visit stores the location fix and the pin and rules used at first assessment. Shop/card mismatch produces an auto-cancelled visit (`status: "Auto-cancelled"`, `cancelled: true`). Notes and local resolutions are additional events. | `bdm.events`. Read the visit with subsequent note edits. Keep originals and accepted receipts intact. |
| **Action thread** | Optional source visit, outlet, subject, permanent owner and current responsible rep. Each decision, reply or structured amendment appends a revision. | `manager.action_history`. Unique operation ID and unique `(thread, revision)`. Pending work can be projected from field events before a thread is materialized. |
| **Cover request and slots** | A request groups one requester, date, reason and many outlets. It can result in one dated slot per outlet, each with a different assignee. Assignee visit authority is strictly date-scoped; requester beat exclusion is month-scoped (`YYYY-MM`). | `manager.cover_requests` plus `Cover` entries in `action_history`. Slot identity is outlet plus India-local date. Revision history supports transfers and as-of-capture authorization. |
| **Cover location** | At most one latest opt-in approximate location per rep. Used only to inform manager cover choices. | `manager.cover_locations`. Stores rounded coordinates, timestamp and accuracy. The candidate view uses fixes up to 24 hours old. |
| **Field pulse and cohort** | A pulse says when a BDM last requested a field pack. A cohort freezes eligible outlet codes for a coverage day. | `manager.field_refresh` and `manager.coverage_cohorts`. They answer separate questions. |
| **Local field state** | Downloaded pack, edits, unsent operations and recovery state on that browser and origin. Survives >12 h offline without lockout; sync requires fresh sign-in once online. | IndexedDB store family `beatline-postgres`. Workbox caches the app shell (`mjs`, `js`, `css`, `html`, `svg`, `png`, `woff2`, max 3 MB per entry) and excludes `/api/`. |
| **Local offline maps** | Strictly isolated from `beatline-postgres`. Deleting maps or auto-clearing expired beat packs never touches drafts or pending visits. | IndexedDB `intersect-maps-meta` (`packs`, `graphs`, `routes`, `prefs` including `lastGoodGpsFix`, `dismissedBeatDay`, `dismissedStopSig`) + OPFS `intersect-offline-maps/` (for optional `.pmtiles` tiles). |
| **Territory road graphs** | Real OpenStreetMap road networks for all 12 Tamil Nadu territories (`810,245` nodes, `1,730,033` edges, `170,257` roads; `89.9 MB` raw / `19.9 MB` gzipped). | `bdm/backend/maps_data/{slug}.graph.json` + `catalog.json`. Served gzipped via `GZipMiddleware(minimum_size=1024)`. |

| Source | Join or use |
| --- | --- |
| `bdms.csv` | Unique BDM code and territory. Each territory has one primary BDM in the importer. |
| `outlets.csv` | Outlet code identifies the account. Town and configured aliases map it to a BDM territory. Source fields provide type, status, onboarding, contacts and coordinates. |
| `billing-monthly.csv` | One row per outlet code and month. Units and value feed the six-month billing table and priority score. A missing outlet row in a confirmed closed period contributes zero to ranking, while the report can show the absence. |
| `visit-log.csv` | Historical logs by visit ID and outlet code. Used for reported reach and as a ranking fallback. Post-import verified field work is recorded as new events. |
| Overpass API | Populates `bdm/backend/maps_data/*.graph.json` via [scripts/build_offline_maps.py](../../scripts/build_offline_maps.py) (no runtime external dependency for offline rendering or A* routing). |

The manual import replaces the source snapshot fields in one transaction, withdraws assignments for records omitted from a new complete master and keeps the existing field events and plans. Invalid references and duplicates can block an import. Keep the prior snapshot available when investigating a failure. [Importer implementation](../../bdm/backend/src/modules/outlets/importer.py)

## Core workflows

### Attention, field capture, mismatch guard and manager review

```mermaid
flowchart TB
    H["Complete billing periods and past conversations"] -->|per-territory ranking| S["Priority score and reason"]
    S -->|capacity, recovery share, mapped stops and monthly cover exclusion| P["Proposed beat"]
    P -->|rep adjusts via full-month calendar and Beat editor| V["At-counter visit"]
    V -->|shop/card mismatch middleware| X["Auto-cancelled (HTTP 200, X-Visit-Auto-Cancelled: 1)"]
    V -->|matched card and unambiguous fresh location| E["Supported conversation"]
    V -->|weak, missing or ambiguous evidence| R["Manager location comparison and decision"]
    V -->|order, collection or promise| T["Action thread"]
    R -->|manager accepts eligible evidence| C["Distinct live coverage"]
    E -->|when review rules allow| C
    T <-->|decision, reply or confirmation| B["BDM Activity (Follow-ups pill)"]
    V -->|receipt, notes and edits| A["BDM Activity (Visit history pill)"]
```

- **Rank.** Score a shop with up to 45 points for its positive latest closed-month value percentile, up to 40 for the percentile of its shortfall from the prior three-month mean, and up to 15 for days since a supported or accepted conversation, with historical fallback. The age term caps at 30 days. Missing age gets that ceiling. The gap requires all four periods and suitable onboarding timing. Break ties by gap, current value and code. [Planning service](../../bdm/backend/src/modules/planning/service.py)
- **Label (`reason`).** Checked in strict order: `Review account` (ineligible) → `Restart billing` (`gap > 0` and `current == 0`, sets `recovery = True`) → `Below avg. value` (`gap > 0`) → `Replenishment` (`current > 0`) → `Check demand` (complete, zero) / `New account` (incomplete, zero). Eligibility requires `status` not in `("hold", "inactive")`, `not shared`, `name != code`, and `onboarded <= today`. [Planning service](../../bdm/backend/src/modules/planning/service.py)
- **Propose and edit.** Filter for eligible mapped outlets. Create a Monday-to-Sunday plan, default six stops per day, and target 20% recovery stops when available. Exclude outlets covered away in that calendar month (`excluded_months`) and account for reserved cover slots. Improve the open route with bounded segment reversals using Haversine distance and the first stop fixed. The BDM **My beat** card uses a full-month calendar ([MonthCalendar.tsx](../../bdm/frontend/src/modules/planning/MonthCalendar.tsx)) with month/year dropdowns and `<`/`>` month buttons; clicking a date inside the loaded week switches instantly offline, while other weeks call `GET /api/field-pack?week=<monday>`. `validate_plan` rejects (`409`) manually re-adding an actively covered-away shop during that cover month while allowing it in subsequent months. [Plan API](../../bdm/backend/src/modules/planning/routes.py) · [Beat editor](../../bdm/frontend/src/modules/planning/Planner.tsx)
- **Check evidence & mismatch auto-cancel.** A fix within 30 seconds of visit start, stated accuracy up to 30 m, and distance plus accuracy at most 50 m can qualify as near. Automatic support also requires a matched enrolled card and no competing counter in the uncertainty area. A dedicated middleware ([visits/middleware.py](../../bdm/backend/src/modules/visits/middleware.py)) intercepts card/code mismatch on visit sync and auto-cancels the visit (`200 OK`, `status: "Auto-cancelled"`, `cancelled: true`, `card: "Mismatch"`, `X-Visit-Auto-Cancelled: 1`). Auto-cancelled visits are excluded from visit completion credit, open BDM follow-up tasks, and Manager coverage metrics, and appear with a rose badge in **Activity → Visit history**. [Visit evidence](../../bdm/backend/src/modules/visits/service.py)
- **Compare locations in Manager.** The detail API reads a single visit on demand, using the first-assessment pin where available or a labeled current pin for older visits. Computes Haversine distance and uncertainty interval, distinguishing outside, overlap and within relative to the 50 m outlet boundary. [Distance and interval](../../bdm/backend/src/modules/visits/location.py) · [Manager evidence endpoint](../../manager/backend/office/visits/evidence.py) · [Comparison panel](../../manager/frontend/src/modules/EvidenceReview.tsx)
- **Keep decisions separate from original evidence.** Manager returns, exception acceptance, pin correction and unresolved decisions append to the existing Review thread. Raw comparison points are served only through the authenticated Manager evidence route. [Review actions](../../manager/backend/office/actions/routes.py) · [Shared thread state](../../bdm/backend/src/modules/coordination/store.py)
- **BDM Activity tab.** **Follow-ups** contains live manager conversations and local pending visit tasks. **Visit history** contains receipts, review notes and auto-cancel details. The Activity badge counts outstanding BDM work. [BDM workspace](../../bdm/frontend/src/main.tsx)
- **Owner and response type come from the latest action.** Messages and acknowledgements leave ownership in place. Structured corrections or requested explanations hand the same thread back to Manager. Confirmations follow completed tasks, and replies are available in the Manager's **BDM responses** list. [Shared thread state](../../bdm/backend/src/modules/coordination/store.py)
- **Evidence and commercial attribution follow the original visit.** An amendment lives in a thread revision and is projected onto the linked visit in both apps and six-month reports. Legacy note edits remain readable. The dedicated Survey thread governs edit permission, approval and reversible archiving. Survey archiving leaves the physical visit and commercial history available. [Field pack](../../bdm/backend/src/modules/planning/routes.py) · [Manager overview](../../manager/backend/office/overview/service.py)
- **Foreground synchronization.** Both clients poll an authenticated conversation counter and refresh on changes. The BDM outbox preserves the entire payload when a reply conflicts and exposes recovery within that thread. [Field sync](../../bdm/frontend/src/shared/sync.ts) · [Manager refresh](../../manager/frontend/src/main.tsx)

### Offline maps, realtime routing and smart no-GPS anchors

```mermaid
flowchart LR
    P["BDM Today tab (online)"] -->|morning / mid-day new-stop prompt| BB["GET /api/offline-maps/beat-bundle"]
    BB -->|consecutive OSRM routes + stop list| RT[("intersect-maps-meta: routes")]
    BB -->|territory graph (gzipped)| GR[("intersect-maps-meta: graphs")]
    NAV["Tap Navigate (offline)"] -->|intercept dialog| OMV["OfflineMapView (lazy MapLibre GL)"]
    OMV --> GR
    OMV --> RT
    GPS["watchPosition (enableHighAccuracy)"] -->|accuracy <= 45 m| C["Cache lastGoodGpsFix + split passed/remaining route"]
    C -->|>45 m off-route| RJ["Dashed amber rejoin line"]
    C -->|>65 m x 2 fixes + >=8 s cooldown| RR["Auto-reroute (OSRM online / A* offline)"]
    NOGPS["GPS denied / weak / >2.5 s wait"] -->|1-tap start anchor| SA["Last visit / Last GPS / Prev stop / Map crosshair"]
    SA --> RR
    DAY["Day rollover"] -->|cleanupExpiredBeatPacks| DEL["Erase beat packs & routes < today"]
```

- **Storage isolation.** `intersect-maps-meta` (`packs`, `graphs`, `routes`, `prefs`) and OPFS `intersect-offline-maps/` are completely separate from `beatline-postgres`. Shared territory `.graph.json` files are deleted only when no remaining `beat:*` or `territory:*` pack references them. [Map store](../../bdm/frontend/src/modules/maps/store.ts)
- **Smart lifecycle prompts.** On the Today tab while online with pinned stops, prompts to download today's beat map (stores stop pins + consecutive `stop[i-1]→stop[i]` routes + territory road graph). When mid-day pinned stops are added that aren't in `todayMapPack.stopCodes`, shows a dismissible update prompt. On day rollover, `cleanupExpiredBeatPacks(today)` removes `beat` packs and `routes` older than `today`. [BDM workspace](../../bdm/frontend/src/main.tsx) · [Offline maps UI](../../bdm/frontend/src/modules/maps/OfflineMapsPanel.tsx) · [Storage UI](../../bdm/frontend/src/modules/maps/StoragePanel.tsx)
- **MapLibre rendering & worker.** Lazy-loaded [OfflineMapView.tsx](../../bdm/frontend/src/modules/maps/OfflineMapView.tsx) uses MapLibre GL JS v6 with an explicit Vite worker import (`maplibre-gl-worker.mjs?url`, precached by Workbox). Renders real OSM roads from `.graph.json` (plus optional `.pmtiles` layers via [protocol.ts](../../bdm/frontend/src/modules/maps/protocol.ts) if generated later). Updates `routeLine`, `passedRouteLine`, and `rejoinLine` directly via `getSource(...)?.setData(...)` (not gated on `isStyleLoaded()` after initial load). Control buttons dynamically clear the bottom sheet via a `ResizeObserver` (`--omap-bottom-h`).
- **Realtime routing & Pass 1 guards.** [router.ts](../../bdm/frontend/src/modules/maps/router.ts) provides client-side A* shortest-path routing (`routeOffline`, capped at `40,000` node expansions — dense metros like Chennai `118k` / Coimbatore `106k` may fall back on long cross-town detours), `splitPolylineAt` (muted dashed grey trail behind rep), `activeStepProgress` (auto-advances upcoming turn cue + highlights current step), and `formatAge`. Auto-reroute ignores fixes with `accuracy > 45 m` (amber dot + paused banner), draws dashed amber rejoin line at `> 45 m`, and triggers recalculation only after **2 consecutive fixes > 65 m off-route** and **≥ 8 s cooldown**.
- **Layer 1 no-GPS fallback.** When GPS fails, is weak, or waits >2.5 s, offers one-tap start anchors from **Last visit** (`Visit.fix`), **Last GPS** (cached `lastGoodGpsFix` with age), and **Prev stop**, plus manual map-tap crosshair. No voice guidance. (Pass 2 offline road/junction search + checklist and Pass 3 heading arrow + Web Worker A* are planned in the conversation artifact, not yet implemented.)

### Temporary cover

```mermaid
flowchart LR
    Q["Primary BDM request"] -->|outlets, date and reason| K["Manager cover review"]
    G["Optional location after field sync"] -->|recent location and weekly workload| K
    K -->|approve split or bulk assignments| S["Dated slots"]
    K -->|decline with reason| P["Requester: My requests"]
    S -->|exclude from requester beats for entire month| EX["Requester My beat / Planner / Manager Daily beats"]
    S -->|tag outlets and show incoming work| T["Covering BDM: Assigned to me"]
    T -->|capture under valid assignment date| V["Visit by actual covering BDM"]
    V -->|owner or staff conversation saved| L["Slot completion lock"]
    V -->|each visit counted in its month| M["Manager monthly summary"]
```

- **Authorization & monthly requester exclusion.** Only the primary BDM can request cover for its eligible outlets. The request rejects duplicate pending or active coverage for the same outlet and day. When accepting a temporary visit, the server checks assignment history strictly at the **assigned cover date and captured time** (allowing late offline upload). Simultaneously, `covered_month_codes(threads, owner)` removes any approved (`state != "Cancelled"`) covered outlet from the **requesting BDM's beats, beat editor suggestions/validation (`409`), and Manager Daily beats for that entire calendar month (`due[:7]`)**, while leaving the next month untouched. Cancelling a cover assignment restores the shop. [Cover rules](../../bdm/backend/src/modules/coordination/cover.py) · [Request API](../../bdm/backend/src/modules/coordination/routes.py) · [Visit sync](../../bdm/backend/src/modules/visits/routes.py)
- **Candidate calculation.** Separate consent step accepts a fresh fix up to 2,000 m accuracy, rounds coordinates to 3 decimals, and records a 150 m floor. Candidates sort by usable distance, distance, territory match, date workload and name. [Candidate API](../../manager/backend/office/actions/cover_routes.py)
- **Transitions and consistency.** PostgreSQL uses a transaction-scoped cover-date advisory lock. A saved owner or staff cover conversation locks the slot; failed attempts stay editable. [Manager editor](../../manager/frontend/src/modules/CoverDesk.tsx)

### Authentication (local & hosted)

- **BDM:** `app.state.local_accounts` stays strictly for loopback laptop use (`TrustedHostMiddleware` + `127.0.0.1` check). `app.state.dropdown_login = local_accounts or settings.allow_dropdown_login` lets hosted demo deployments opt into the passwordless BDM dropdown via `ALLOW_DROPDOWN_LOGIN=1` without enabling loopback checks or requiring `PASSWORD_HASHES`. [BDM app](../../bdm/backend/src/application.py) · [BDM auth](../../bdm/backend/src/modules/auth/routes.py) · [Sign-in UI](../../bdm/frontend/src/modules/auth/SignIn.tsx)
- **Manager:** `passwordless = local or config.PASSWORDLESS` reads `ALLOW_PASSWORDLESS_LOGIN=1` (or `ALLOW_DROPDOWN_LOGIN=1`). When enabled on Vercel, skips `MANAGER_PASSWORD_HASH`, returns `local: true` from `GET /api/account` to hide the password box, and accepts passwordless `POST /api/login` while keeping loopback checks off. [Manager app](../../manager/backend/office/application.py) · [Manager config](../../manager/backend/office/config.py)

## File and API index

| Need | Entry points |
| --- | --- |
| Boot, sessions, gzip and middleware | [BDM app](../../bdm/backend/src/application.py) (`GZipMiddleware`, `Cache-Control: no-cache` on `/sw.js`, `/index.html`, `/`, shop-code middleware), [BDM auth](../../bdm/backend/src/modules/auth/routes.py), [Manager app](../../manager/backend/office/application.py). |
| Import, database models and config | [Importer](../../bdm/backend/src/modules/outlets/importer.py), [field DB](../../bdm/backend/src/shared/database.py), [field config](../../bdm/backend/src/shared/config.py) (`maps_directory`, `allow_dropdown_login`), [office DB](../../manager/backend/office/database.py), [office config](../../manager/backend/office/config.py) (`PASSWORDLESS`), [shared office models](../../bdm/backend/src/modules/coordination/store.py). |
| Shop/card mismatch middleware | [Visit middleware](../../bdm/backend/src/modules/visits/middleware.py) (`check_card_mismatch`, `auto_cancel_result`, `register_shop_code_middleware`). |
| Field pack, beats and calendar | `GET /api/field-pack?week=YYYY-MM-DD`, `POST /api/sync`. [Plans and pack](../../bdm/backend/src/modules/planning/routes.py) · [Scoring & propose](../../bdm/backend/src/modules/planning/service.py) · [Month calendar](../../bdm/frontend/src/modules/planning/MonthCalendar.tsx) · [Beat editor](../../bdm/frontend/src/modules/planning/Planner.tsx) |
| Offline maps API & builder | `GET /api/offline-maps/catalog`, `GET /api/offline-maps/route`, `GET /api/offline-maps/beat-bundle`, `GET /api/offline-maps/{pack_id}/tiles.pmtiles`, `GET /api/offline-maps/{pack_id}/graph.json`. [Maps routes](../../bdm/backend/src/modules/maps/routes.py) · [OSM builder](../../scripts/build_offline_maps.py) · [Map data](../../bdm/backend/maps_data/catalog.json) |
| Offline maps frontend | [Map store](../../bdm/frontend/src/modules/maps/store.ts) · [A* router & turn helpers](../../bdm/frontend/src/modules/maps/router.ts) · [PMTiles protocol](../../bdm/frontend/src/modules/maps/protocol.ts) · [Map view](../../bdm/frontend/src/modules/maps/OfflineMapView.tsx) · [Offline maps panel](../../bdm/frontend/src/modules/maps/OfflineMapsPanel.tsx) · [Storage panel](../../bdm/frontend/src/modules/maps/StoragePanel.tsx) |
| Field cover | `POST /api/cover-requests` and `POST /api/cover-location`. [Cover rules](../../bdm/backend/src/modules/coordination/cover.py) · [Cover routes](../../bdm/backend/src/modules/coordination/routes.py) · [Request form](../../bdm/frontend/src/modules/coordination/CoverForm.tsx) · [Cover inbox](../../bdm/frontend/src/modules/coordination/CoverSection.tsx) |
| Manager reads and actions | `GET /api/overview`, `POST /api/actions`, `GET /api/cover-requests`, `GET/POST /api/cover-requests/{id}`, `GET /api/cover-requests/{id}/nearby`, `POST /api/cover-requests/adopt`. [Overview service](../../manager/backend/office/overview/service.py) · [Manager actions](../../manager/backend/office/actions/routes.py) · [Manager cover API](../../manager/backend/office/actions/cover_routes.py) |
| Manager GPS evidence | `GET /api/visits/{rep}/{visit_id}/evidence`. [Evidence endpoint](../../manager/backend/office/visits/evidence.py) · [GPS regression tests](../../manager/backend/tests/test_visit_evidence.py) |
| BDM screen structure | [Main workspace](../../bdm/frontend/src/main.tsx) (4 tabs + merged Activity + Profile map/storage panels) · [Styles](../../bdm/frontend/src/style.css) · [Sign-in](../../bdm/frontend/src/modules/auth/SignIn.tsx) · [Outlet details](../../bdm/frontend/src/modules/outlets/Details.tsx) · [Full-screen report](../../bdm/frontend/src/modules/outlets/OutletReport.tsx) · [Visit capture](../../bdm/frontend/src/modules/visits/VisitForm.tsx) · [Shared sheet](../../bdm/frontend/src/shared/Sheet.tsx) |
| Manager screen structure | [Navigation, logo-click sidebar & chips scroll](../../manager/frontend/src/main.tsx) · [Styles](../../manager/frontend/src/style.css) · [Dashboard cards](../../manager/frontend/src/modules/Board.tsx) · [Worklist](../../manager/frontend/src/modules/Worklist.tsx) · [Details](../../manager/frontend/src/modules/Details.tsx) · [Reports](../../manager/frontend/src/modules/VisitReport.tsx) · [Monthly summary](../../manager/frontend/src/modules/MonthlySummary.tsx) |
| Start, stage and test | [Windows launcher](../../scripts/intersect_local.py) (`start_intersect.cmd`, resilient without `.env.example`) · [Manager staging script](../../manager/prepare_vercel.py) · [BDM Vercel config](../../bdm/vercel.json) · [Manager Vercel config](../../manager/vercel.json) · [BDM tests](../../bdm/backend/tests/test_field.py) · [Manager workflow tests](../../manager/backend/tests/test_workflow.py) · [Cover tests](../../manager/backend/tests/test_temporary_cover.py) · [Browser harness](../../manager/backend/tests/browser.cjs) |

## Boundaries to keep when making changes

- Hosted environments use same-origin API calls, separate app sessions and server-side settings. Both backends share the office store. The Manager opens the field store through the imported BDM models and uses it for reads. There is no distributed transaction across the two databases.
- **Manager Vercel staging:** `manager/backend` imports shared files from `../bdm/backend/src/...`, so it deploys from the standalone staged repo [manager/.staging/manager-5mjt39k8](../../manager/.staging/manager-5mjt39k8) (which has its own `.git` directory). Whenever you edit `manager/backend/office/*` or any shared `bdm/backend/src/*` module listed in [prepare_vercel.py](../../manager/prepare_vercel.py), copy/sync those files into the staging folder without removing its `.git` history.
- Keep actor identity, assignment dates and evidence checks server-side. Field packs contain business data, including coordinates for accessible outlets. The six-month report strips raw fixes and card payloads from its shared report entries. Offline access lasts as long as the browser retains the field pack, so revocation on a disconnected device cannot take effect immediately.
- Keep `beatline-postgres` IndexedDB name, `X-Beatline` request header, cookie identifiers (`session`, `beatline_local`, `beatline_manager`, `beatline_manager_local`), and `BEATLINE_OFFICE` env var compatible. The visible UI brand is **Intersect**.
- Keep `intersect-maps-meta` and OPFS `intersect-offline-maps/` strictly isolated from `beatline-postgres` so deleting offline maps or auto-clearing previous-day beat maps never deletes drafts or queued visits.
- **Cover scope distinction:** Temporary cover visit *authority* for the covering BDM remains strictly scoped to the assigned India-local cover date. Requester beat *exclusion* removes approved (non-cancelled) covered outlets from the requesting BDM's beats, beat editor, and Manager Daily beats for that entire calendar month (`due[:7]`) only, restoring them in the next month.
- Follow-up requests, resolutions and read receipts are different actions. Keep the source visit and original survey submission while displaying the latest note edit or thread state.
- **Keep demo login flags opt-in:** `ALLOW_DROPDOWN_LOGIN=1` (BDM) and `ALLOW_PASSWORDLESS_LOGIN=1` (Manager) are strictly for synthetic/demo deployments; leave them unset/`0` in production with real customer data.
