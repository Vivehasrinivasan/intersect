# AI Tools I used

- **Antigravity** 
- **OpenAI Codex** 

## 1. The BDM workspace failed after sign-in on Vercel

- **Problem.** The deployed app let me sign in, then showed “Server unavailable” before opening the beat.
- **What I analyzed.** I checked the logs against what I saw in the browser. Sign-in succeeded, so I narrowed the investigation to the request that opens the beat.
- **My contribution.** I brought the live failure to Codex and used successful sign-in as the starting point for the investigation. I wanted the fix checked on the hosted workspace and with the affected account.
- **How we worked through it.** Using that starting point, Codex compared two BDM accounts and reproduced HTTP 500 on `/api/field-pack` for the one with cover requests. An earlier AI-written change saved the last-sync timestamp in the same database session that loaded those requests. Saving the timestamp expired the records before the response was built. Codex captured that failure in a test with an old sync timestamp. [Regression test](manager/backend/tests/test_temporary_cover.py)
- **Solution.** Codex fixed how the workspace keeps the loaded requests available after saving the timestamp. We checked the hosted flow again after deploying. The affected BDM loaded 67 outlets and both cover requests, and the Manager dashboard and cover list also opened.

## 2. The GPS review needed more evidence

- **Problem.** A flagged visit showed a distance from the store. When I clicked **Check GPS evidence**, it returned “Missing pin.”
- **What I analyzed.** I checked the visit details and saw that the phone had also reported a wide accuracy radius. A distance alone gave the manager too little context, especially when two stores shared a wall.
- **My contribution.** I used the screenshot to propose a review that put the store pin, submitted location, and reported accuracy side by side. The manager needed to know what was missing whenever the app could not make that comparison.
- **How we worked through it.** Codex turned that idea into a visual comparison with the store boundary and the phone’s accuracy circle. It also added an explanation for older visits that use the current store pin because the original pin was never recorded.
- **Solution.** The manager can see the distance and uncertainty before deciding whether to accept an exception or request clarification. Tests cover the comparison and cases where location evidence is missing. [GPS evidence tests](manager/backend/tests/test_visit_evidence.py)

## 3. A BDM could reply to a returned survey without fixing it

- **Problem.** When the manager returned a survey for changes, the BDM only had a text reply.
- **What I analyzed.** I followed the request from the Manager screen to the BDM inbox. A chat reply could explain the correction while leaving the old purchase comparison or blocker in the actual survey.
- **My contribution.** I worked out what the BDM needed to do for each decision. A clarification needed a written answer. A survey revision needed the original form with its answers filled in so the BDM could correct the actual report.
- **How we worked through it.** Codex used those rules to build the reply and revision paths. A correction saves the edited fields as a new revision of the same visit, and the original submission and visit evidence remain available for review.
- **Solution.** The BDM can fix and resubmit the report from the conversation, and the manager sees the corrected report for review. The tests check that a chat reply alone cannot complete a required correction. [Conversation tests](manager/backend/tests/test_conversations.py)

## 4. Temporary cover needed to work independently of the beat

- **Problem.** The earlier cover flow made it hard to choose several outlets independently of the beat, split them across BDMs, and see who still had work to do.
- **What I analyzed.** I walked through a request with several shops. Some could go to the same BDM, others to someone with a lighter beat, and any shop already visited needed to stay credited to the person who did the work.
- **My contribution.** I designed the request around the outlets, date, and reason, independent of the day’s beat. On the Manager side, I put cover under **Needs action** and proposed checking the nearby rep’s weekly workload before assigning a group of shops. I kept location sharing optional so sending visits would still work when a rep declined it.
- **How we worked through it.** Codex built the outlet picker, **Select all** for editable shops, and per-outlet assignments from those rules. We separated the approval shown to the requester from the assignment shown to the covering BDM. Codex added the **Temporary** outlet view and enforced the rule that completed visits cannot be reassigned.
- **Solution.** The manager can split or transfer the remaining work. Both BDMs can see who is assigned and which visits are complete. The monthly summary preserves the BDM who actually visited each shop. [Temporary-cover tests](manager/backend/tests/test_temporary_cover.py)

## 5. Field work needed to survive a closed tab and weak reception

- **Problem.** A rep doing a visit with weak reception needs the last downloaded beat and a place to keep a draft or submission until the connection comes back.
- **What I analyzed.** I separated two situations. A rep may close the tab with an unfinished draft, or they may finish the visit while the server is unreachable. The app needs to tell them whether the work is on the device or already synced.
- **My contribution.** I defined what a rep needed to recover after closing the tab. They should get their last downloaded beat, their draft, and any visits they had already submitted for sync. I treated a repeat upload of the same visit as part of that scenario.
- **How we worked through it.** Codex used IndexedDB to keep the beat, drafts, and queue in the same browser profile. It gave each queued submission a stable ID so the server could return the same receipt on retry.
- **Solution.** BDMs can reopen saved work in the same browser profile and see what is still pending. Browser tests verify that an offline response stays queued and reaches the manager after reconnecting. [Offline sync implementation](bdm/frontend/src/shared/sync.ts) · [Browser checks](manager/backend/tests/browser.cjs)

## 6. Selected buttons became unreadable on hover

- **Problem.** On the Manager dashboard, the label on the **Historical reach** tile became hard to read after selection and hover.
- **What I analyzed.** I compared the same tile before and after clicking it and captured the broken state. The number was still visible, which pointed me to the button styling.
- **My contribution.** I used the screenshot to show exactly when the label lost contrast. I also pointed out crowded outlet and conversation views and identified the navigation and visual style I wanted to keep.
- **How we worked through it.** Codex fixed the label’s contrast in the selected and hovered states, then used the same design to improve spacing and narrow-screen layouts in both apps.
- **Solution.** The label remains readable when the tile is selected and hovered. The browser checks also verify that the primary screens fit at 320 pixels wide. [Browser checks](manager/backend/tests/browser.cjs)
