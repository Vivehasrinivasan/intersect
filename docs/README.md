# Engineering plan for the field visit website

[Product workflow and data findings](../README.md) · [System diagram](architecture.html) · [Reproducible Python analysis](../analyse.py)

[System boundaries](#system-boundaries) · [Import checks](#import-and-source-quality) · [Ranking and routes](#prioritization-and-beat-planning) · [Visit evidence](#visit-evidence) · [Data and APIs](#storage-and-api-contracts) · [Offline sync](#offline-sync-protocol) · [Hosting](#hosting-and-operations) · [Build sequence](#atomic-delivery-plan)

**Deliver the smallest complete round trip first.** A BDM downloads one beat, visits an assigned outlet offline, saves a promise, reconnects and sees the manager's reply. The first deployment can run with manual sequencing, printed shop cards and manager callbacks. Add route optimization and merchant messaging after the underlying addresses, assignments and contacts are reliable.

## System boundaries

Use a mobile-first progressive web app (PWA) and a desktop-friendly manager view on one HTTPS origin. Serve a small TypeScript client built with React and Vite from the application host. Use Django with its authentication, migrations, forms/admin for controlled imports, and a JSON API. Use PostgreSQL with PostGIS for transactional records and proximity queries. One application image runs a web process and a worker process. Keep the four input files private. The CSVs are seed inputs and historical evidence.

| Component | Owns | Behavior if unavailable |
|---|---|---|
| Field client | Cached weekly assignments, compact outlet histories, templates, drafts, outbox and local receipts | After a successful preload, keep working from the last authorized pack. First use needs internet |
| Manager client | Review, planning, change requests, assignment and reporting | Show last refresh. Require connectivity for decisions affecting other users |
| Retailer page | Single-visit recap and independent response | Keep merchant response pending or record refusal. No merchant installation required |
| Django modules | Identity, import, planning, visits, evidence, actions, reporting and access checks | Clients retain unsent work. Reject unauthorized reads and writes on reconnect |
| SQL database | Authoritative state, geographic points, event history, idempotency records and jobs | Stop server writes during outage. Retry with the original operation ID |
| Worker | Proposals, delivery retries, expiry, overdue actions and reporting refresh | Preserve pending work. Show last run, queue age and stale plan warnings |
| Private object storage | Temporary exception photos with access logs and expiry | Let the text visit sync first. Show “attachment pending” until validation succeeds |
| Optional adapters | Road time matrix, directions, merchant messages, order and ledger reconciliation | Use manual routing, manager callbacks and pending commercial records respectively |

At 12 reps and 820 outlet codes, a single transactional application keeps visits, decisions and tasks consistent. A separate worker prevents a slow route solve or provider timeout from blocking check-in. Start with SQL-backed jobs and a single worker. Lease jobs in a short transaction, commit before network I/O, expire abandoned leases and retry idempotently. Use row skipping only for the work queue. [PostgreSQL locking semantics](https://www.postgresql.org/docs/current/sql-select.html)

### Existing products and design choices

| Reference | Pattern to adopt | What to test before buying or copying the approach |
|---|---|---|
| [Salesforce Consumer Goods Cloud](https://help.salesforce.com/s/articleView?id=ind.cgre_retail_execution_planning.htm&language=en_US&type=5) | Visits with reusable assessment tasks by store context | Can a field rep complete the four short templates offline and receive a support decision? |
| [BeatRoute](https://beatroute.io/resources/blog/distribution-management-software-guide/) | Territory planning, scheduled visits, location check-ins and retailer workflows | Ask for a demonstration with neighboring shops, shared phones and delayed uploads. Vendor descriptions give no measured accuracy on these files |
| [Gunawan, Lau and Vansteenwegen, 2016](https://ideas.repec.org/a/eee/ejores/v255y2016i2p315-332.html) | Orienteering selects valuable stops under a time budget | Business value needs an explicit policy. The paper supplies a problem formulation. Set the local weights in the pilot |
| [Google OR-Tools routing](https://developers.google.com/optimization/routing/vrptw) and [optional stops](https://developers.google.com/optimization/routing/penalties) | Time windows and penalties for skipped optional stops | A solver needs reliable travel times, visit durations and practical constraints. A time-limited result may be suboptimal |

Use the same pilot tests for a vendor trial and the proposed website. Compare integration effort, offline behavior, cost per active user, merchant contact ownership and ability to export audit history. Pricing and device performance require a real trial.

## Import and source quality

1. **Stage every upload.** Authenticate an import operator, accept only the expected four headers and UTF-8 CSV, record source name, checksum, row number, import time and effective period. Preserve original strings in restricted staging. Treat all text as data. Reject unexpected files, excess size and ambiguous headers.
2. **Load the 12 BDM records.** Key by BDM Code. Maintain a separate user account linked by code. Two phone values fail the format check. Provision login through an administrator or existing identity provider. A CSV phone must never grant account access.
3. **Load the 820 outlets.** Key by Outlet Code, preserve punctuation and branch suffixes for display, trim and case-fold for matching. Nine names are blank. Use the code as a temporary label and request a correction. Never merge on name, coordinates or phone alone.
4. **Resolve geography.** Trim and case-fold all 40 raw town labels. Map Madras → Chennai, Mdu → Madurai, CBE → Coimbatore, Tiruppur → Tirupur, Tanjore → Thanjavur, Tiruchirappalli → Trichy and Nellai → Tirunelveli. Match the remaining names to the BDM territory list. Quarantine future unmapped labels. Ask managers to confirm the proposed assignment and its start date. Preserve prior visits by their recorded rep, including 286 cross-territory rows.
5. **Normalize fields.** Parse ISO dates, day/month/year and English day-short month-two digit year onboarding dates with an explicit 2000-based century for this file and range checks. Parse visit times in Asia/Kolkata. Preserve date-only events when time is blank. Convert “30 days” to 30, keep explicit zero, COD and unknown distinct. Retain raw status. Trim and case-fold into active, dormant, hold, inactive and unknown. There are 52 dormant, 30 hold, 24 inactive and 28 blank-status codes with positive July billing. Reconcile these flags before using them to authorize sales.
6. **Validate contacts and pins.** Strip punctuation and spaces, remove a leading 91 only from a 12-digit number, then require ten digits beginning 6–9 as a pilot format heuristic. Check collisions across the entire master. Require both coordinates, numeric ranges, plausible locality and manager inspection of outliers. Store longitude first in a WGS84 geography point. Report identical and nearby points with both IDs. Verify the actual counter and capture a landmark before enabling card issuance.
7. **Load billing.** Require unique (outlet, month), consistent units/value activity and known outlet. Keep exact amounts in decimal fields. Reject conflicting duplicates and send unexpected credits or returns for finance interpretation. Reconcile positive, zero and missing cells. February–July has 4,920 possible cells, 2,142 present and 2,778 absent. Version corrected imports and invalidate affected future proposals.
8. **Load 5,904 legacy visits.** Require a distinct Visit ID and valid rep and outlet keys. Prefer linked master data over copied display names. Normalize “followup” and “Follow up”, “routine” and “Routine visit”. Preserve remarks verbatim. Flag 14 missing starts, 811 missing durations, 534 blank purposes and 2,262 blank remarks. A missing duration stays unknown. Never infer a completed checklist, physical proof, sale or payment from legacy text.
9. **Detect time conflicts.** For each rep and local day, sort valid half-open intervals by start. Remove active intervals ending at or before the next start, then emit one pair per remaining active interval and insert the new end. This catches nested overlaps as well as adjacent ones. The local script checks every pair within a day as a small reference implementation. There are 15 extra starts at already used times and 1,354 overlapping pairs. Review the interval assumptions before drawing conclusions.
10. **Publish atomically.** Display staged row counts, rejected rows, financial totals and identity issues. Block publication on broken keys or inconsistent financial totals. Commit the new snapshot and a recompute job together. Replaying the same checksum and period returns the prior batch. Preserve the previous snapshot for rollback and historical reporting.

## Prioritization and beat planning

### Decide who needs attention

Start from the last complete month. Use a snapshot per territory, date and policy version. Keep the reason, inputs, rank and restrictions on every row, even if an outlet cannot yet be routed. A territory owns customer relationships. Create a second cross-territory staffing view for the manager. Do not compare local percentile scores as absolute business value.

| Signal | Definition for 1 August | Reason and failure mode |
|---|---|---|
| Current value V | July invoice value | Protects current trade. Model price changes can move value without the same unit change, so always show units |
| Baseline B | (April + May + June value) / 3 | Dampens a single month's noise and includes irregular ordering. A launch or a new account can distort it. Flag fewer than three eligible months for manual review |
| Decline G | max(0, B − V) | Measures absolute shortfall. A fall from one unit to zero cannot dominate on percentage alone. The gap is neither a forecast nor guaranteed recoverable revenue |
| Recency R | min(1, elapsed calendar days / 30), with 1 for no history | Limits the effect of the untrusted log. In the seed replay use the last dated report, including attempts. In live use the last supported conversation, falling back to legacy only before the first live record. Attempts never reset the live clock |
| Local rank P(x) | For x > 0, count of positive territory values ≤ x divided by the positive count. Return 0 for x ≤ 0 or an empty population | Reduces outlier effects and gives smaller territories a local ordering. Small groups and ties are coarse. Always display raw values and population size |

Compute P separately for V and G. With fewer than five positive observations for either metric in production, use the corresponding statewide reference distribution for that metric and mark it. The supplied replay uses local ranks. All scores, weights, thresholds and quotas are initial business choices.

```text
attention = 45 × P(V) + 40 × P(G) + 15 × R
tie order = larger G, then larger V, then ascending outlet code
```

Current trade has a small edge over decline, while recency alone contributes at most 15 points. Sort using full precision. In production compute ranks with grouped counts and cumulative sums over positive values, then join zeroes back. Sorting costs O(n log n) per region. The reference script uses direct counting for clarity with at most 85 codes per territory.

**Worked example.** For Madurai OA0242, V = 2,820,000, B = 3,244,000, G = 424,000. Its positive ranks are 17/20 for V and 17/19 for G. The last log was 17 days ago. The score is 45 × 17/20 + 40 × 17/19 + 15 × 17/30 = **82.54**. OA0528 scores 77.50 with a larger decline of 1,074,333 and smaller July value of 930,000. Show both reasons. OA0194 scores 57.26 but needs a pin, contact review and status clearance.

### Test the rule against simpler alternatives

Replay six review slots per territory, 72 total, first on 1 June using February–May billing and May reports, then on 1 July using March–June billing and May–June reports. Keep all codes in the comparison before field eligibility checks. Use only the past for selection. The following month is held out for descriptive evaluation. “Declines” and “no bill” refer to the latest month known at selection. “Billed” and “value” describe the held-out month among those selected.

| Held out | Method | Prior declines | Prior no bill | Billed | Value |
|---|---|---:|---:|---:|---:|
| June | Latest value first | 23 | 0 | 71 | 151,337,000 |
| June | Largest decline first | 72 | 17 | 62 | 119,477,000 |
| June | Oldest log first | 33 | 40 | 30 | 34,819,000 |
| June | Mixed score | 66 | 2 | 68 | 128,730,000 |
| July | Latest value first | 26 | 0 | 70 | 183,220,000 |
| July | Largest decline first | 72 | 9 | 65 | 118,539,000 |
| July | Oldest log first | 26 | 49 | 22 | 16,679,000 |
| July | Mixed score | 68 | 1 | 69 | 138,769,000 |

The oldest-log baseline puts codes with no prior report first, then the earliest last report. All single-signal baselines break ties by code. Latest value reached the most subsequent invoice value. The mixed rule reached many more declining outlets, but only one July selection had no June billing. A positive current value plus a decline can earn 85 commercial points, while a stopped outlet earns at most 40. **Make recovery capacity explicit.** These two snapshots measure which accounts a rule selects. There is no reliable treatment history, control group or uplift estimate. Avoid fitting a prediction model to these logs.

### Turn a ranked queue into a weekly beat

1. Freeze the candidate snapshot and effective assignments. Separate calls, master corrections and field stops. Default Hold and Inactive to manager review before routine dispatch or order submission. Allow approved service or collection work with a recorded reason. Unknown status needs confirmation before a commercial commitment. A missing pin creates a location task and allows a manual landmark stop.
2. Fix the available days, depot or start/end points, return requirement, breaks, vehicle mode, appointments, leave and traffic buffer. Ask for real windows. If absent, propose flexible stops for BDM confirmation. Start with 20 minutes per conversation, above the 15-minute median of populated legacy durations, and reserve 15% of uncommitted shift time for uncertainty. Re-estimate from trusted timings per type after the pilot.
3. Lock confirmed appointments, due field promises and authorized escalations. Keep calls in a separate time budget. Collapse several tasks for the same shop into one visit when their windows overlap. Keep account-specific outcomes separate. If fixed commitments alone conflict, show the conflicting windows to both roles and request rescheduling or cover.
4. Estimate remaining flexible stop capacity K from available minutes divided by service plus typical local travel, rounded down. Use prior measured travel or a BDM estimate until road times exist. Reserve ceil(0.20 × K) slots for eligible recent stops, highest gap first. Reserve floor(0.10 × K) for the longest waiting qualified accounts, excluding already selected shops. Fill remaining places by mixed score. For K = 20, that gives 4 recovery, 2 long-wait and 14 general places. Release unused places. Track deficits if no feasible route exists.
5. Give the planner all eligible candidates, mandatory stops and quota groups. Keep the highest-ranked feasible recovery and long-wait choices as the initial protected set. Try the next eligible member when windows conflict. Flag unserved high ranks, failed quotas and pins that still need correction. Put repeated deferrals on the manager's queue after two planning cycles. BDM overrides require a reason and retain the original suggestion.
6. Build one route per working day with an approved travel-time matrix. Use a self-hosted OSRM Table service or an approved provider with the correct vehicle profile. Cache by ordered point pair, mode, map version and time bucket when available. One-way roads can give different outbound and return times. Treat unreachable pairs as unavailable. Straight-line distance is useful for grouping only. [OSRM Table API](https://project-osrm.org/docs/v26.6.1/http.html)
7. Model one vehicle per BDM-day, with fixed start/end, time windows, waiting, service duration, breaks and shift capacity. Limit a shop to one optional visit per week unless a repeat is explicitly required. Use OR-Tools with integer minutes, mandatory stops and optional skip penalties. Require protected selections in the first solve. For feasible alternatives minimize **travel minutes + sum of skipped optional penalties**, with an initial penalty of round(2 × score) minutes. This makes a 10-point difference worth 20 additional minutes. Calibrate with real rep choices. Test multipliers 1, 2 and 4 against travel, repeat deferrals and lost coverage.
8. Use a bounded solve, initially five seconds per territory. Start with earliest feasible insertion for commitments, then insert optional stops by score per added minute including service. Try reversing route segments and re-evaluate the full directed cost and every time window. Keep the cheapest valid solution including the initial heuristic. A timeout without a feasible result triggers a manual draft with the conflict list. Never silently remove a fixed commitment. Relax flexible quotas only with an explicit shortfall.
9. Publish a versioned proposal and show travel minutes, service, buffer, skipped reasons and expected arrivals. Recompute only remaining stops when a rep requests it or a manager changes a commitment. Preserve finished, in-progress and locked stops. Compare versions before replacing a plan.
10. Allocate regional support using **uncovered committed minutes, missed billing outlets as counts and rates, absolute value at risk and spare field hours**, in that order. For a candidate cover rep, include cross-territory travel and check both schedules. A manager authorizes the dated reassignment and both BDM inboxes receive the change. Karur's six missed billers warrant inspection before assuming any particular rep has spare time.

### What route optimization can establish now

The script takes the first six ranked codes per territory with a name, a unique pin and neither Hold nor Inactive status. Unknown status is allowed for this geometry test. Start and finish at the component-wise median of those six coordinates. Compare score order with an exact shortest closed loop over the same six using Haversine metres and subset dynamic programming.

```text
cost(here, empty) = distance(here, centre)
cost(here, remaining) = min over next in remaining of
    distance(here, next) + cost(next, remaining minus next)
```

The small benchmark costs O(n² × 2ⁿ) time and O(n × 2ⁿ) space. Across 12 loops, **380.425 km became 272.342 km, a 28.4% reduction in straight-line loop length**. Madurai moved from 35.76 to 31.25 km. The optimal synthetic order starts at the test centre, then OA0528 → OA0215 → OA0242 → OA0151 → OA0420 → OA0758 → centre. Reverse traversal has the same symmetric cost.

The result demonstrates why travel order and attention order differ. It excludes unresolved pins, road access, actual start points, recovery quotas and trading hours. There is no measured field saving yet. Measure travel on the same eligible stops and compare against rep-planned order before enabling automatic route suggestions.

## Visit evidence

### Location and shop matching

The following distances and times are pilot parameters. Record the policy version on each decision. Obtain consent and request a fresh location only at a user-initiated check-in. The browser requires HTTPS and permission. Its reported accuracy is an uncertainty estimate in metres. Buildings can worsen positioning. [MDN location request](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition) · [Accuracy field](https://developer.mozilla.org/en-US/docs/Web/API/GeolocationCoordinates/accuracy) · [GPS.gov](https://www.gps.gov/gps-accuracy)

1. Generate a visit UUID and save the selected account, physical shop, assignment revision, device capture time and local timezone. Start the form immediately. Call getCurrentPosition with high accuracy, maximumAge 0 and an eight-second timeout. Allow one user-requested retry. Record denial, timeout, unavailable, missing master pin and invalid samples separately. Store sample time and server receipt time.
2. Check freshness against the capture time, allowing 30 seconds and flagging future samples or a suspicious device clock. Require a finite positive accuracy a. Store the raw fix and a separately from the shop pin. A delayed upload preserves its original capture time with a late-sync flag. Device time alone cannot prove attendance.
3. Recompute distances on the server against all active physical shop pins, including neighboring territories. Use a PostGIS geography index and ST_DWithin for nearby candidates. Let d be distance to the intended shop. For the pilot use a 50 m site radius. If d + a ≤ 50 m and a ≤ 30 m, label proximity supported. If d − a > 50 m, flag outside. Otherwise label uncertain. With a missing, stale or invalid fix, label unavailable. This is a decision heuristic. Calibrate it with witnessed visits.
4. Independently flag ambiguity whenever a second shop falls within 50 + a metres of the sample, a known shared building or pin exists, or an identity dispute is open. Search the master around the target as well for same-pin accounts and shops within 50 m. Retain the ambiguity flag even with good proximity. Never auto-select the closest account. Unknown master locations require independent evidence.
5. Check the selected shop against the card's active mapping and effective dates on the server. A mismatch takes precedence over proximity, even at zero metres. A valid card at a shared location identifies the claimed counter. Require a merchant response or reviewer decision for that exception. Keep revoked, unknown and duplicate card issues open.
6. Save separate fields for proximity, card result, merchant response, outcome and review. Auto-accept for operational coverage only a submitted conversation with matching active card, supported proximity, unambiguous identity and no conflict. Route all other claimed physical conversations to review unless already resolved by the appropriate review policy. An independent response can corroborate a conversation while physical attendance remains uncertain. Reopen an accepted case on a dispute.

| Test case | Expected result |
|---|---|
| d = 12 m, a = 10 m, isolated shop and correct card | Proximity supported. Eligible for operational acceptance after a completed conversation |
| d = 0 m, a = 5 m, three co-located shops, card B while A selected | Block attribution to A. Offer an explicit switch to B. Record the mismatch and preserve A's stop |
| d = 42 m, a = 25 m | Boundary uncertain. Offer a retry, scan and confirmation |
| d = 180 m, a = 15 m | Outside. Preserve the record for review even if the QR matches |
| d = 160 m, a = 220 m | Poor accuracy. A wider search may list nearby shops, with no upgrade in evidence |
| No coordinates or denied permission | Accept a local attempt or recap, ask for card or callback and queue the exception |

**Why avoid automatic radius expansion?** Among the 712 pinned codes there are 21 pairs within 50 m, 59 within 250 m and 156 within 500 m. Two equal circles can overlap when their centres are at most twice their radius apart. Changing 50 m to 250 m increases potentially overlapping pairs from **27 to 156** in this master. OA0280 and OA0620 in Erode are about 45.3 m apart. Use a wider area only to suggest candidates or flag drift. Recalibrate using independently witnessed visits by territory and device, measuring wrong acceptances, missed matches and manual review workload.

### Merchant response and alternatives

- **Counter QR.** Print a revocable opaque identifier. Keep card version, installation witness, outlet mapping and issue/revocation times. Cache only assigned mappings. Bundle a reviewed QR decoder for browsers without native detection, plus a printed short code for manual lookup. Mark manual entry as weaker evidence. A copied card can be presented elsewhere. [Browser barcode support](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector/BarcodeDetector)
- **Independent confirmation.** After the recap reaches the server, offer a single-use link to the separately enrolled retailer contact with consent. Bind it to one shop, visit and recap revision. Show only the shop, visit time and agreed next action. A deliberate POST confirms or disputes. Opening a link cannot consume it. Expire after ten minutes, invalidate previous links on resend, rate-limit requests, store a token digest and log delivery separately. A correction invalidates the old confirmation for the new recap. Shared or unverified contacts go to review. Later callbacks are labeled retrospective.
- **OTP option.** If a merchant cannot open links, allow an explicit visit-only code through an approved provider. Use a short expiry, single use, bounded retries and resend limits. Never request banking or login codes. An OTP entered by a BDM shows access to a message. A merchant responding on their own device provides a clearer record of agreement. Forwarding, shared SIMs and collusion remain possible. Adapt the replay and rate-limit principles from [NIST out-of-band guidance](https://pages.nist.gov/800-63-4/sp800-63b.html).
- **Manual fallback.** Ask for reason and landmark first. Allow a consented signboard photo without faces or payment details. A reviewer can check a trusted contact, request a correction or accept with reason. Separate “manager accepted”, “merchant confirmed” and “self-reported” in reporting. A photo may be old or reused. Use duplicate file hashes as review prompts only.
- **No mobile data.** Use cached order, directions notes, landmark, branch and approved phone. GPS may still provide a fix. The rep may launch an installed maps app when available. A web link cannot guarantee offline navigation. If the destination is missing, request directions and save a proposed pin for approval. Do not overwrite the master during check-in. [Maps URL behavior](https://developers.google.com/maps/documentation/urls/get-started)
- **Wi-Fi and cell towers.** Accept the browser's fused position when available. An external positioning API needs observed radio identifiers. An ordinary cross-browser PWA has no dependable raw scan feed for these inputs. Coarse estimates also cannot distinguish counters sharing an access point. [Google Geolocation request fields](https://developers.google.com/maps/documentation/geolocation/requests-geolocation)
- **Dead reckoning.** Steps and heading can bridge a brief GPS loss with a reliable starting fix. Phone orientation, step length, indoor magnetic interference and cumulative drift make neighboring shops a poor verification target. Consider only a calibrated navigation trial if field data warrants it. [Survey of magnetic indoor localization](https://www.mdpi.com/2079-9292/11/6/864)
- **BLE or rotating POS QR.** For equipped shops a rotating challenge tied to an enrolled terminal could increase confidence. BLE requires hardware, maintenance, permissions and browser support, and the radio can pass through walls. Prefer a dynamic QR on a merchant web screen if stores already have an online terminal. Test replay and relay risks before expanding. [Web Bluetooth availability](https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth)

## Storage and API contracts

Use UUIDs for new records, business codes as unique external keys, UTC timestamps with Asia/Kolkata business dates, fixed decimal amounts and immutable event revisions. Keep raw source history, the current state used by screens and the evidence behind decisions traceable.

| Module | Records and key constraints |
|---|---|
| Accounts | User, role, BDM profile, manager territory scope, effective assignment. Enforce one primary owner per account and date. Cover has start, end, reason and approver |
| Directory | Outlet account, physical shop, dated account-shop mapping, contact enrolment, card, pin revision, data issue. One active shop per card. Distinguish merged duplicates from legitimate multiple billing accounts |
| History | Import batch, staged row, monthly bill, legacy visit. Unique source keys within snapshot. Index account and month, rep and visit day |
| Planning | Score snapshot, availability, beat revision, stop, stop task and deferral. Stable stop ID across revisions. Store eligibility, reason, estimated times, sequence and locks |
| Execution | Visit, attempt outcome, template revision, typed answers, amendment, evidence sample and attachment. Link to stop when planned. One open visit per rep on the server. Multiple historical attempts allowed |
| Confirmation | Challenge, response and review decision. Unique token digest. Store respondent channel, expiry, recap version, decision author, reason and time |
| Commercial | Order draft and lines, collection report, reconciliation and external reference. Idempotent external reference per source. Record partial or disputed outcomes without crediting cash |
| Coordination | Action, owner, thread, due date, acknowledgement, event, delivery outbox and per-user change feed. One action per originating promise ID |
| Sync | Client operation ID, actor, request digest, state, response and commit time. Unique actor plus operation. Index open items by scope and due date. Index spatial points with GiST |

Proposed endpoints are internal contracts. Prefix them with `/api/v1`. Every write carries an operation UUID and entity revision where applicable. Derive the actor from the authenticated session.

| Method and path | Request → committed result |
|---|---|
| POST /imports and POST /imports/{id}/publish | Staged CSVs → quality report → authorized snapshot revision |
| GET /field-pack | Week and device → scoped beat, outlet summaries, card mappings, templates, validity, policy and change cursor |
| POST /beats/propose | Week, shifts, locks and policy → job ID, proposal and conflict list |
| PATCH /beats/{id} and POST /beats/{id}/publish | Base revision, changes and reasons → revised stops, audit and inbox events |
| POST /sync | Array of ordered operations with dependencies → per-operation accepted, duplicate, conflict, forbidden or retryable result |
| GET /changes?after=… | Scoped cursor → ordered changes, deleted/revoked IDs, next cursor and refresh indicator |
| POST /visits/{id}/attachments | Attachment UUID, metadata and bounded image → private validated reference |
| POST /visits/{id}/confirmation | Visit and recap version → pending challenge or reason for manual review |
| POST /retailer/respond | Single-use token and explicit decision → receipt for the scoped recap only |
| POST /reviews/{id}/decisions | Expected revision, decision, reason → evidence disposition and BDM inbox entry |
| PATCH /actions/{id} | Expected revision, owner, state, text or due date → event, updated task and participant notifications |
| GET /manager/summary and GET /manager/cases | Date, territory and filters → denominators, freshness and paginated underlying cases |

### Offline sync protocol

1. On a successful login fetch the authorized field pack and its cursor from one consistent snapshot. Cache the versioned application shell, fonts, decoder and templates. Store private data per account in IndexedDB. Preflight local storage, request persistence where available and test a read-back. Display “ready offline” only after all required assets and records are readable. [MDN client storage](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Client-side_APIs/Client-side_storage)
2. Use a managed phone with screen lock for the pilot. Set a configurable offline access deadline, initially one shift plus travel margin. Re-authenticate online to renew it. Lock previous-user data on logout or account switch. Require sync or a visible recovery process before clearing pending records. Revocation takes effect on reconnect or pack expiry. Browser storage can be evicted, so display storage problems immediately and reconcile before leaving coverage. [Browser quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
3. Save answers as drafts in IndexedDB after each input. On Finish, commit the final snapshot, evidence metadata, child IDs and one submit operation in the same local transaction. If it fails, retain the form onscreen, show the storage error and offer to omit the optional image. Distinguish “saved on phone”, “sending”, “received”, “needs attention” and “reviewed”.
4. Try sync on launch, focus, reconnect, manual Sync and while active with pending work. Use exponential retry with jitter and a cap of five minutes for transient failures. Respect server retry hints. Background Sync is an optional improvement. Browser support varies. [MDN Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)
5. Send parent operations before child attachments and amendments. For a visit include client visit ID, account, shop, beat and template revisions, capture times, fix or failure, card ID or reason, answers, outcome and child promises with stable IDs. Never block independent visits behind a failed image.
6. On the server authenticate, authorize the scope, validate types and claim the operation key atomically. The same ID and digest returns the stored receipt. The same ID with different content returns conflict. Lock affected records and create the visit, actions, review, audit, inbox events and receipt in one transaction. Use unique child IDs and provider idempotency keys. On an uncertain provider result query status before resending.
7. Allocate change numbers under a per-scope transaction lock or equivalent commit-ordered feed. A plain sequence issued before commit can skip a slow transaction. Pull new events after pushing. Apply a page and its next cursor together. On expired cursor replace the server snapshot while preserving drafts and pending work. Clear the local pending marker only after the receipt is durably stored.
8. Treat 401 as reauthentication, 403 as a protected scope conflict, 409 as a revision comparison and 422 as a correctable validation error. Keep failed payloads accessible to their authorized author. A stale plan never overwrites a newer one. Accept a previously authorized historical visit against its historical assignment with a review flag. If scope is disputed, isolate it for authorized review and reveal no new outlet data.
9. If a manager reassigns a stop while the original BDM is offline, retain both revisions. On reconnect compare evidence time, effective assignment and stop ID. Flag any double visit for review, notify both users and avoid automatic duplicate credit. For two devices submitting distinct visit IDs, use overlapping intervals and shop/day matches as review signals. Legitimate repeat attempts remain separate.
10. Append manager decisions as new events. A BDM reply references the current action revision. Concurrent edits return both versions for resolution. The manager view refreshes after writes and polls while open. Escalation reminders use one job key per action and deadline revision. Acknowledgement and completion are separate events.

## Hosting and operations

1. Provision a staging domain, TLS and one Linux application host with a reverse proxy. Start with one web process and one worker using the same pinned container image and separate commands. Keep PostgreSQL/PostGIS on a private network with encrypted backups. Use a private storage bucket only when enabling photos. A static file host alone cannot run the review and synchronization APIs.
2. Build the client once, fingerprint assets, serve the shell and API from one origin, reserve the service worker scope for the app, and bypass the shared HTTP cache for authenticated data, links and photos. Keep an old shell compatible with the previous API revision until pending work drains. Test migrations against an offline client from the previous release.
3. Configure credentials through a host secret store. Provision named accounts and manager MFA. Use secure HttpOnly session cookies, CSRF protection, restrictive content policy, and server-side checks on every object and export. Bind temporary cover to effective dates. Prevent self-approval. Limit the public retailer route to a single scoped action. [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
4. Keep the database, admin and object store private to authorized operators. Redact phone numbers, precise points, receipt identifiers and link tokens from logs. Mask contacts by default. Send data to approved adapters only after business approval. Limit route requests to the necessary coordinates. A directions link should disclose that opening it shares the destination with the chosen provider.
5. Capture location only on visit actions. Record consent for photos and messaging. Limit image dimensions and file size, validate actual content, re-encode allowed images, strip metadata, store under random keys and expire temporary download links. Draft retention for sign-off is 30 days for resolved photos and raw location samples, retaining a non-sensitive decision record. Hold disputed cases until resolution and document backup expiry. [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
6. Run migrations, load the approved snapshot and assign roles. Configure daily planning refresh, overdue scans, job retries and retention jobs in India time. Serve health and readiness probes. Alert on stale imports, unsuccessful backups, slow or failing sync, unresolved disputes, failed deliveries and queue age. Monitor last contact per device. An offline device's unseen queue length is unknown.
7. Test backup restore into isolated staging. Before rollout take a recovery snapshot and publish a versioned build. Use backward-compatible schema changes, feature switches for routing and merchant messaging, and rollback to the previous compatible image on a failed smoke test. Reconcile pending operations before any database recovery. Keep a manual visit export and reconciliation procedure for prolonged outages.

## Atomic delivery plan

Each row should produce a reviewable change. Dependencies are step numbers. Keep the feature behind a pilot flag until its check passes.

| Step | Requires | Change | Acceptance check |
|---|---|---|---|
| 01 | — | Agree on billing completeness, currency, quiet definition, trading restrictions and owners | Finance and sales can explain one missing month and one Hold account |
| 02 | 01 | Create HTTPS staging, private database and an application health endpoint | Phone opens staging and the readiness check detects a stopped database |
| 03 | 02 | Add users, BDM links and scoped manager roles | BDM002 cannot fetch a Karur outlet by changing a URL |
| 04 | 03 | Stage files with per-row errors and batch fingerprints | Duplicate upload produces the same batch and malformed dates identify rows |
| 05 | 04 | Normalize BDMs, towns, dates, contacts, statuses and credit terms | All 820 codes map once to 12 proposed territories and unresolved data stays visible |
| 06 | 05 | Import monthly billing and mark explicit zero versus missing | July reconciles to 285 rows, 279 positives and 3,696 units |
| 07 | 05 | Import legacy reports and overlap detection | 5,904 reports, 819 codes and 1,354 overlap pairs. No legacy record earns live proof |
| 08 | 05 | Add shop identity, duplicate review, pin correction and card revocation | Madurai pairs require an explicit identity decision. A revoked card cannot silently pass |
| 09 | 06, 07 | Add a manual weekly plan and outlet card with month comparisons | OA0242 shows 45 → 30 units and the last log on 15 July |
| 10 | 09 | Save a server-backed conversation with a typed outcome and a promise | A closed shop skips sales prompts and a promise generates one task |
| 11 | 10 | Add the manager inbox, review decision and BDM acknowledgement | Return a visit, append a correction and verify both histories |
| 12 | 11 | Add authenticated field packs and offline shell | After preload, airplane mode and reload show the same beat and no other rep's records |
| 13 | 12 | Add IndexedDB drafts, local receipts and persistent outbox | Force-close after Finish and recover the pending visit on restart |
| 14 | 13 | Add transaction deduplication, ordered changes and conflict recovery | Disconnect after server commit, retry twice and find one visit, one task and one receipt |
| 15 | 14 | Add versioned templates for all four types and commercial drafts | Five prompts maximum. No invoice balance inferred. A retry cannot duplicate an order draft |
| 16 | 08, 14 | Add location timeout, spatial candidates and the QR decoder | Test three co-located shops with all nine selected-shop/card combinations and with GPS off |
| 17 | 16 | Add consented exception upload and reviewer decisions | Failed upload leaves the visit visible. An accepted exception retains original evidence |
| 18 | 11, 16 | Add optional retailer confirmation behind a provider switch | Shared contact routes to review. Expired, reused or revised recap links cannot confirm |
| 19 | 06, 07 | Implement score snapshots and explainable reason strings | Reproduce OA0242 at 82.54 and all 12 first-review codes for this snapshot |
| 20 | 09, 19 | Add weekly commitments, recovery allocation and long-wait list | With 20 flexible places, propose 4 recovery and 2 long-wait when available |
| 21 | 20 | Add route matrix adapter and manual fallback | Missing pin, unreachable pair and provider outage yield visible unscheduled work |
| 22 | 21 | Add solver, constrained reorder, time limit and explanation of skipped work | Check windows and breaks. An impossible fixed pair requires a decision. Exact small routes bound heuristic quality |
| 23 | 14, 20 | Add two-way revision changes, cover and conflict handling | Reassign an offline rep's active stop and preserve both accounts of the event |
| 24 | 15, 17, 19, 23 | Add coverage, priority, support and reconciliation views with drill-down | Legacy July shows 737 reached and 31 positive missed. Two visits to one shop count once for shop coverage |
| 25 | 24 | Exercise device restrictions, session expiry, denial, quota failure, upgrades and restore | Test current Android Chrome and iPhone Safari in browser and installed modes. Every failed save has a visible resolution |
| 26 | 25 | Run the two-territory pilot with optional features disabled until tested | Apply the [pilot gates](../README.md#pilot-and-release-decision), review exceptions and decide expansion territory by territory |

### Reporting invariants

- Freeze the eligible outlet set, assignments, score version and initial beat at period start. Report later additions and removals explicitly. Preserve both account-level billing analysis and distinct physical-shop coverage after identity resolution.
- Count unique completed planned stop IDs over frozen planned IDs. Display attempted, conversation, operationally accepted, merchant-confirmed and disputed as distinct filters. An attempt can close a scheduling slot without satisfying a conversation target.
- Compute recovery as eligible recent stops with positive next-month billing divided by all eligible recent stops at baseline. Split reached and unreached cohorts descriptively. Suppress rates with zero denominators and show missing extracts as incomplete.
- For every total expose its source rows, definition, date range and refresh time. Sum reported amounts, reconciled amounts and unresolved differences independently. Never sum a draft and its accepted successor as two orders.
- Store all timestamps in UTC. Calculate local-day boundaries in Asia/Kolkata before filtering. Show event time and receipt time separately. Late sync updates the event-date report with a revision note.

## Verification boundary

The included script reproduces source counts, spatial ambiguity, regional rank lists, two historical selection comparisons and the small exact route benchmark using the supplied files. Its scope is the fixed August snapshot. The production eligibility policy, merchant enrolment, spatial confidence thresholds, solver, browser sync and deployment steps above are design and acceptance criteria. They require implementation and field validation.
