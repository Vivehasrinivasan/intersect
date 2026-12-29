# Intersect

Intersect helps a Tamil Nadu iPhone distributor decide which stores need attention, run useful visits, and follow through on what was agreed. It gives each field rep a phone-first workspace and gives the regional manager a dashboard and a shared queue for decisions.

Taking over the project? Start with the [engineering handoff](docs/handoff/README.md), [knowledge graph](docs/handoff/KNOWLEDGE_GRAPH.md) and [delivery plan](docs/handoff/PLAN.md).

See [How I used AI to build Intersect](AI-USAGE.md) for the tools used and the mistakes caught during testing.

## The original problem

The distributor had roughly 800 retail outlets on its books, around 290 buying in a typical month, and 12 reps covering their own territories. At each counter, a rep needs to review the shop's purchases, find out what's holding it back, agree on support, discuss collection and capture the next order. The checklist changes with the outlet type and stays at five prompts or fewer.

The business had a visit log, but the manager couldn't tell whether the right stores were getting attention, whether a visit became a conversation, or who was following up. In a place like Madurai, three shops can share a wall. A map pin may put the rep in the right building while leaving the actual shop uncertain. A loud signal in the visit count can also hide a quiet problem, such as a regular customer who stopped buying and received no follow-up.

| Term | Meaning here |
|---|---|
| BDM | Business Development Manager, the field rep who looks after the retailers in an assigned territory. |
| Outlet | A retail account identified by its outlet code. The counter is the actual storefront or branch the rep visits. |
| Territory and beat | The territory is the area a BDM covers. A beat is the planned list and order of stops for each day of the week. |
| Billing | What a shop bought from the distributor. The latest closed month is the latest complete period used for comparisons. |
| Coverage | How many distinct eligible outlets had a supported or manager-accepted conversation on the selected day. Historical reach from the old visit log is shown separately. |

## What we built

**The BDM plans, visits and records. The manager reviews, assigns and replies.** Both roles can see the next step as the work moves between them.

```mermaid
flowchart LR
    A[Imported outlet and billing data] --> B[BDM plans weekly beat]
    B --> C[Visit or attempt recorded on the device]
    C --> D[Visit syncs to the server]
    D --> E[Manager reviews evidence and open work]
    E --> F[Decision or new assignment]
    F --> G[BDM acknowledges and follows up]
    G --> E
```

### BDM workspace

1. Select a name at the local sign-in page. Open the weekly beat to see the proposed stops, why they were picked, and what needs to be adjusted for appointments, leave or travel.
2. Before a stop, open the outlet card for the billing comparison, previous visit, contact details, directions and outstanding work. Open the week's field pack while connected to prepare for weak reception.
3. At the shop, select the outlet, capture available location and scan its registered card when possible. Record an owner or staff conversation, an attempt such as a closed shop, or a remote follow-up. For a conversation, select the previous and current purchase dates and write what changed, then record the blocker, support, collection and next order.
4. Save the result and any promised next step. The device queues offline submissions and sends them when connected. Use **Sync status** to distinguish work still on the device from work the server received.
5. Open **Follow-ups → Manager inbox** to see assignments and replies, acknowledge a request, provide clarification, or confirm that the outlet received the promised follow-up. See the [BDM walkthrough](bdm/README.md).

**How the next outlet gets picked.** The backend ranks outlets within each BDM's territory. A shop gets up to 45 points for its percentile of latest closed-month billing value, up to 40 for its percentile of the shortfall from the previous three-month average, and up to 15 for time since the latest supported conversation or historical visit. The age term tops out at 30 days. The shortfall term requires enough closed billing history. Ties use shortfall, latest billing and outlet code, in that order. The separate terms give the rep a reason to protect current sales, investigate a decline, or revisit a shop that hasn't had attention.

The proposed beat uses eligible, mapped outlets, with six stops per day by default, and targets roughly one fifth of slots for recovery outlets when available. New proposals account for temporary cover slots. The route keeps the first priority stop fixed and tests whether reversing sections reduces straight-line travel distance. The rep can change the plan when traffic, opening hours or appointments make a different order practical. The score depends on complete exports and accurate assignments. Missing pins, shared pins and restricted accounts need separate attention, and straight-line distance can mislead near rivers or indirect roads. [Implemented ranking and route code](bdm/backend/src/modules/planning/service.py)

**How two shops next door are handled.** Each enrolled outlet has its own QR card. The server checks the exact outlet match, the freshness and accuracy of the browser's location sample, and whether other counters are close enough to make the location ambiguous. Automatic support requires a matched card, a location sample taken within 30 seconds of the start, reported accuracy of 30 metres or better, and a distance plus reported accuracy within 50 metres of the pin, with no ambiguity. A registered card belonging to another shop sends the submission back for correction. If the counters share a pin, GPS is weak, or evidence is missing, the rep records a reason and the manager can review the conversation. A card can be copied and a location has uncertainty. Independent merchant confirmation is a future integration. [Implemented evidence checks](bdm/backend/src/modules/visits/service.py)

### Manager workspace

| View | What it helps the manager do |
|---|---|
| **Needs action** | Work through disputes, overdue tasks and evidence reviews. Assign a missed biller or a declining account to a BDM with a due date. |
| **Daily beats** | Compare planned stops with edits, skips, attempts and conversations. See which BDM actually visited and arrange one-day cover if needed. |
| **Coverage** | See distinct outlets reached through supported or accepted conversations. Compare with the eligible outlet list and drill down to missed outlets. |
| **Visits** | Open a submission to read the visit report, including the BDM's purchase comparison dates and notes. Review weak or conflicting evidence, adjacent counters, overlapping times and late uploads. Accept an exception with a reason, request clarification or leave the case unresolved. |
| **Commercial** | Review requested orders and reported or promised collections. Record decisions and external references when the order or ledger is handled. |
| **Needs action → Temporary cover** | Review dated multi-outlet requests, compare nearby BDMs and their weekly beats, then assign or transfer individual outlets or groups. |
| **Monthly summary** | Review each visit, including repeat visits and cover visits, and see which cover outlets were assigned or completed during the selected month. |

From **My beat**, a BDM uses **Request cover** to select outlets, a date and a reason. Approved outlets appear under **Outlets → Temporary** for the covering BDM after sync. The requester sees the decision and covering BDMs under **Cover → My requests**. The permanent owner stays in the outlet master, and each visit keeps the BDM who recorded it. An owner or staff conversation locks that outlet against later transfer.

After **Sync status → Sync now**, a BDM can share a one-time approximate location for cover planning. Managers see an estimated straight-line distance and the location's age when both a recent location and an outlet pin are available. The manager can assign by territory and workload when distance is unavailable. Location permission and upload are separate from visit sync.

Both workspaces use the same territory ranking logic. The manager's dashboard uses distinct outlet codes for coverage so repeat submissions cannot inflate the tally. It freezes today's eligible cohort at first view and labels older dates estimated when no cohort was saved. Evidence flags are review leads. A stable hash selects roughly 5% of ordinary supported visits for spot checks. The dashboard shows when each BDM last requested a field pack. Work queued offline becomes visible after sync. [Manager walkthrough and reporting definitions](manager/README.md)

### Technology and data flow

| Part | Technology and purpose |
|---|---|
| BDM site | React, TypeScript and Vite for the mobile-first UI. A service worker and IndexedDB cache one downloaded week and hold drafts and pending work. First sign-in needs a connection. |
| Manager site | React, TypeScript and Vite for the dashboard. Periodic API refresh shows new synced visits and replies. |
| Backend | FastAPI validates requests, builds beats, checks visit evidence and reads or writes data through SQLAlchemy. The apps keep their own entry points and share field data models and ranking rules. |
| PostgreSQL on Neon | `bdm` stores reps, outlets, billing, plans and submitted field events. `manager` stores work threads, coverage cohorts and field refresh timestamps. Both backends use the manager database to share decisions and replies. |
| Retry and review | Each submission has a stable ID so a retry can return the same receipt. Each manager update records a revision. A stale revision asks the user to read the latest change before resubmitting. |

The initial import reads `outlets.csv` for the outlet master, `billing-monthly.csv` for purchases, `visit-log.csv` for historical reports and `bdms.csv` for territory assignments. Ranking works from the imported records and dates. The counts in the analysis below describe the supplied synthetic snapshot.

## Run both apps on Windows

**Prerequisites** are Python 3.12 on `PATH` or available via `py -3.12`, Node.js 22.12+ (or 20.19+ in the 20.x line) with npm, two Neon PostgreSQL connections, and internet for the first install and database access. Keep the BDM and manager folders together. For a new install, keep all four CSVs in the root, or set `CSV_DIRECTORY` in the BDM `.env` to the complete source directory.

1. Double-click [initial_intersect.cmd](initial_intersect.cmd)(in antigravity right click and press run). It creates missing backend `.env` files and gives each new file its own session secret. It creates a `.venv` in each backend, installs the Python and npm dependencies, and builds both frontends. Existing `.env` files are kept as configured.
2. If asked for database settings, enter the connection URIs in the two private files below and run **initial_intersect.cmd** again. Keep the values in the backend files. The manager may use the BDM connection through the sibling file or a read-only `BDM_DATABASE_URL` for the same Neon `bdm` database. The BDM defaults to the sibling manager connection for the shared work queue.

   | File | Required field |
   |---|---|
   | `bdm/backend/.env` | `DATABASE_URL` for the database named `bdm` |
   | `manager/backend/.env` | `DATABASE_URL` for the database named `manager` |

3. Setup imports the CSV snapshot into an empty `bdm` database, preserves existing imported records, and starts the two sites. The manager launcher creates its missing tables. Both sites open in the browser. Keep the console open while using them.
4. On subsequent runs, double-click [start_intersect.cmd](start_intersect.cmd). It starts BDM first, waits for it to serve the website, then starts Manager. If both are already running, it reopens their pages. Press **Ctrl+C** in the launcher console to stop the sites it started. Run the initial launcher again after source or dependency changes to rebuild.

| Workspace | Local URL | Sign-in |
|---|---|---|
| BDM | [http://127.0.0.1:8078](http://127.0.0.1:8078) | Choose an imported BDM name. |
| Manager | [http://127.0.0.1:8079](http://127.0.0.1:8079) | Click **Open as Regional Manager**. |

The Windows launchers bind to this laptop. Use the per-app hosting instructions to configure HTTPS and credentials for access from other devices. The first install time depends on package downloads and Neon connectivity. To refresh a populated BDM database later, use the explicit import command in the [BDM README](bdm/README.md). If a port is in use, stop the service holding it or reopen the Intersect site already running there.

## What success looks like

Start with a missed or declining outlet, record a conversation with a blocker and a dated promise, then sync it. The manager should see the visit and promise, resolve the evidence or request clarification, and send a decision. The BDM should receive the decision and be able to confirm what the store was told. Both should see the original entry and the follow-up history. Repeat the test with the BDM offline during capture and with two outlets sharing a location.

For the pilot, use Madurai to test neighboring shops and Karur to test missed coverage. Measure how many priority shops received a conversation, how many promises were resolved on time, and how many previously quiet outlets billed again in a complete month. Keep reported collections and order requests visible until a person reconciles them. Independent merchant confirmation, live road routing, and order and finance integrations are future steps. The expected result is a clearer plan for the BDM and enough evidence for the manager to act on missed outlets, weak visit evidence and unresolved promises.

The sections below preserve the original analysis and pilot proposal. The planning snapshot is **1 August 2026, India time**. Use the workspace guides above for current behavior. See also the [original engineering plan](docs/README.md), [architecture diagram](docs/architecture.html) and [Vercel plan](vercel%20readme/README.md).

## Why change the visit log?

In July, reps recorded **1,957 visits to 737 outlet codes**. Yet **31 of 279 outlets with positive July billing had no July log**. Another 834 logs went to codes without any positive billing in six months. Some could be legitimate recovery or onboarding work. The log cannot tell management how those conversations ended.

Across May–July, 910 entries mention a closed shop or unavailable owner. There are 1,354 overlapping pairs of timed visits for the same rep on the same day, counting only records with both start and duration. An unusually busy period can contribute many pairs. These are review signals. Missing details, data entry errors, territory cover and overlapping entries require different responses.

The first release should answer three separate questions for each visit.

1. **Which counter?** Record the selected outlet code, its confirmed physical shop, the location quality and any shop-specific evidence.
2. **What happened?** Record an attempt, a conversation or a remote follow-up. Show whether the retailer confirmed or disputed the recap.
3. **What happens next?** Give every promised action an owner, a date and a visible resolution. Link later orders and collections to their source records when available.

## Read the data before planning

Run from the folder containing the CSVs with Python 3.10+ and the standard library. The script reads locally, prints aggregates and outlet codes, and makes no network calls. Use an exact territory name from the table.

```powershell
python analyse.py
python analyse.py --territory Madurai
python analyse.py --territory Karur
```

### Billing and activity

The export has 2,142 unique outlet-month rows for 492 codes. A positive row has both units and value above zero. All 41 explicit zero rows have zero for both fields. Display absent months separately from explicit zeroes. Values below are in the source's units. Confirm currency and whether these are gross or net before displaying a currency symbol.

| Month in 2026 | Rows | Positive outlets | Units | Value |
|---|---:|---:|---:|---:|
| February | 466 | 457 | 4,171 | 352,684,000 |
| March | 421 | 413 | 3,794 | 334,998,000 |
| April | 362 | 356 | 4,155 | 358,577,000 |
| May | 322 | 314 | 3,605 | 309,856,000 |
| June | 286 | 282 | 3,540 | 311,511,000 |
| July | 285 | 279 | 3,696 | 332,743,000 |

From June to July the number of billing outlets fell by three while units rose by 156. A manager needs both breadth and volume. Monthly invoices measure what outlets purchased from the distributor. Retail sell-through, inventory, receivables, payments and order status need separate sources.

For this analysis assume the export covers all invoicing for each closed month. Under that assumption an absent row contributes zero to the ranking calculation. Keep its absence visible. If the source team cannot confirm completeness, suspend stop alerts for affected periods, keep the last complete snapshot and show the reporting gap.

| Mutually exclusive group | Codes | July logs | First action |
|---|---:|---:|---|
| Positive in July | 279 | 622 | Protect volume, look for declines and ask about replenishment |
| Positive in April–June, none in July | 90 | 209 | Confirm the reason, test a recovery offer and set a date |
| Positive only in February–March | 123 | 292 | Call first, schedule a visit when there is an opportunity |
| No positive month in the export | 328 | 834 | Check identity and trading status, then qualify demand |

A single missed month is a prompt to investigate. It may reflect an irregular order cycle. Use “quiet for two months” only after two consecutive complete months without positive billing and an earlier positive month. Keep the 328 codes with no history in a separate group.

### Territory workload

Map town spelling variants to the 12 BDM territories. Count visits against the outlet's inferred territory, including visits by a covering rep. “Reached” means a distinct code with any July log. “Missed” means a positive July biller with no July log. “Recent stop” uses the definition above. “First review” is the top raw score before restrictions, missing pins, commitments and weekly recovery slots.

| Territory | BDM | Codes | July positive | Recent stop | No pin | July logs | Reached | Missed | First review |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| Chennai | BDM001 | 61 | 21 | 9 | 6 | 160 | 57 | 2 | OA0736 |
| Madurai | BDM002 | 67 | 20 | 8 | 12 | 159 | 59 | 2 | OA0242 |
| Karur | BDM003 | 81 | 30 | 13 | 13 | 162 | 67 | 6 | OA0277 |
| Tirupur | BDM004 | 55 | 24 | 5 | 6 | 174 | 54 | 1 | OA0681 |
| Vellore | BDM005 | 80 | 31 | 12 | 8 | 149 | 67 | 5 | OA0043 |
| Thanjavur | BDM006 | 51 | 13 | 6 | 5 | 180 | 51 | 0 | OA0536 |
| Dindigul | BDM007 | 64 | 18 | 5 | 9 | 126 | 59 | 1 | OA0117 |
| Coimbatore | BDM008 | 85 | 27 | 8 | 13 | 184 | 74 | 3 | OA0519 |
| Trichy | BDM009 | 73 | 23 | 8 | 8 | 166 | 65 | 2 | OA0595 |
| Tirunelveli | BDM010 | 66 | 15 | 8 | 9 | 181 | 62 | 2 | OA0520 |
| Erode | BDM011 | 70 | 24 | 5 | 9 | 167 | 62 | 3 | OA0274 |
| Salem | BDM012 | 67 | 33 | 3 | 10 | 149 | 60 | 4 | OA0008 |

Karur missed 6 of 30 July billers (20%). Vellore missed 5 of 31 (16.1%). Thanjavur recorded visits to all 51 codes. Start the review with missed customers, unresolved promises and available field hours. A raw log count rewards repeat attempts and favors dense territories. Allow the manager to assign temporary cover with dates and a reason. Keep the original owner and actual visitor visible.

## The BDM's week in the original pilot proposal

### Plan and prepare

1. Sign in online on a registered phone. Confirm the territory, available days, shift start and finish, breaks and start/end locations. Download the week's list. Show the last successful sync, billing period and pending upload count.
2. Open **My beat**. Show fixed commitments first, then proposed stops grouped by day. Each card gives a reason in ordinary language, the last outcome, any open promise, the expected visit length and the travel estimate or “travel unknown”.
3. Open a card to see six months of units and value, the last two complete months side by side, the previous blocker, contact availability and collection status. Show “balance unavailable” until a ledger exists. A credit term such as 30 days cannot establish an amount due.
4. Call to check owner availability when needed. Pin an appointment, move a flexible stop, add an unscheduled assigned outlet or ask for cover. A change previews the displaced shops and time impact. Save a reason for deferring a commitment. Managers receive conflicts and requests.
5. Publish the agreed beat revision to the device. Confirm that it opens in airplane mode. The **Today** screen shows the next stop, Navigate, Call, Start visit, Skip with reason and Sync. Hide unavailable actions and explain missing data.

### At the counter

1. Check the shop name, code, branch and landmark. Select the shop manually or scan the counter card. A scan for a different outlet pauses the visit and offers a deliberate switch. Keep the original planned stop open.
2. Tap **Start visit**. Ask for a location sample once. Let the rep start taking notes immediately. Show “near shop”, “several shops nearby”, “outside expected area” or “location unavailable” with a next action.
3. Select **spoke to owner**, **spoke to staff**, **closed**, **contact unavailable** or **wrong address**. A failed attempt asks for a reason and retry date, skips the conversation form and preserves any open promises. A call is saved as a call.
4. For conversations, show one short screen using the assigned template below. Pre-fill the comparison. Let the BDM use taps for common reasons and dictate a short note using the phone keyboard. Persist each answer locally.
5. Read the recap to the retailer. Capture a shop-specific response when available. The BDM can finish even if the merchant declines. Record whether they agreed, disputed, declined or could not respond.
6. Tap **Finish**. Show the saved outcome, assigned next steps and an explicit local or server receipt. Offer the next stop. If evidence needs review, explain what is missing and keep the original record available.

### Four conversation templates

Each row is a complete five-prompt template. The examples are proposed conversation topics to validate with the sales team. Multi-Yard's operating model needs field confirmation. Identity and sync run outside the conversation. Each prompt allows an honest “unknown” or “not applicable” where appropriate.

| Type and count | 1 · Review | 2 · Diagnose | 3 · Agree support | 4 · Collection | 5 · Order |
|---|---|---|---|---|---|
| General Trade · 444 | What changed in units since last month? | What stopped the last sale? | Which offer or training would help, and by when? | Was a payment made or promised? | Which models and quantities, or when to retry? |
| Mobile Specialist · 222 | How did purchases change? | Which model or variant was unavailable? | What stock or demo support is needed, and when? | What was paid or deferred? | Which variants should we replenish? |
| Premium Reseller · 111 | How did unit and value trends differ? | What affected premium conversions or display? | Which demo or display issue will we resolve, and when? | What payment or dispute should we record? | What is the next model mix and quantity? |
| Multi-Yard · 43 | Which branch does this comparison cover? | Is stock in the wrong branch? | Who will coordinate transfer or supply, and by when? | Which branch or central team handles payment? | Which location should receive each requested item? |

If billing stopped, replace the first prompt with “What changed since the last order?” If history is absent, ask whether the shop trades in iPhones and when it may start. Use the existing fields for follow-up. A promise needs one owner and due date. “No order” needs a reason. A reported payment needs amount and reference when available, or a pending reconciliation flag. A request for stock becomes an order draft until accepted by the ordering system.

### A Madurai example

**OA0242 · Mobile World Electronics · General Trade** leads Madurai's initial list. June had 45 units and July had 30, a fall of 15 units. July value was 2,820,000 versus an April–June monthly mean of 3,244,000. The last reported visit was 15 July. The first prompt should ask what changed.

Suppose the owner says a requested variant was unavailable. The BDM records the variant, creates a stock check for the manager due tomorrow and agrees to call back Friday. The manager confirms a supply date or proposes an alternative. The BDM sees the reply in **My promises**, updates the retailer and marks the callback complete. The next visit opens with that result. This conversation is an example, the figures come from the CSVs.

## How to distinguish adjacent shops

**Use the outlet's identity at the counter and retain location as supporting evidence.** The master has 108 missing coordinate pairs and 20 pairs of codes sharing an exact pin. In Madurai, OA0099 and OA0818 have the same trimmed name and coordinates. OA0169 and OA0812 share a pin and a normalized phone, yet OA0812 shows 48 July units and OA0169 has no billing rows. A shared pin could indicate duplicated master records, two branches, or a building centroid. The files alone cannot establish which explanation is correct.

### Enrol each shop once

1. Send same-pin, shared-contact, confusing-name and missing-pin cases to a manager. Confirm the invoice account, storefront, branch or unit, landmark and an authorized retailer contact through a trusted business record or site inspection.
2. Map the billing code to a physical shop. Preserve separate accounts where appropriate. Link duplicates only after review, keeping the old codes and transaction history. For three shops sharing a wall, issue three distinct physical shop IDs.
3. Place a different revocable QR card inside each confirmed counter. Encode a random card identifier and version. Print the human-readable shop name and short code underneath. Test scanning at each shop, including scanning the neighbor's card.
4. Register an independent retailer contact for each shop that wants to confirm recaps. A number in a CSV is a lead for enrolment. Of 820 contacts, 89 fail a basic format check and 12 normalized numbers occur twice. That leaves 707 unique plausible numbers before ownership checks.

### Decide what the evidence supports

| Situation | What the BDM does | What the manager sees |
|---|---|---|
| Correct card, fresh location near a single confirmed shop | Scan and complete the recap | Shop card matched and proximity supported. Merchant response shown separately |
| Adjacent counters or identical pins | Scan the exact card, then request confirmation from the enrolled merchant on their own device | Shared location, card result and independent response. A mismatch stays unresolved |
| Weak or absent GPS with internet | Scan, request the merchant's recap response and record a location exception | Retailer response may confirm the conversation. Physical presence remains uncertain |
| Offline with a card | Save card ID, attempt time, available sample and recap. Check the cached mapping provisionally | Pending until server validation. Later confirmation carries its actual time |
| No card, no network or merchant unavailable | Save the reason, landmark and optional consented storefront photo. Request review or a callback | Attempt or self-report with a review owner. Merchant refusal alone carries no penalty |
| Wrong card, disputed recap, implausible time or conflicting account | Resolve a genuine selection error before submitting, otherwise preserve the conflicting evidence | Review queue with both accounts, timestamps, reason and correction history |

A static QR can be copied. A merchant can respond remotely. A plausible location can be inaccurate. Preserve the source of every signal. Reserve “merchant confirmed” for a response attributable to the retailer. A manager may accept an exception for operations, while the underlying evidence remains visible. See the [precise decision rules and alternatives](docs/README.md#visit-evidence).

## What the manager sees and does

The landing page is **Needs action**, scoped by date, territory, BDM and outlet type. Each number opens its contributing outlets. Show data freshness and reps with stale sync beside today's totals. A manager cannot see unsynced events.

| View | Definition and drill-down | Action sent back to the BDM |
|---|---|---|
| Today's beat | Frozen planned stops, later additions, submitted attempts, conversations, skipped and outstanding stops. Compare by stop ID | Approve a swap, propose a new date or assign cover. Require acknowledgement |
| Coverage | Distinct shops with conversations / eligible shops in the frozen cohort. Show attempts, merchant-confirmed subset, reviewed exceptions and historical reported coverage separately | Assign a missed biller, set a deadline or accept a deferral |
| Priority gaps | Due commitments without a feasible slot, declining value, recent stops, oldest unserved and unmapped outlets. Include absolute amounts and denominators | Change capacity, assign a call, request address correction or schedule a field visit |
| Evidence review | Mismatched shop, weak fix, missing pin, duplicate contact, overlapping times, late sync or retailer dispute. Compare planned shop with submitted evidence | Accept with reason, return for clarification, mark unresolved or request master correction |
| Support and promises | Blockers by reason, owner, due date and age. Open the last agreed action before assigning more work | Confirm supply, offer a scheme, reassign with reason, request an update or close with evidence |
| Commercial outcomes | Order requests versus accepted orders, reported versus reconciled collections, recent stops that bill again next complete month | Ask for a reference, resolve a dispute or reopen an incorrectly closed item |

Use one threaded history per action. Show **requested → acknowledged → in progress → resolved → confirmed** with return, reopen and cancellation reasons. A manager cannot change a rep's original statement. A rep can append a correction or dispute a decision. Escalate overdue items to the responsible manager at the start of the next working day. If there is no response, keep the item visible in both inboxes.

For the pilot, review all disputes and wrong-shop cases first, then a rotating 5% sample of ordinary submissions by territory. Batch repeated pin issues under one master correction while retaining individual visits. Measure queue age and review minutes. Adjust sampling and staffing when cases build up.

## Pilot and release decision

1. **Prepare.** Confirm territory aliases, billing completeness, shop identities, activity policy for Hold and Inactive, devices, visit windows and the four templates. Enrol both Madurai pairs before testing adjacent counters. Use controlled test contacts and simulated payments.
2. **Observe one working week.** Measure actual travel, time to capture a visit, current follow-up completion, missed commitments and the number of cases a manager can resolve. Record the actual field work separately from historical logs.
3. **Run two weeks in Madurai and Karur.** Try neighboring shops, a missing pin, a merchant without a phone, a full offline morning and an urgent mid-day reassignment. Compare proposed beats with actual routes and explain every override.
4. **Apply release gates.** Require zero silent loss or duplicate posting in scripted reconnect tests, zero wrong-card auto-acceptances, and every promised action visible to both roles after sync. Provisional usability targets are a median of at most 60 seconds of data entry outside conversation time and 90% of exceptions reviewed by the next working day. Tune after observing the baseline.
5. **Evaluate after a full billing cycle.** Compare missed positive billers, recovery reach, the share of eligible recent stops billing again, actual travel per conversation and overdue promises. Keep the start-of-month denominator fixed. Track disputed visits, denied permissions and missing-pin coverage by territory. A two-territory pilot gives operational feedback. Estimate sales impact later with randomized or staggered rollout and comparable controls.

A first release is ready when a BDM can complete an offline day, reconcile the queue, receive a manager decision and return to a shop with the previous promise visible. Live accounting, automatic payments, continuous location tracking and a merchant app are outside that release.
