# Intersect Manager

One regional manager can review the field team, assign work and reply to BDMs. The manager site uses React, TypeScript and FastAPI. It runs separately from the [BDM workspace](../bdm/README.md). Both sites can stay open in the same browser.

## Start on this laptop

1. Create or select the PostgreSQL database named **manager** on Neon. Verify the database selected in the connection dialog.
2. Paste its connection URI into **DATABASE_URL** in [backend/.env](backend/.env). Keep it on the server. Optionally change MANAGER_NAME. Leave BDM_DATABASE_URL empty to use the existing connection in the sibling BDM folder. Use a separate read-only BDM URL here if available.
3. Double-click [Start Manager.cmd](Start%20Manager.cmd). The launcher creates missing manager tables and opens http://127.0.0.1:8079. Choose **Open as Regional Manager**. Keep the terminal open.
4. Restart [Start Intersect.cmd](../bdm/Start%20Intersect.cmd) for the BDM site on http://127.0.0.1:8078. Its launcher reads the new manager connection on startup. If a field tab still shows an older build, close the field tabs and reopen the app. Preserve browser storage while work is pending.
5. Sign out using the top-right exit icon. To stop a server, press Ctrl+C in its console.

Both Windows launchers restrict password-free access to this laptop. Anyone with access to this laptop can open the local roles. Use hosted authentication for shared access. The manager site needs a connection. No CSV reimport or running BDM server is required to read the field database.

## Check a handoff

1. Open **Needs action → Missed billers**, choose a territory and open an outlet. The chart uses billing and historical reports from the latest imported closed month. It stays separate from live coverage.
2. Choose Follow-up, specify a due date, explain the next step and click **Assign work**. The outlet's primary BDM receives the request.
3. In the BDM app choose that rep, open **Follow-ups → Manager inbox**, acknowledge the request and include a note. A disconnected device queues its response until reconnect.
4. Return to **Needs action → Open work**. Open the thread, read the note and send a decision. The other role can confirm a resolution, add a correction or dispute the result. A stale revision requires reviewing the latest entry. Repeating an identical submission ID returns its receipt.
5. Record a field visit with an exception, a manager promise and an order request. The manager can independently return or accept the evidence, reply on the promise and record a commercial decision. The initial visit stays intact.

In **Visits**, open an on-site submission and select **Check GPS evidence**. Compare the outlet pin and device reading, including the distance, 50 m outlet boundary, reported accuracy, capture timing and shop-card result. Older visits may show a clearly labeled comparison against the current outlet pin alongside their original assessment. Select **Continue to review decision** to accept an exception with a reason, return the visit, request a pin correction or leave it unresolved. **Open work** shows items that need the manager. **Waiting on BDM** shows assignments or returned cases that the BDM is handling. Open an update to read it and use **Done** to close it.

Open **Needs action → Temporary cover**, beside **Open work**, and select a request. Choose a BDM per outlet or tick individual outlets or **Select all editable outlets**, then choose a BDM and click **Apply to selected**. Apply can be repeated for different groups before saving. Use **Find nearby BDMs** to compare distances and view weekly beats. Add or remove outlets, approve the assignments together, or decline with a note. Reopen an approved request to transfer remaining outlets. A saved owner or staff conversation locks its assignment. An older single-outlet assignment can be opened in the same editor.

**Monthly summary** counts distinct outlets with supported or manager-accepted conversations, while showing each on-site report individually, including repeat visits and temporary cover. Filter by calendar month, territory, or visiting BDM. **Daily beats → Team refresh → Beat revisions** shows the save time, reason, previous stops and revised stops by name for the selected day.

## Views and interpretation

| View | What the numbers measure |
| --- | --- |
| Needs action | Open threads, with disputes first, then overdue work and evidence. Inbox date includes visits, replies and deadlines on that date. Suggestions combine historical gaps, declines and master issues without an open thread. Historical lists stay independent of the inbox date. |
| Daily beats | A planned stop is identified by primary rep, local day and outlet code. Compare the initial proposal with the current plan, edits, skips, attempts and conversations. Earlier edited plans without an initial snapshot show baseline unavailable. A missing plan means the week has not been downloaded. |
| Coverage | Counts distinct eligible codes with supported or manager-accepted conversations on the selected date. The first view of today freezes the eligible codes. Other days without a snapshot show an estimate using current eligibility. Historical reach is a separate count of outlets with a log in the closed billing month. |
| Visits | Open any submission to read the visit report. Conversations show the two comparison dates, purchase-change note, blocker, agreed follow-up, collection, order and BDM-recorded retailer recap. Older submissions retain their original notes. Timing overlap, late upload above 12 hours, shared locations and visits by multiple reps are review signals. A stable hash samples approximately 5% of ordinary supported visits. |
| Commercial | Orders and units requested, accepted orders, payments reported, promised, disputed and reconciled. The manager records decisions manually. Supply the external order or ledger reference in the note. The system does not place orders or move money. |

Temporary assignments apply on the requested date. The daily beat displays the covering BDM for those stops, and the monthly report keeps each actual visitor. Nearby suggestions rank by straight-line distance where a pin and a location shared within 24 hours are available. Otherwise they use territory and planned workload. Review the weekly beat and daily stop target before assigning. The weekly plan stays available as a baseline, and cover changes have their own history.

The refresh timestamp records the last field pack request, with approximate one-minute granularity. A rep is marked stale after 15 minutes. This cannot prove receipt or reveal offline changes. The manager polls visible work every 15 seconds and other tabs every minute. Opening a detail pauses refresh until close. The BDM app refreshes on focus, reconnect, manual sync and every 30 seconds while visible. Manager outages leave ordinary field capture available.

## Storage and deployment

- **bdm** owns reps, outlets, billing history, beat plans and immutable field events. The manager reads them through the existing SQLAlchemy models and uses the same territory priority function.
- **manager** stores action_history, field_refresh and coverage_cohorts. A visit produces independent review, promise, order and collection threads as needed. The first decision materializes a thread. Each further change inserts one revision. An operation UUID and a unique thread/revision pair prevent duplicate writes. The manager never copies the outlet master. There is no distributed transaction across databases.
- The manager backend imports the shared field modules in the sibling folder. Its local launcher reuses the BDM Python environment when no manager virtual environment exists. To install independently use Python 3.12, create backend/.venv and install backend/requirements.txt. From frontend run `npm ci` followed by `npm run build` after source changes.
- For a separate Vercel project run `python prepare_vercel.py` from manager. Use the printed staging directory as the deployment root. It includes the frontend, backend, shared Python files and Services routing. Regenerate it after changing source. No credentials, CSVs, browser profiles or test databases are needed in the upload.
- Configure server-side DATABASE_URL for manager, BDM_DATABASE_URL for bdm, MANAGER_NAME, a random MANAGER_SESSION_SECRET of at least 32 characters and MANAGER_PASSWORD_HASH. Use the existing password helper from bdm/backend with `.venv/Scripts/python.exe -m src.modules.auth.password` in a private terminal. Keep the generated hash private. Set STOPS_PER_DAY consistently on both services. Set MANAGER_DATABASE_URL on the hosted BDM service.
- Provision tables once with `python -m office.database` from manager/backend before hosted use. Use TLS, isolate preview databases, rate-limit login at the host and validate the HTTPS sign-in and handoff before sharing. The current manager overview loads the full field dataset for this team. Monitor payload size and introduce server pagination before expanding the deployment.
- Check `/api/health` to confirm FastAPI starts on Vercel. For `SETUP_REQUIRED`, check the affected deployment's environment variables and runtime logs. Set `DATABASE_URL` to the Manager database and `BDM_DATABASE_URL` to the same field database the BDM app uses. Redeploy after changing environment variables, then sign in and open the dashboard and Temporary cover to verify database access.

## Verification

Run each backend test suite from its own backend folder with `python -m pytest -q`. Tests additionally need pytest and httpx. The manager integration tests use two temporary SQLite databases and the four supplied synthetic CSVs. With both frontends built, Node 22 and Chrome installed, run `python tests/preview.py` from manager/backend to exercise a browser handoff on temporary loopback ports 8198, 8199 and 9447. These tests do not establish Neon connectivity.
