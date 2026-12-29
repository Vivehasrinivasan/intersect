# Intersect · BDM workspace

On this Windows laptop double-click **Start Intersect.cmd**. Open http://127.0.0.1:8078 and pick your name to open your workspace. Keep the terminal open during use. Stop with Ctrl+C. The app reads from the configured PostgreSQL database.

### Walkthrough

1. Choose a BDM account. Open Outlets to search its assigned territory by name, code, owner or type. Sign out from the profile menu to return to the account picker. Pending visits and drafts stay with their account on this device.
2. Select a day. Edit beat to change the order, shift, appointments or stops and give a reason. A move between weeks requires removing the original stop and scheduling in the other week. The daily target defaults to six. Every calendar day starts available. Set a day's stop list to empty for leave.
3. Open a shop for billing, history, outstanding actions, contact and directions. Navigate passes the selected coordinates to Google Maps. The route artwork is illustrative. Distances for the proposed sequence are straight-line estimates, with the first priority kept first. Shift checks use 20 minutes per counter. Allow separately for driving, breaks and traffic.
4. Select Start visit and allow location or choose an exception. Select an outcome, record the five prompts for a conversation or a shorter retry plan for an attempt. A cover request is a manager task. A call, skipped stop or cover request earns no physical visit credit.
5. For a disconnected trial open the built app online and inspect Sync status. After the service worker takes control, disconnect, finish a visit, reload, inspect Activity and reconnect. The app caches one downloaded week in IndexedDB. A first login, refreshing the week, external maps and validating a card require connectivity. The offline pack expires in 12 hours. Reopen with the same account to sync. Browser storage clearing can erase pending data.
6. Activity shows the BDM's submissions and server assessments. Open Follow-ups to resolve personal commitments and use the manager inbox. Read the thread, acknowledge a request, send a correction or dispute, complete a task or confirm a resolution. Replies can be queued offline. For revision conflicts open Sync status, keep the note, read the updated thread and submit again.
7. Set up the [manager workspace](../manager/README.md) and restart the BDM launcher. The Windows launcher reads the manager connection from the sibling file automatically. Hosted BDM deployments and direct Uvicorn launches need MANAGER_DATABASE_URL. Keep it server-side. Independent merchant confirmation, media uploads, live routing and finance integrations remain future work.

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
