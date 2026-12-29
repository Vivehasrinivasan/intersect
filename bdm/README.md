# Intersect · BDM workspace

On this Windows laptop double-click **Start Intersect.cmd**. Open http://127.0.0.1:8078 and pick your name to open your workspace. Keep the terminal open during use. Stop with Ctrl+C. The app reads from the configured PostgreSQL database.

### Walkthrough

1. Choose a BDM account. Open Outlets to search its assigned territory by name, code, owner or type. Sign out from the profile menu to return to the account picker. Pending visits and drafts stay with their account on this device.
2. Select a day. Edit beat to change the order, shift, appointments or stops and give a reason. A move between weeks requires removing the original stop and scheduling in the other week. The daily target defaults to six. Every calendar day starts available. Set a day's stop list to empty for leave.
3. Open a shop for billing, history, outstanding actions, contact and directions. Navigate passes the selected coordinates to Google Maps. The route artwork is illustrative. Distances for the proposed sequence are straight-line estimates, with the first priority kept first. Shift checks use 20 minutes per counter. Allow separately for driving, breaks and traffic.
4. Select Start visit and allow location or choose an exception. For a conversation, choose the previous and current purchase comparison dates and describe the change in your own words. Complete the remaining prompts and check the dates and note in the recap. Attempts use a shorter retry plan. A cover request is a manager task. A call, skipped stop or cover request earns no physical visit credit.
5. Open the app online before working offline. Once the service worker controls the page, the last synced week, committed drafts and queued submissions survive closing the tab in the same browser profile. Wait for **Draft saved on this device** before closing. Use **Resume saved visit** to continue a draft or **Activity** to check the receipt. Reopening or reconnecting retries the queue with the original submission IDs. The 12-hour field pack expiry requires a fresh sign-in for access. Drafts and queued work remain stored. Clearing browser storage can erase local work.
6. Activity shows the BDM's submissions and server assessments. Open Follow-ups to resolve personal commitments and use the manager inbox. Active tasks show **Open outlet**. Informational updates open in a popup and can be dismissed with **Done**. Acknowledging a task records receipt and leaves the work open. Replies can be queued offline. For revision conflicts open Sync status, keep the note, read the updated thread and submit again.
7. Set up the [manager workspace](../manager/README.md) and restart the BDM backend. Local apps use `MANAGER_DATABASE_URL` if set, or `DATABASE_URL` from the sibling Manager `.env` if left blank. Hosted BDM deployments need `MANAGER_DATABASE_URL` as a server-side variable. Independent merchant confirmation, media uploads, live routing and finance integrations remain future work.

**Outlets** has visited and unvisited views for the selected week. On-site attempts count as visits in these views. **Edit beat** suggests eligible outlets within 10 km straight-line of the last mapped stop, ordered by priority. With an empty beat, the app can use the last mapped visit that day or show the territory priority list. Add or move a suggestion and save the beat. Six months of units and billing values are available on the outlet and inside a visit. Add up to five optional questions to a conversation or edit submitted notes from **Activity**.

Choose **Request cover** from **My beat** or **Cover**. Search for and select one or more of your outlets, choose the date and enter a reason. Sending the request needs a connection. After approval and sync, the assigned BDM can open the outlets from **Outlets → Temporary**, see their billing, report and directions, and log visits on the assigned date. An offline visit started during valid cover can sync later.

Use **Cover → My requests** for decisions and assignee details, and **Cover → Assigned to me** for incoming work. New decisions and assignments show an in-app badge after sync. **Sync status → Sync now** offers optional one-time location sharing after the data sync succeeds. **Open six-month visit report** shows individual visits and surveys for the selected month. The beat editor shows previous and revised stops by name.

A synced on-site conversation marks the cover outlet **Completed**. The requester sees which outlets are complete and who actually visited them. The covering BDM sees **Visit pending sync** for a conversation still saved only on the device. Closed-shop attempts and calls leave the assignment open.

### Configuration

Use `backend/.env` locally. Its field names and defaults are in `backend/.env.example`. The billing values display as INR and the business calendar uses India time. When CLOSED_MONTH is empty the importer assumes the latest supplied invoice month is complete. Set YYYY-MM explicitly for a partial export. Each territory requires one primary BDM. The example town aliases and Indian phone rules live in the importer.

- To refresh the data, place the four complete source CSVs in CSV_DIRECTORY and run `.venv/Scripts/python.exe -m src.modules.outlets.importer` from backend. The importer writes the new snapshot in one transaction. The database keeps existing visits and plan revisions. Review prior week assignments after updating the master.
- The Windows launcher serves the account picker on the local loopback address. Hosted sign-in uses HTTPS, BDM codes and passwords. To set hosted credentials locally, use **Set BDM Passwords.cmd** or configure PASSWORD_HASHES with individual hashes from `.venv/Scripts/python.exe -m src.modules.auth.password`. Keep the hashes and SESSION_SECRET server-side.
- SHOP_CARDS maps outlet codes to distinct random identifiers printed as QR payloads. Enrol and verify each storefront first. The scanner decodes on the device. Only an exact configured match, fresh supported location and unambiguous counter can qualify for automatic support. A static card can be copied. Missing evidence and shared locations use review. A conflicting card returns the visit to the sync correction flow.
- DATABASE_URL must identify a PostgreSQL server. For Neon, use a pooled URL at runtime and a direct URL for scheduled imports where available. Connections verify the TLS certificate and hostname. The app uses SQLAlchemy and calculates spatial checks in Python.

### Development

From backend with Python 3.12, create the environment with `python -m venv .venv`, install `.venv/Scripts/python.exe -m pip install -r requirements.txt` and start `.venv/Scripts/python.exe -m uvicorn main:app --port 8071`. Tests additionally need pytest and httpx. Run `.venv/Scripts/python.exe -m pytest -q` from backend against the supplied synthetic files. Tests use a separate temporary database.

From frontend with Node 22.22 or compatible, run `npm ci`, then `npm run dev` for the API proxy or `npm run build` for the offline production build. Restart FastAPI after the first build. The React client uses same-origin /api calls.

### Vercel handoff

Set the Vercel root to bdm. The Services configuration routes /api requests to FastAPI and the remaining paths to Vite. Supply the private settings above in the project environment, including a PostgreSQL URL. Keep the CSVs outside the deployed root. Prepare the database before first use. Use separate credentials and databases for previews, rate-limit login attempts at the platform firewall and test the HTTPS sign-in, cross-account isolation and offline walkthrough before sharing.

After deployment, `/api/health` checks that FastAPI can start. If it returns `SETUP_REQUIRED`, check the affected deployment's Vercel environment settings and runtime logs. `DATABASE_URL` must lead to the imported BDM database, `MANAGER_DATABASE_URL` to the Manager database, and `SESSION_SECRET` and `PASSWORD_HASHES` must be set for hosted sign-in. Redeploy the affected environment after changing its variables. Then sign in and open the beat and Temporary cover to verify database access.
