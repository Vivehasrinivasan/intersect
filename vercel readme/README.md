# Tamil Nadu field visits on Vercel

**Build a phone-first website that helps a BDM decide where to go, run a short conversation and keep the promise made at the counter.** Give managers a shared queue where they can resolve the issues a BDM cannot fix alone. Start with Madurai for outlet identity and Karur for missed coverage.

**Delivery target** — give the client a single HTTPS link. On a laptop with a current browser, they should be able to open a prepared demo, submit a visit, review it as a manager and see the reply in under 15 minutes. The server build installs dependencies. The client needs an internet connection for first use and a sign-in for private data.

This folder specifies a proposed release. The website, live accounts, infrastructure and timed client trial are pending. The four synthetic CSVs show one example business snapshot, dated **1 August 2026 in India**. Each future import will carry its own reporting period, eligibility rules and assignment history.

| For this decision | Open |
|---|---|
| What the BDM and manager do, what counts as evidence, what to pilot | This README |
| How to score outlets, schedule a beat, sync offline records, deploy and test each module | [Engineering build plan](docs/README.md) |
| Where the website stores data and how decisions come back | [Architecture diagram](docs/architecture.html) · open the HTML in a browser |
| How to reproduce the original snapshot or inspect one example territory | [Original snapshot script](../analyse.py) |

## What the client receives

One stable production URL opens the field app or manager dashboard according to the signed-in role. Pinning the app to a phone or desktop is optional. A separate demo environment uses synthetic data and disables outgoing messages, live payments and orders. Give each demo a fresh workspace with two pre-provisioned test roles. Use two browser profiles to show the handoff without sharing session cookies. Production users can only open their assigned views.

### The 15-minute acceptance test

Run this from a clean laptop browser profile after the release owner has prepared the hosted environment. Start a timer at the first click. The times are budgets to test.

| Elapsed time | Client action | Evidence of success |
|---|---|---|
| 0–2 min | Open the link, sign in as a BDM and choose a suggested outlet | Beat, reason, data date and last sync appear without a local install |
| 2–5 min | Open the comparison, download the field pack and start a visit | The page reports offline readiness. Denying location or camera gives a usable exception path |
| 5–8 min | Disconnect the BDM browser, save a conversation with one promise, reload and reconnect | A saved-on-device receipt survives reload and becomes a single server receipt |
| 8–11 min | Open the same URL in the manager profile, review the exception and reply with a due date | The manager sees one visit and one task, with the original evidence retained |
| 11–13 min | Return to the BDM profile, acknowledge the response and reopen the outlet | Both roles see the same action history after refresh |
| 13–15 min | Confirm coverage, record elapsed time and any errors | Report the trial result and the slowest step |

Use the stable hosted origin for repeat visits so that saved offline work remains accessible. If first use fails, show the current network, login or server-readiness issue with Retry. The release owner provisions the database, deploys the app, imports data and tests permissions **before** sharing the link. A first-time cloud setup has a separate timeline. See [release steps](docs/README.md#hosting-and-operations).

## What changes for a different distributor or month?

- **Dates and areas** come from approved reporting periods, assignment records and configurable town aliases. New outlets, territories and extra BDMs enter the same planning flow. An incomplete period cannot trigger a false “stopped billing” alert.
- **Who needs attention** depends on recent value, decline, time since supported contact and outstanding promises. Show the numbers behind a suggestion. Use local ranks where there is enough history and pooled ranks for sparse groups.
- **How many visits fit** depends on the rep's actual availability, shop windows and travel time. Protect fixed promises first. Count recovery shops already in the proposed list before substituting more. Give managers visibility into each displaced stop and any unfulfilled target.
- **How well this works** needs separate measures for customer coverage, confirmed conversations, commercial outcomes and travel. In a July replay with six review places per territory, the recovery rule included 12 recent stops compared with one under the raw score. The accounts selected had lower subsequent invoice value. Review the [comparison and trade-offs](docs/README.md#recovery-allocation-replay) before adopting the default.

## Why change the visit log?

In July, reps recorded **1,957 visits to 737 outlet codes**. Yet **31 of 279 outlets with positive July billing had no July log**. Another 834 logs went to codes without any positive billing in six months. Some could be legitimate recovery or onboarding work. The log cannot tell management how those conversations ended.

Across May–July, 910 entries mention a closed shop or unavailable owner. There are 1,354 overlapping pairs of timed visits for the same rep on the same day, counting only records with both start and duration. An unusually busy period can contribute many pairs. These are review signals. Missing details, data entry errors, territory cover and overlapping entries require different responses.

The first release should answer three separate questions for each visit.

1. **Which counter?** Record the selected outlet code, its confirmed physical shop, the location quality and any shop-specific evidence.
2. **What happened?** Record an attempt, a conversation or a remote follow-up. Show whether the retailer confirmed or disputed the recap.
3. **What happens next?** Give every promised action an owner, a date and a visible resolution. Link later orders and collections to their source records when available.

## Read the data before planning

For an optional analyst check, run these commands from the parent folder containing the CSVs with Python 3.10+ and the standard library. The original script assumes this specific reporting window. The hosted design uses the [general import and ranking contract](docs/README.md#generalization-rules). The script reads locally, prints aggregates and outlet codes, and makes no network calls. Use an exact territory name from the table.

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

## The BDM's week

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

Each row is a complete five-prompt template. The examples are proposed conversation topics to validate with the sales team. Multi-Yard's operating model needs field confirmation. Store these as editable, versioned templates. An unmapped type gets the five basic review, blocker, support, collection and order prompts until a manager assigns a specialized form. Identity and sync run outside the conversation. Each prompt allows an honest “unknown” or “not applicable” where appropriate.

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
