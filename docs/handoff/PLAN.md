# Intersect delivery plan and verification

[Start here](README.md) · [Knowledge graph](KNOWLEDGE_GRAPH.md)

Use this plan to continue the work from the checked workspace. The backlog order below is proposed for a hosted pilot. The existing scope is two React/Vite apps and two FastAPI services, with Vercel as the first hosting target and a Windows launcher for local use. A Next.js rewrite, a Render dependency and sockets were discussed without becoming implementation requirements.

## Completed in the working tree

| Area | Delivered | Implementation and check |
| --- | --- | --- |
| Discovery and architecture | Analyzed all four synthetic CSVs, mapped territory coverage, compared priority baselines and documented the risk of adjacent counters, weak GPS and incomplete account data. Wrote the original and Vercel-specific plans and diagrams. | [Replay script](../../analyse.py) · [Original plan](../README.md) · [Vercel plan](../../vercel%20readme/docs/README.md) |
| PostgreSQL and Windows setup | Replaced the runtime demo path with PostgreSQL and the four-file importer. The launchers prepare local env files and Python environments, build the apps and start them in order. Normal startup seeds only an empty BDM database. | [Windows runner](../../scripts/intersect_local.py) · [Field importer](../../bdm/backend/src/modules/outlets/importer.py) |
| Sign-in and credentials | Local BDM can select an imported name without a password. Local manager opens the single regional-manager account. Sign-out returns to the entry screen. Hosted paths require configured passwords and separate signing secrets. Private env and local build/data files are ignored. | [BDM auth](../../bdm/backend/src/modules/auth/routes.py) · [Manager app](../../manager/backend/office/application.py) · [Ignore rules](../../.gitignore) |
| Beat and outlet directory | Shared territory scoring, recovery allocation, editable days and schedules, revision history, priority-ordered nearby suggestions, visited/unvisited filters, and a separate group for temporary outlets. | [Planning service](../../bdm/backend/src/modules/planning/service.py) · [Field test suite](../../bdm/backend/tests/test_field.py) |
| Conversation and evidence | Four outlet-type sets of five core prompts, location/card checks with review fallback, purchase comparison dates plus free text, order and collection capture, optional questions and author note edits. | [Visit form](../../bdm/frontend/src/modules/visits/VisitForm.tsx) · [Visit evidence rules](../../bdm/backend/src/modules/visits/service.py) |
| Offline field work | Cached app shell and downloaded pack, IndexedDB drafts and queued changes, same-ID retries, visible rejection and recovery, offline follow-up replies. Optional location sharing runs separately after data sync. | [PWA config](../../bdm/frontend/vite.config.ts) · [Client sync](../../bdm/frontend/src/shared/sync.ts) · [Browser harness](../../manager/backend/tests/browser.cjs) |
| Manager workflow | Needs action inbox, daily beats, coverage, visits and commercial decisions. Structured visit reports, working GPS-evidence review, read/acknowledgement vs task behavior, one thread per action and BDM replies. | [Manager overview](../../manager/backend/office/overview/service.py) · [Manager workflow tests](../../manager/backend/tests/test_workflow.py) |
| Two-way conversations | Live updates in an open drawer, separate BDM responses and open work, structured survey/order/collection corrections, and offline conflict recovery with the draft intact. | [Conversation workflow](README.md#bdm-and-manager-conversations) · [Conversation regression](../../manager/backend/tests/test_conversations.py) |
| Survey permissions and duplicates | Outlet-grouped follow-ups, edit requests and grants, reopening previously approved surveys, a current-month repeat survey desk, and reversible removal from active reporting. | [Survey permission](../../bdm/frontend/src/modules/visits/SurveyPermission.tsx) · [Duplicate desk](../../manager/frontend/src/modules/SurveyDesk.tsx) · [Workflow regression](../../manager/backend/tests/test_conversations.py) |
| Manager location comparison | On-demand pin and reading diagram, distance, reported accuracy, capture timing and original card result. The first-assessment snapshot survives master changes. Legacy comparisons use a labeled current pin. Managers review the comparison before choosing a decision, including a pin correction request. | [Comparison UI](../../manager/frontend/src/modules/EvidenceReview.tsx) · [Evidence API](../../manager/backend/office/visits/evidence.py) · [GPS regression tests](../../manager/backend/tests/test_visit_evidence.py) |
| Temporary cover | Dated multi-outlet requests independent of beats. Manager group selection, splits, candidate proximity and weekly load, revisions, transfers of outstanding assignments and completed-slot protection. The request and assignee views show completed outlets and actual visitors after sync. Legacy single-outlet requests can be adopted. | [Cover routes](../../manager/backend/office/actions/cover_routes.py) · [Cover editor](../../manager/frontend/src/modules/CoverDesk.tsx) · [Cover test suite](../../manager/backend/tests/test_temporary_cover.py) |
| Reports and attribution | Full-screen six-month BDM visit report, six-month billing view and surveys for assigned outlets, including temporary cover. Manager monthly summary preserves repeat visits, named visitors, coverage totals and dated assignments. Beat revisions show labeled previous and revised stops. | [Field report](../../bdm/frontend/src/modules/outlets/OutletReport.tsx) · [Manager monthly summary](../../manager/frontend/src/modules/MonthlySummary.tsx) |
| Branding and UX | Intersect branding; purple BDM and blue Manager styles. Temporary cover sits next to Open work under Manager Needs action. Manager’s selected metrics now stay readable on hover. Both apps received spacing, table, panel, responsive and focus improvements within the existing UI. | [BDM CSS](../../bdm/frontend/src/style.css) · [Manager CSS](../../manager/frontend/src/style.css) · [Browser responsive and hover checks](../../manager/backend/tests/browser.cjs) |

## Verification ledger

| Check | Result at handoff | Scope |
| --- | --- | --- |
| BDM backend `pytest -q` | **6 passed** | Imports using fixtures, territory and retry, evidence ambiguity and wrong card, timing and plan revisions, local account picker and logout. |
| Manager backend `pytest -q` | **17 passed** | Includes edit request, decline, grant, resubmission, approval, reopen, archive and restore, plus the earlier coverage, GPS and conversation checks. |
| `npm run build` in each frontend | **Both passed** | TypeScript and Vite production builds, including the BDM service worker and precache. |
| Local headless Chrome | **Passed** with loopback and disposable databases | Verified grouped follow-ups, edit approval and resubmission, duplicate comparison, archive and restore, live updates in open drawers, offline conflict recovery, GPS review, temporary cover and 320 CSS px layouts. |
| Synthetic CSV replay | **Passed** | Reproduced the counts and territory exceptions quoted in the [handoff README](README.md). Historical ranking replay is a comparison, not a causal business outcome. |
| Isolated Manager staging smoke | **Passed locally** | Staged Manager imports its own shared modules and returns 401 for signed-out GPS evidence and conversation-version requests. The checks use disposable configuration without database connections. |
| Hosted production and field use | **Open** | This pass did not connect to live Neon, validate PostgreSQL advisory lock behavior under concurrency, time a clean laptop install, deploy to Vercel, or test real cards and physical devices. |

## Open issues and plan

### 1. Prove the Vercel deployment

The [Manager staging script](../../manager/prepare_vercel.py) now includes the cover, planning, auth and visit modules needed by the independent manager service. Maintain that allowlist and check the package without the sibling checkout whenever a shared import changes. The [BDM guide](../../bdm/README.md) also refers to a **Set BDM Passwords.cmd** helper absent from the checked tree. Use the Python password helper documented there.

1. Check both app projects for reproducible dependency install and production build from a clean package. Keep actual env files, synthetic and production CSVs, databases, caches and browser profiles outside the artifact.
2. Keep the isolated Manager `main:app` smoke in the release checks. Use disposable configuration and verify that the staged route resolves before any hosted test.
3. Validate the current Vercel Services configuration and account support against official Vercel documentation at implementation time. Confirm the browser receives the correct app for normal pages, and that `/api/*`, manifest, icons and service worker resolve to the intended services on each origin. Use an approved preview before connecting production data.
4. Provision separate preview PostgreSQL databases. Apply the field importer and office schema explicitly. Set only the relevant private env fields from the [BDM example](../../bdm/backend/.env.example) and [Manager example](../../manager/backend/.env.example). Set the hosted manager's explicit read-only BDM URL where practical and the hosted BDM's manager URL. Use separate credentials, deployment secrets and authorized roles.
5. Prove HTTPS login, logout, same-origin sessions, per-role authorization, limited database permissions, visible hosted errors and rate limiting. Exercise both directions of a handoff in the previews before any production release.

**Done when** the independent Manager package can import and start, both apps run in an approved preview, and their integration passes with PostgreSQL and HTTPS.

### 2. Prove storage and handoff under production-like conditions

1. Test field pack scope for two different accounts, incoming cover on its date, expired or transferred cover, and attempts to submit as another actor. Include browser storage behavior when signing out or switching users on a shared laptop. A retained offline pack can outlive a remote access change while the device is disconnected.
2. Reproduce a missed response after a successful server write, tab close and reopen with an unsent draft, reconnect after the session expires, a rejected operation and a successful retry. Verify an operation replays once and drafts or pending work stay visible when user action is required.
3. Test two managers or requests trying to modify the same slot, a cover visit arriving during a transfer, duplicate submission and reassignment after a failed attempt. Run on PostgreSQL to exercise the lock path omitted by SQLite. Preserve actual visitor and capture-time authorization.
4. Test manager store outage from the BDM side. Primary outlet work should remain available, with pending coordination work visibly delayed as applicable. Decline, deny or cancel optional location after a manual sync and verify its result cannot roll back ordinary work.
5. Walk the Windows first-run path on a clean client laptop with the stated prerequisites. Measure from launching setup to both sign-in screens and test subsequent start, occupied ports and clean stop. Treat the **15-minute** target as a measured acceptance criterion. Check managed browser storage and geolocation policies as part of the field run.

**Done when** reconnect does not silently lose or duplicate work, access follows the selected assignment, PostgreSQL concurrency cases pass and the timed setup has a result.

### 3. Run the field pilot and tune the workflow

1. In **Madurai**, confirm the real storefront and invoice account for adjacent outlets, place unique counter cards, and try a correct card, the neighbor’s card, missing proof and GPS drift. Have the manager read and act on an exception. Treat reported evidence and retailer recap as fallible.
2. In **Karur**, start with missed billers. Compare proposed visits, actual conversations and follow-up completion. Review unusual source rows, account restrictions and quiet customers with the sales team. Confirm the latest complete billing period before score or recovery evaluation.
3. Include a full offline morning, a separately raised cover request, a split assignment, a transfer and multiple visits to the same shop in a month. Reconcile the BDM full-screen report, Manager Visits and Monthly summary. Check that names and territory disambiguate outlets in real use.
4. Measure entry time, next-working-day exception resolution, due promises completed, priority coverage, travel per completed conversation, and recovery measured in the next complete billing cycle. Revisit questions, default stop capacity and recovery share with observed data. The product has five outlet-type core prompts and supports up to five additional optional questions per visit. Confirm in the pilot whether the business wants five prompts total, including custom ones. The original pilot proposes a median entry time of at most 60 seconds and 90% of exceptions reviewed by the next working day. Those are provisional targets. Sales impact needs a comparable baseline or a controlled rollout.

**Done when** a BDM can work one offline day and recover, cover attribution reconciles across both apps, adjacent-counter exceptions are reviewable, and the pilot records field outcomes and usability.

### 4. Expand only with evidence from the pilot

| Candidate | When to take it on | What it changes |
| --- | --- | --- |
| Merchant OTP or merchant/POS handshake | Staff and manager review cannot resolve a material share of adjacent-counter issues, and outlet identity, contact ownership and consent can be verified. | Add optional independent identity evidence. Incorrect or shared contacts, copied codes, connection loss and unsupported devices still need an exception path. No OTP or BLE service is present today. |
| Weak-location alternatives | Real devices show a reproducible navigation or capture problem. | Measure browser fixes and keep the existing reason-and-review path. Wi-Fi or cellular triangulation, inertial dead reckoning and automatic radius expansion were options considered. Each has device/API or ambiguity limits. A wider search radius cannot distinguish counters sharing a wall. |
| Road routing and constraints | Field measurements show that straight-line route edits materially hurt stop capacity. | Add travel-time data and explicit route constraints. Validate with actual route time before changing the current score and stop allocation. |
| Operations and scale | Payload size, database load, retention needs or review throughput justify the change. | Move heavy views to filtered or paginated APIs. Define location and evidence retention, MFA and audit access with the owners. Add staged migrations, backup and restore rehearsals, deployment rollback, health metrics and monitored jobs such as overdue reminders if needed. The current apps use polling, and the overview currently loads the team dataset. |
| Commercial and recovery integrations | Business owners agree on authoritative order, accounting and settlement systems. | Reconcile reported versus accepted orders and reported versus verified payments by external references. Keep immutable visit reports. No integration currently places orders or moves funds. |

## Acceptance checklist for the next handoff

- [ ] Catch up the receiving workspace with tracked and untracked implementation, then record the exact revision and working-tree state used for testing.
- [ ] Preserve source, actor and date attribution in every report and retry. Keep permanent and temporary responsibility distinct.
- [ ] Run the narrow tests for the changed module and a cross-app smoke when touching shared models, API types, sync or cover. Recheck narrow screens when changing layout or hover/selected state.
- [ ] Record environment, fixture vs live data, exact commands and observed results. Record partial or blocked work with the specific cause.
- [ ] Update the [knowledge graph](KNOWLEDGE_GRAPH.md) and this ledger when an ownership boundary, deployment route or verified status changes.
