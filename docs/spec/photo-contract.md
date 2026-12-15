# Photo contract

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §11, §17 durability and §19, plus Dec. 18, Dec. 20/G17, A10/S8, A10/A11 (amended), P13/A24/S37, S38, A22, W3 and CG9.
- **Exit lines served:** B1.4, F.1.
- **Tasks:** T8 (capture and resumed upload), T9 (the backup that makes a photo durable), T10 (field reachability on both pilot phones).

The field app wins by **never losing a photo** and never changing the layout mid-job (§11).

## The contract

1. **Capture first, upload later.**
   - Each photo is saved on the device before upload.
   - It inherits its job, stage and roof-section context, and records its capture metadata and hash (Dec. 20, A10/S8).
   - An original is never overwritten. Any later annotation keeps the original (post-pilot).
2. **Visible states.**
   - Every photo shows queued, uploading, failed or synced (Dec. 20).
   - Local evidence stays on the phone until the photo is durable.
3. **Durable means inside a completed backup** (A10/A11, amended). `durable_at` is set only then, and originals stay on the phone until it is set.
4. **Exactly once.**
   - 20 offline photos survive a restart and upload once each (T8).
   - A half-cut upload resumes without a duplicate (T8).
   - On the S3 store a cut upload of one photo starts that photo again from its first byte, where on disk it resumes from the byte it had reached. It still ends as one original, because the object's name is the photo's own fingerprint (Carson, 2026-11-18, round 31; written in A52b).
   - Each photo ends as one original and one evidence record (FX12).
5. **Validation.** Uploads are checked by type and size. A corrupt, oversized or mismatched upload is rejected with a recovery path (A22, FX12).
6. **Revocation and recovery.**
   - Revocation happens server-side at the next connection (Dec. 20, G11).
   - Photos still queued when a crew member's access ends stay on the phone for an Owner-controlled recovery and are never silently dropped.
   - Rooftec never promises remote erasure of cached material (CG9).
7. **Required stage photos (Dec. 18, §11):**
   - before work;
   - exposed decking and repairs;
   - underlayment and flashing before they are covered;
   - finished roof and cleanup.
7a. **Photo layout for the contractor (Carson, 2026-11-29).** Each job's photos are organized into sections, and every photo is filed under one of them as well as its stage:
   - **Roof sections:** one group per roof section or facet entered for the job.
   - **Roof accessories:** one group per accessory on the job, such as each vent, pipe boot, chimney, skylight, satellite mount, gutter run and flashing area.
   - **Sides of the house:** front, back, left and right, each its own group.
   - **Drone images:** a recommended shot list, each shot a slot that can stay empty:
     - straight down over the whole roof;
     - an angled view of each side of the house, about 45 degrees;
     - each roof section from above;
     - close-ups of each accessory, valleys and roof edges.

   The slots and the groups are a checklist: a missing slot shows as "not taken", never as a failure, and the required stage photos (7) are unchanged.
   - **Status:** confirmed by Carson on 2026-11-29, as written.
   - **Drone rule:** flying a drone for the business needs an FAA Part 107 remote pilot certificate.
   - **Design:** the pinned design does not draw this layout. The screen tasks that show photos (A30, A36a, A39) add it with Carson's dated line in `tests/visual/allowed-differences.md`, or after the design draws it (open item 5).
8. **Devices.**
   - Personal and company phones are allowed, each with an individual account (G17).
   - On iPhone: home-screen install and a persistent-storage request (A10/A11).
   - Safari can delete a site's storage after seven days without use (WebKit). Morning pre-sync, home-screen install and the durability rule cover that risk; test it on the real pilot phones.
9. **Stable hostname.** Browsers tie the crew app's offline storage to its hostname, so the field address never changes once crews use it (§19). The address is https://app.rooftecstudio.com (Carson, 2026-11-18). It replaced an earlier address before any crew used the app, so no phone's stored photos were tied to the old name.
10. **Storage budget (S38).**
    - Five jobs come to about 2–3 GB: roughly 100 photos per job at 4–6 MB each, plus a copy.
    - Uploads stop at the cap ([constants.md](constants.md) PHO-1).
    - Photos go to a private AWS S3 bucket through upload links that the server signs with its own role, with no stored storage key (Carson, 2026-11-18). They are copied, encrypted, to the S3 backup bucket and to the storage account outside AWS the same night (§19, [backup-restore.md](backup-restore.md)).
    - Files the app itself receives (a job file, the model file sent in the POST, a Roof Layer Studio file) go to the same bucket in one write by the server's role, under the same content-addressed key and with the same SHA-256 and never-overwrite guards (owner 8; Carson, 2026-12-14: build with the recommended option; he may change it later).
11. **Evidence use.**
    - Insurance evidence is the unaltered vendor PDF or an NCEI-certified copy. Rooftec screens are never sent as evidence (W5).
    - Geometry photos stay separate from evidence photos (§16, post-pilot).

## Offline matrix (P13, W3, S37)

Offline writes are append-only (Dec. 20). Until 2026-11-17 only the crew phone worked offline; the canvass phone and the sales phone now have the three rows dated 2026-11-17 below (Carson). Every other row stays as signed. Each row gets one test.

| Action | Who | Offline? | Basis |
|---|---|---|---|
| Open today's job | Crew | Online first; offline after the morning pre-sync | P13, S37 |
| Capture photos | Crew | Yes, append-only | Dec. 20 |
| Add notes | Crew | Yes, append-only | Dec. 20 |
| Complete checklist lines (inspection, readiness evidence, closeout) | Crew | Yes, append-only | Dec. 20 |
| Accept or reject a work-order version | Crew | Open item 2 | C1 |
| Upload queued evidence | Crew | Needs a connection; resumes on its own | A10 |
| Apply a revocation | System | At the next connection | Dec. 20 |
| Enter sections at the visit | Owner | Needs a connection (offline is crew-only); to confirm | W3, Dec. 20 |
| Approve the quote | Owner | Needs a connection; to confirm | W3, Dec. 15 |
| Show the approved PDF on the phone | Owner | Needs a connection; to confirm | W3 |
| Record a door result or a Do not knock on the canvass phone | Owner/Admin, the Project manager, Sales | Yes: saved on the phone and sent later, append-only. The peddler licence is checked again when a door result arrives; a refused result is held, shown with its reason and not counted. The phone shows how old its Do-not-knock list is | Carson, 2026-11-17 |
| Read today's appointments, addresses, contacts and notes on the sales phone | Sales | Yes, read-only. What the phone saves for that day list holds no amount. Nothing is written offline | Carson, 2026-11-17 |
| Read an approved quote the salesman has already opened on the sales phone | Sales | Yes, read-only, with its price | Carson, 2026-11-17 |

## Acceptance

- **FX12** on both real pilot phones, including low storage ([acceptance-pack.md](acceptance-pack.md)).
- **A10.**
  - A photo captured in airplane mode survives a restart and later uploads to the right job and stage.
  - Wipe test: the server is wiped after upload but before backup, and 100% of the photos re-upload from the phones.
- **S38.** A 3 GB test set is stored, backed up and restored.
- **T10.** Today's job opens offline after pre-sync, the host reboots with no loss, and A10 passes on both pilot phones.

## Open items

| # | Item | Settled in | Owner |
|---|---|---|---|
| 1 | Confirm that all three Owner on-site rows need a connection. W3 asks the matrix to say; Dec. 20 says offline is crew-only | T8 | Carson |
| 2 | Whether a crew member can accept a work-order version offline (a typed name is append-only evidence) | T8, T15 | Carson |
| 3 | How long the crew session lasts offline (S37: it outlives a day) | T4 | Carson |
| 4 | Behavior and thresholds under low storage. T8 built: a warning below PHO-4 (600 MB free, provisional); capture is refused only when the phone is full, with the reason shown | T8 | Implementer, with Carson |
| 5 | The photo layout of 7a. **Settled 2026-11-29 (Carson):** the drone shot list and the accessory list stand as written, and the grouped view is allowed as a dated difference in `tests/visual/allowed-differences.md` when A30, A36a or A39 builds it | A30, A36a, A39 | Carson (settled) |
