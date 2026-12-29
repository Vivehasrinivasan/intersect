# Intersect

- **BDM** · [intersect-bdm.vercel.app](https://intersect-bdm.vercel.app)
- **Manager** · [intersect-manager.vercel.app](https://intersect-manager.vercel.app)

Intersect gives field reps a plan for the day, the history they need at each shop, and a place to track what they promised. The regional manager can see which outlets received a meaningful visit, review uncertain evidence, and send work back to the field with an owner and a due date.

[The business problem](#the-business-problem) · [BDM walkthrough](#bdm-walkthrough) · [Manager walkthrough](#manager-walkthrough) · [What shipped and what I left out](#what-shipped-and-what-i-left-out) · [Run locally](#run-locally)

## The business problem

An iPhone distributor in Tamil Nadu serves around 800 retail outlets. About 290 buy from the distributor in a typical month, and many have gone quiet. Twelve **Business Development Managers (BDMs)** each cover a **territory** and plan a weekly **beat**, the ordered list of shops to visit each day. At the counter, the BDM reviews purchases against the previous month, asks what is holding the shop back, agrees on support, discusses what is owed, and captures the next order. The business asked for a checklist that varies by outlet type and stays within five prompts because the rep is on the road.

The existing log records where a BDM says they went. It leaves the manager with three decisions to make.

| What the manager needs to know | What Intersect records or shows |
| --- | --- |
| Are the right shops getting attention? | A territory-ranked beat, missed billers, quiet accounts, and the difference between a planned stop and what happened. |
| Which counter did the BDM reach, and was there a conversation? | A shop-specific card check, location evidence where available, and distinct outcomes for a conversation, an attempt, and a call. In places like Madurai, neighboring counters can share a pin and still need individual review. |
| Did anyone act on what the retailer needed? | A dated action and a shared history of assignments, replies, evidence decisions, and follow-through. |

The BDM gets immediate value from the same information the manager needs. The beat suggests where to go, the outlet report brings up purchase history before the conversation, and the app remembers the next step through a loss of connectivity.

### The four source files

| File | Supplied synthetic data | How it is used |
| --- | --- | --- |
| [outlets.csv](csvs/outlets.csv) | 820 outlet records | Identifies each account, its outlet type, address, status and pin where present. |
| [billing-monthly.csv](csvs/billing-monthly.csv) | 2,142 outlet-month rows, February through July 2026 | Shows six months of purchases, feeds the priority score, and identifies billers missing from the old log. |
| [visit-log.csv](csvs/visit-log.csv) | 5,904 reported visits, May through July 2026 | Provides historical activity and a fallback for the last known visit. Historical reach is reported as log activity. |
| [bdms.csv](csvs/bdms.csv) | 12 BDMs and their territories | Assigns outlets and beats to the appropriate BDM. |

**What stood out.** In July, 1,957 log entries touched 737 outlet codes, yet **31 of 279 positive billers had no July log**. In Karur alone, 6 of 30 positive billers had no July log. Another 834 July entries concerned accounts with no positive billing in the six-month export. Some may be worthwhile recovery visits, which is why the result and next action matter. The outlet master also has 108 missing pins and 20 pairs of outlets that share a pin. These counts describe the supplied files.

Billing measures what an outlet bought from the distributor. The CSVs provide no authoritative retail sell-through, stock, or outstanding balances. A missing billing row can contribute zero to priority calculations for a confirmed closed period, while the data display distinguishes a missing row from an explicit zero. Configure the last complete month on a partial export.

## BDM walkthrough

### 1. Open the week and plan the beat

1. Sign in and open **My beat** while connected. Pick a date on the calendar. The app shows the proposed stops, their priority reasons, the next stop and the day's progress.
2. Open **Edit beat** to add or reorder stops, change the shift, record an appointment or leave a reason for a change. Nearby suggestions use the last mapped stop as an anchor and list eligible outlets within 10 km in priority order. With no mapped stop, the app can use the last mapped visit that day or show the territory priority list.
3. Save the revision. The manager can later compare the previous and revised stops by name and see why they changed.

**Why it helps.** A BDM can protect valuable accounts, investigate a decline, and plan recovery visits without building a route from a spreadsheet. The rep can still adjust for traffic, appointments, opening hours and local knowledge.

<details>
<summary>How the app picks and orders stops</summary>

- The score uses each BDM's territory as its comparison group. Latest closed-month billing value contributes up to **45 points**, the shortfall from the prior three-month average contributes up to **40**, and time since a supported conversation or the historical fallback contributes up to **15**. Positive billing and shortfalls are percentile-ranked within the territory. The age term reaches its cap at 30 days. A shortfall requires sufficient closed billing history.
- The suggested beat defaults to six stops a day and targets roughly 20% recovery stops where suitable outlets exist. It accounts for cover capacity. Automatic stops need a usable pin and must pass eligibility checks. Reasons such as **Restart billing**, **Below avg. value**, and **Replenishment** explain the ranking to the rep.
- The initial route keeps the highest-priority stop first and reverses segments when doing so shortens the open route in straight-line distance. This is a small route heuristic. Road travel times, opening hours, and local conditions can change the best order. The separate navigation tools help the BDM travel between stops.

[Planning implementation](bdm/backend/src/modules/planning/service.py)

</details>

### 2. Prepare for the visit and for poor connectivity

1. Open **Outlets** to search assigned stores and filter by priority or whether the shop has been visited this week. On-site attempts appear in that visited filter. **Temporary** shows the outlets assigned to the BDM for cover.
2. Open a shop to read six months of billing, previous visits and surveys, open work, contact information and directions when available. The full-screen six-month report lets the BDM review individual visits by month, including repeat visits.
3. Load the week's field pack while online. It is the device's saved copy of the week's plan and outlet information. If needed, download the day's map or a territory map pack under **Offline maps**. Use the saved map and a manual starting point if the device cannot find a reliable position.

**Why it helps.** The BDM can arrive knowing what changed and what was promised last time. A poor signal can interrupt navigation and data access, so the working week and maps can be prepared before leaving. A saved map helps the BDM find the storefront. The visit still goes through the shop-card and location checks.

### 3. Run a short conversation and record the outcome

1. Open the correct shop and start a visit. Enter the outlet number shown under the input or scan its registered card if the shop is enrolled. The app checks the code in the background and confirms when it shares the location with Manager. If the code is rejected, check the shown number or use the registered card. You can continue the survey while the check runs. If the device cannot capture a location, choose an exception reason and continue.
2. Choose the actual outcome. A closed shop or unavailable contact uses a shorter retry path. A remote call has its own outcome. An owner or staff conversation opens the outlet-specific checklist.
3. Review the purchase figures and choose the previous and current comparison dates. Enter the observed change in plain language. Record the blocker, agreed support, payment or promise, and next requested order. Give a promised action an owner and a due date, then record the retailer's response to the recap as observed by the BDM.
4. Save the visit. Billing figures drive numeric reports and priority. The BDM's text explains what happened and what to do next.

The templates cover the same five parts of the conversation, with prompts tailored to the counter.

| Outlet type | Purchase review | Blocker | Support | Collection | Next order |
| --- | --- | --- | --- | --- | --- |
| General Trade | Change in units | What held back the last sale | Offer or training | Payment outcome | Next order |
| Mobile Specialist | Change in purchases | Missing model or variant | Stock or demo support | Payment outcome | Variants to replenish |
| Premium Reseller | Change in units and value | Display or conversion issue | Demo or display support | Payment or dispute | Next model mix |
| Multi-Yard | Branch reviewed | Stock at the right branch | Transfer or supply plan | Branch payment outcome | Order and receiving location |

**Why it helps.** A manager can tell the difference between a door that was closed and a conversation that produced a commitment. The default is five core prompts. The current app also allows up to five optional custom questions, so the original hard limit of five questions total is still open if optional questions count toward it.

### 4. Save offline, sync and follow through

1. If connectivity drops, continue in the downloaded week. Wait for **Draft saved on this device** before closing a tab. Drafts and queued submissions stay in the same browser profile. Clearing browser data can erase them.
2. Resume the draft or reconnect to upload pending work. In **Sync status** and **Activity → Visit history**, check whether a submission is pending or has a server receipt. Retries reuse the same submission ID, which prevents posting the same visit twice.
3. Open **Activity → Follow-ups** for outlet commitments and manager messages. Acknowledge an assignment, reply with information, confirm completed work or reopen the specific survey when a revision is requested. A note explaining an update and the action itself stay on the same work thread.
4. To correct a submitted survey, request permission from the manager. When approved or returned for correction, reopen that report and resubmit the amended answers. The original visit and review history stay available.

**Why it helps.** A lost signal or closed tab need not make the BDM retype a visit. The receipt tells the BDM when the manager can see it. Grouping follow-ups by outlet makes it possible to find several open issues before the next call.

### 5. Ask for temporary cover

1. Choose **Request cover** from **My beat** or **Cover**. Select one or more outlets, a date, and a reason, then send the request while online.
2. The requester checks **Cover → My requests** for the decision, covering BDMs, and per-outlet completion. The covering BDM gets an assignment and can open the shop from **Outlets → Temporary**, with its billing, visit history, and directions available for the assignment.
3. A synced on-site conversation marks that outlet **Completed**. A closed-shop attempt or a call leaves it open. A locally saved conversation shows as pending until sync.

**Why it helps.** A shop can still get attention during leave or a change of plans. The permanent owner is preserved, the original BDM's proposed beat excludes the covered-away outlet in that calendar month, and the dated visit is credited to the BDM who actually made it.

## Manager walkthrough

| View | Steps | Why it helps |
| --- | --- | --- |
| **Needs action** | Filter by territory, BDM, outlet type or date. Open **Missed billers**, an evidence review, a promise, or an overdue item. Assign the next action with a due date and use **Waiting on BDM** to track returned work. | Directs attention to specific gaps instead of asking the manager to read every visit. Missed billers in the historical view come from the imported closed billing month. |
| **Daily beats** | Open **Live** for today's in-progress check-ins with a matching shop code, or pick a day and compare proposed, revised, skipped and attempted stops with submitted conversations. Open **Team refresh → Beat revisions** for previous and revised stops, time, and reason. | Shows which counter a BDM checked into, the quality of the location reading, and changes to the beat. |
| **Coverage** | Select a date and territory, then open the contributing outlets. Coverage counts distinct eligible outlets with a supported or manager-accepted conversation. Consult historical reach for the old log snapshot. | Stops repeated visits to the same shop from inflating coverage and keeps attempts and old self-reports out of the live conversation count. |
| **Visits** | Open a visit to review the purchase comparison dates and note, blocker, promise, reported payment, requested order and recap. Use **Check GPS evidence** for a location exception. | Shows what the BDM recorded and gives the manager an explicit review decision. Timing overlaps, late uploads and nearby counters are reasons to look closer. |
| **Survey duplicates** within **Needs action** | Compare multiple reports for an outlet in the current month and look for the matching same-day answers flag. Approve an edit request, return a survey for review, or remove an unwanted copy from active reports. Restore it if needed. | Keeps legitimate repeat visits while giving the manager a way to handle duplicate reports. Removal is a reversible archive and preserves the visit, evidence, and commercial history. |
| **Commercial** | Open a requested order or reported collection and record the decision or an external reference when available. | Makes commercial follow-through visible. Staff complete order placement and reconcile payments in their authoritative systems. |
| **Temporary cover** within **Needs action** | Open a request, compare candidate BDMs and their weekly beats, select one or several outlets, and assign them. Split a request among BDMs or transfer the remaining editable stops. | Gives the manager control over workload and retains completed stops with their actual visitor. Optional one-time location sharing after ordinary sync helps rank nearby candidates. Without a recent fix, review territory and workload. |
| **Monthly summary** | Select a month and filter by territory or visiting BDM. Open individual reports, including repeat and temporary-cover visits, and review cover progress. | Shows the month's outlet coverage and the individual reports behind it without attributing cover work to the permanent owner. |

### Compare a beat before and after an edit

1. The BDM reorders, adds, or removes a stop in **Edit beat**, then saves a reason for the change.
2. In Manager, open **Daily beats**, choose the relevant date, and expand **Team refresh → Beat revisions** on the BDM’s card. Each revision shows when it was saved in IST, the reason, and the previous and revised routes for the selected day. The stops appear by outlet name in visit order.
3. Compare the two lists to see which outlet moved, was added, or was removed. For example, if a shop opens late, a BDM can move it after the first stop and record the revised opening time in the reason.

### Live check-in from shop code to survey review

1. **BDM enters or scans the code.** The BDM uses the outlet number shown on the visit form or the registered counter card for an enrolled outlet. The app checks the code in the background and shares one recent device location when online. The form confirms when the reading is shared or explains why it could not be sent. The manager handles GPS accuracy as part of the evidence review.
2. **Manager checks the live reading.** Open **Daily beats → Live** for today and select the outlet to see the BDM, matched identifier, device coordinates, capture time, and reported accuracy. The list refreshes about every five seconds while open. Weak GPS, an out-of-range reading, or a missing outlet pin is labelled in this view.
3. **Manager compares the two points.** Select **Find diff** when the outlet has a saved pin. It shows straight-line distance and the estimated range after allowing for reported GPS accuracy. For example, a reading 65 m from the pin with ±30 m accuracy could be 35–95 m away. That range overlaps the 50 m boundary, so the manager sees **GPS uncertain**.
4. **BDM submits and the manager decides.** The live entry clears after the visit syncs or is discarded online and otherwise expires after 15 minutes. Open the submitted survey and select **Check GPS evidence** to review the recorded fix and decide whether to accept an exception, ask for clarification, or request a pin correction. An offline visit follows the normal saved-draft and sync flow.

### How the manager reviews neighboring shops and weak GPS

1. **Match the counter.** Each enrolled counter can have its own QR card. A mismatched card or shop code auto-cancels the submission with a visible receipt and no coverage credit. A missing card or ambiguous location allows a reason and review.
2. **Check the location quality.** Automatic support for an owner or staff conversation requires a matched card, a fix no more than 30 seconds from visit start, reported accuracy of 30 metres or better, and distance plus reported accuracy within 50 metres of the outlet pin. Neighboring counters that could match, shared pins, and a disputed recap prevent automatic support.
3. **Read the uncertainty.** In **Check GPS evidence**, compare the outlet pin, device fix, straight-line separation, capture time, and accuracy circle. The report explains when an old reading, missing pin, or missing fix prevents a reliable comparison.
4. **Decide what to do next.** The manager can accept an exception with a reason, return it for clarification, request a pin correction, or leave it unresolved. A static card can be copied and the recap is BDM-recorded. These signals support a review decision. Independent merchant confirmation remains outside the current build.

[Field evidence checks](bdm/backend/src/modules/visits/service.py) · [Manager evidence comparison](manager/backend/office/visits/evidence.py)

## How the two sites connect

```mermaid
flowchart LR
    CSV["Four source CSVs"] --> FDB[("Field database")]
    B["BDM web app"] --> I["Saved week and offline queue"]
    I -->|"Sync and receipts"| FA["Field API"]
    FA <--> FDB
    M["Manager web app"] --> MA["Manager API"]
    FDB -->|"Submitted field records"| MA
    FA <-->|"Assignments, decisions and replies"| ODB[("Manager database")]
    MA <-->|"Work threads and revisions"| ODB
```

- The two React, TypeScript and Vite sites run on Vercel with separate FastAPI services. SQLAlchemy connects them to PostgreSQL on Neon. The **bdm** database stores the outlet master, billing, field activity and beats. The manager reads those field records directly. The **manager** database stores the shared action and cover workflows, saved coverage cohorts and field refresh indicators.
- The BDM device uses a service worker and IndexedDB for the cached app, downloaded data, drafts and queued work. While disconnected, the manager sees the last server state. Once online, the device can retry with the same submission ID.
- Both roles refresh through the API. Visits supply the context for separate evidence, survey, promise and commercial discussions where relevant. Replies and decisions append to the shared thread and each new revision keeps the history. If someone saves against an older revision, they are prompted to refresh before resubmitting.

## What shipped and what I left out

### Initial plan and the solution for each problem

- **Important shops were being missed.** Use billing and visit history to suggest a weekly beat for each territory. Let the BDM adjust the stops using local knowledge.
- **GPS could point to several shops.** Give each enrolled counter its own QR card and use GPS to check whether the BDM was nearby. For an uncertain visit, the initial plan also considered sending a one-time link to the dealer's registered phone so they could confirm whether the visit happened. The current build sends those cases to the manager for review.
- **The old log gave little detail about the visit.** Show purchase history before the visit. Use a checklist of up to five questions for each outlet type and record whether the BDM had a conversation, found the shop closed, or made a call.
- **A weak signal could interrupt field work.** Download the beat and outlet details before leaving, then save drafts on the device and send them when the connection returns.
- **Agreed work was hard to track.** Put visit reports and follow-ups in the manager's inbox. Give each agreed action an owner and a due date, with replies visible to both roles.

### What I delivered

- **Send BDMs to outlets that need attention.** Territory-based ranking uses billing, declining purchases, and time since the last visit to suggest a weekly beat. BDMs can add nearby outlets and adjust the route, and managers can see what changed.
- **Identify the right counter.** Each enrolled counter has its own QR card. The app flags a wrong-counter scan even when two shops share a pin. GPS checks whether the captured location supports the visit, and managers can review uncertain results.
- **Make the counter visit useful.** BDMs can open six months of billing and visit history, then use a checklist tailored to the outlet type. The visit report distinguishes an owner or staff conversation from a closed-shop attempt or a call, and captures the blocker, agreed support, payment outcome, and requested order.
- **Keep work through a lost signal.** The BDM can open a downloaded beat, save visit drafts, and queue submissions offline. Work survives a closed tab in the same browser, and a sync receipt shows when the manager can see it.
- **Give the manager a next action.** The manager can see missed outlets and completed conversations, review individual reports, and send a due-dated task or request a specific correction. The BDM can reply in the same thread. Temporary cover keeps the assigned visit visible and credits the person who made it.
- **Make both workspaces easy to try.** The BDM and Manager sites are hosted on Vercel, and the Windows launchers build and start both apps locally.

### Two things still open

- **Enforce five questions in total.** Each outlet type has five core prompts today, with optional questions on top. A strict cap needs to count both.
- **Run the field pilot.** Enroll real counters in Madurai to test neighboring shops and use Karur to test missed-biller follow-up. Measure whether priority outlets receive conversations and whether promises are resolved on time.

## Run locally

Use a 64-bit Windows 10 or 11 laptop with internet access for the first setup and the Neon databases. The launcher reuses Python 3.12 and a supported Node.js version if available. It downloads missing or incompatible runtimes into `.intersect/` inside the project, with no system install required.

1. Double-click [initial_intersect.cmd](initial_intersect.cmd). It prepares Python and Node.js, creates missing backend environment files and virtual environments, installs dependencies, and builds both frontends.
2. Before importing the sample data, set these values in the private backend files and rerun the command. Existing environment files are preserved. For separate connections, set `BDM_DATABASE_URL` on Manager and `MANAGER_DATABASE_URL` on BDM.

   | Private file | Required setting |
   | --- | --- |
   | `bdm/backend/.env` | `DATABASE_URL` for the Neon `bdm` database |
   | `bdm/backend/.env` | `CSV_DIRECTORY=../../csvs` to import the supplied CSVs |
   | `manager/backend/.env` | `DATABASE_URL` for the Neon `manager` database |

3. Setup imports the CSVs into an empty field database and opens both sites. Choose an imported BDM name at [localhost:8078](http://127.0.0.1:8078), or open the regional manager at [localhost:8079](http://127.0.0.1:8079). Hosted sign-in follows that deployment's account settings.
4. On subsequent launches, double-click [start_intersect.cmd](start_intersect.cmd). It starts BDM then Manager. Keep the launcher console open during use. Press **Ctrl+C** to stop the servers, then press **Y** if Windows asks to terminate the batch job. Run the initial launcher again after changes that need a rebuild.

For an existing hosted field database, run `python -m src.modules.outlets.importer --schema-only` from `bdm/backend` with its configured environment before deploying live check-ins. It creates the missing table without reimporting the CSVs. Use [prepare_vercel.py](manager/prepare_vercel.py) to include the shared field code in the standalone Manager deployment.
