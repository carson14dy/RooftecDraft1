# T13 decision memo: F-A, F-C and F-D, chosen from what AccuLynx and Roofr do

> Copied into the repository with T13's records on 2026-11-07. Carson delegated F-A, F-C and F-D on 2026-11-07, and the choices below were built in T13 (docs/tasks/T13.md). Line references such as `013:1122` point at the code as it stood before the decisions were built (commit `1f7637f`). The appendix adds the evidence from Carson's own teardown notes on both vendors, which arrived after the memo was written and changed one thing: anti-framing headers on every response.


For Carson DeYoung. Written 2026-11-07, for T13 (agreements, cancellation clocks, order hold, $0 signing).

You asked me to "do research on what AccuLynx or what Roofr does about those decisions, and choose based off of that." Below, each decision covers:
- what the two vendors do;
- what Rooftec does today, read from the code;
- my choice and the reasons for it;
- what to build;
- how confident I am.

Where the vendors publish nothing, I say so and use the industry baseline instead: the e-signature services, OWASP and the Caddy documentation. Every choice also has to fit CLAUDE.md, docs/spec/invariants.md, docs/spec/permissions.md, docs/spec/c-asphalt.md, the South Dakota and FTC cancellation rules, and the $0 rule.

**Labels.**
- **documented**: the vendor's own page says it.
- **reported**: reviews, third-party sites or forum posts.
- **inferred**: my own reasoning.
- **verified**, **partly verified**, **unverified**: what the fact-checkers found when they reopened the page.

All research was done from public pages. Nothing was bought, no account was made and no form was filled. AccuLynx's help center (support.acculynx.com) returned HTTP 403, and so did G2 and Capterra. The Wayback Machine could not be reached, and both trust centers are JavaScript-only, so I could not read them. Those gaps are named where they matter.

## Summary

| ID | Choice | Same as the vendors? | Confidence |
|---|---|---|---|
| F-A | **Keep** 409 `version_accepted` on prepare-agreement (already built). **Finish** it on send, because three gaps let another version's quote or contract still go out after one is accepted. Changes after acceptance go through T15 change orders on the accepted version. **Open for you:** whether a 3-day cancellation should lift the block. | Same direction as both: one won or approved record per job, with later changes as change orders or amendments. **Stricter** than both: neither documents a hard block, and Roofr used to tell users to duplicate a signed proposal and resend it. | Medium |
| F-C | **Option (b), extended.** A Caddy log filter that masks `X-Rooftec-Link`, in the site `log` and also in the global default logger, plus `?Referrer-Policy` so the app's `no-referrer` wins. Keep the token in the fragment and the header. Keep the required expiry and the revoke action. | The vendors publish nothing on where the token goes or on log handling. Rooftec already matches or beats both on expiry and revocation. For logs, I used the OWASP and Caddy baseline. | High |
| F-D | **Leave reads to the routes for T13.** No separate link role and no restrictive policies now, so both safety rules stay. Add an allowlist test on the public route's SQL and a two-project isolation test. Record the database read half as an accepted risk, with a set trigger and a chosen design (restrictive policies) for when it gets closed. | Same as the vendors: Roofr shows one document per link, AccuLynx scopes at the application level, and neither publishes database-level isolation. **Weaker than the OWASP baseline** ("deny by default", "defense in depth"); said plainly below. | Medium |

---

## F-A. One version accepted: may another version still be sent or contracted?

### What AccuLynx does

1. **There is one financial record per job.**
   - Documented, verified. "While you can only have one worksheet per job, you are able to update it as the project progresses." (https://acculynx.com/guide-to-financial-worksheets-in-acculynx/)
   - It is built "directly from an existing contract, or, if there is no contract for the job, an existing estimate." (https://acculynx.com/financial-worksheet-acculynx/, documented, verified)
2. **A job can hold several estimates, with one marked primary.**
   - Documented, verified: the API field `isPrimary` (https://apidocs.acculynx.com/reference/getestimatesforjob.md).
   - Since spring 2026, one document can pull several estimates for Good/Better/Best: "pull data from multiple estimates rather than just the primary one" (https://acculynx.com/spring-2026-product-updates/, documented, verified).
3. **Changes after approval are amendments, each approved on its own.**
   - "Amendments have their own approval process, so you won't have to reapprove work that is already underway." (https://acculynx.com/financial-worksheet-acculynx/, documented, verified)
   - "When you add amendments, you retain the original information and create an additional section with annotations of the changes including the date it was added." (guide above, documented, verified)
4. **Approval does not lock anything.**
   - The same guide also documents "Edit the existing worksheet … Make any other changes directly to the worksheet", and "Amendments can also be deleted, which will remove it from the screen entirely and make an annotation in the job history." (documented, verified)
5. **There is one approved job value.**
   - API: "The current approved Job Value." and "The total of all change order sections across both the Worksheet and any Amendment(s)." (https://apidocs.acculynx.com/reference/getfinancialsforjob.md, documented, verified)
6. **Not found.** No public page says whether AccuLynx blocks sending or signing a second estimate or contract after one is approved. (Partly verified: this is an absence, and the help center returned 403.)

### What Roofr does

1. **Options live inside one proposal, and the homeowner picks at signing.**
   - "Your customers can choose which option they would like to purchase when viewing a finished proposal." (https://help.roofr.com/en/articles/15588886-how-to-create-a-roofr-proposal-template, documented, verified)
   - Multi-select lets them pick more than one: "select more than one option when signing" (same page, verified).
2. **A job can carry several proposals.** "All proposals associated with that job" (https://academy.roofr.com/lesson-videos/sending-proposals, documented, verified).
3. **Until about 2025, Roofr told contractors to duplicate a signed proposal and send it again.**
   - Roofr's own video description reads "Learn how to duplicate, edit and resend a signed Roofr proposal!" (https://www.youtube.com/watch?v=GADbR96ztpc; documented, verified from the description).
   - The retired help article reportedly left "two proposals for this job" and a Job Value to fix by hand (https://roofr.com/help/how-to-update-a-signed-proposal). Partly verified: that wording was seen only in search-engine summaries.
   - So Roofr did not block a second proposal after signing. It recommended one.
4. **That old URL now redirects (301) to Change Orders, which is today's path.** (Verified by curl.)
   - "Change orders can only be created from a won proposal".
   - "directly associated with the original won proposal to maintain a clear contract history".
   - "Modify or delete any items from the original proposal".
   - "Recipients will need to approve or sign to confirm changes".
   - The change order shows "original total, change order total and the new combined total".
   - All from https://help.roofr.com/en/articles/15589435-featured-how-to-manage-change-orders (documented, verified).
   - Signature fields can be switched off ("Toggle on/off showing; … signature fields", same page, verified).
5. **Roofr's marketing says the same thing:** "Changes happen. No need to make a new quote from scratch. Just adjust the original" (https://roofr.com/proposals, documented, verified).
6. **Loose ends Roofr leaves open.**
   - The job value only suggests figures: "suggest values for you to add to the job based on either the instant estimate or proposal attached to the job" (https://help.roofr.com/en/articles/15605891-how-to-manage-roofr-job-cards, verified).
   - A proposal becomes "lost" only when a user moves it (Zapier trigger text, https://zapier.com/apps/roofr/integrations, verified).
   - Contractors can delete signed proposals: "Deleted proposals will be permanently deleted from the system along with associated metrics" (https://help.roofr.com/en/articles/15525824-how-to-create-a-roofr-proposal, verified).
7. **Change orders were in beta from at least April to July 2026, and left beta around October 2026.**
   - Release notes 4.7, 6.5 and 7.5 at https://roofr.com/release-notes, plus the help page's old "beta-" slug (partly verified).

### What Rooftec does today (read from the code)

**Already refused once a project has an accepted version:**

| Action | Server | Database |
|---|---|---|
| Making a new version | `server/quotes.ts:600-602` | `estimate_version_guard` INSERT branch, `db/migrations/014_deliveries_links_quote_guard.sql:595-597` |
| Approving another version | `server/quotes.ts:773-777` (comment: "Once a version of the project is accepted, no other version gets a sendable customer document (CG3, review F2)") | |
| Moving another version to `issued` | | `014:642-650` |
| Preparing an agreement for another version | `server/agreements.ts:688-689` | `agreement_guard`, `013_agreements.sql:350-353` |

**Three gaps on the send side.** An option B version that was approved *before* option A was accepted can still reach the homeowner:
1. **Queueing a delivery is not refused.**
   - The `POST` send route in `server/deliveries.ts` checks state, superseded and agreement state (`:249-251`), but not another accepted version.
   - `delivery_guard` INSERT (`014:259-261`) is the same.
2. **An SMS or email handoff is not refused.**
   - `recheckFacts` / `deliveryRecheck` (`packages/domain/src/delivery.ts:149-171`) and SQL `delivery_recheck` (`014:145-217`) have no such check.
   - So the handoff makes a live `signed_link` and the message text.
   - Only the later `issued` move is skipped (`server/deliveries.ts:375-381`).
   - An in-person handoff of a still-`approved` version is refused today only as a side effect: the `issued` move fails in the database. That is what `tests/integration/t13-fx15-communications.test.ts:244-256` relies on. An `issued` version handed off in person is not refused at all.
3. **Links already handed out stay live.**
   - `linkClosed` (`packages/domain/src/delivery.ts:289-299`) and `readLink` / `closedOf` (`server/public-links.ts:55-77`) do not check another accepted version.
   - So B's contract link still shows, and still records simulated consent and signatures.
   - B can never execute: the move to `accepted` is refused at `014:646-649`. That leaves a signed contract that can never count, which is exactly the "two signed documents on one job" problem Roofr moved away from.

**An accepted version can never move.**
- `estimate_version_transitions()` (`014:516-529`) has no move out of `accepted`.
- `014:605-607` refuses any update to an accepted version (invariant 2).
- An agreement voids only from `approved` and cancels only from `executed` (`013:394-397`). Neither changes the version.
- So after a South Dakota or FTC cancellation, the project is blocked for good from any new version, approval or agreement.

### Choice

- **Keep** 409 `version_accepted` on prepare-agreement.
- **Make "send" mean the same thing end to end:** after a version is accepted, no other version of the project is queued, handed off, sent in person, or reachable through a link.
- Changes after acceptance go through T15 change orders on the accepted version. The spec already says: "Each is a new version with Owner approval, and it prints the old, change and new totals" (c-asphalt.md, Change orders).
- An option switch after signing is a change order, which Roofr documents as able to "Modify or delete any items from the original proposal".

**Open question for you, not built in T13: should a cancellation lift the block?**
- The idea: when the accepted version's agreement is `cancelled` (the homeowner used the SD or FTC right to cancel), new versions and agreements are allowed again on the same project.
- The accepted version itself would never change, so invariant 2 holds.
- Until you decide, the workaround is a new Project on the same Property.

### Why

1. **Same direction as the vendors.**
   - Both vendors keep one won or approved record per job and put later changes on it as separately approved change orders or amendments (Roofr change orders; AccuLynx amendments).
   - Roofr retired its duplicate-and-resend advice, which left "two proposals for this job" and a hand-edited job value. The old URL now points to change orders.
2. **Rooftec has its own reasons to be stricter. Vendor practice alone would not justify a hard block.**
   - **Clocks and the order hold need one agreement per project.**
     - `order_hold_allows(p_company, p_project)` (`013:1122-1127`) opens ordering when *any* executed agreement on the project has its hold released.
     - Two executed agreements on one job would let one released hold open ordering while the other is still inside its cancellation window.
     - The SD and FTC clocks also need one unambiguous executed agreement.
   - **Invariant 2.** Rooftec cannot do what both vendors do (edit an approved worksheet, delete an amendment, delete a signed proposal), so it needs a clean single line of record.
   - **The spec.** CG3 gives the pilot UI one option per quote, so sibling options are rare. Change orders already have their own mechanism in T15.
   - **This finishes a rule you already have** (T12 review F2, the comment at `server/quotes.ts:773`). It is not a new product rule.
3. **Why the open question matters (inferred).**
   - The vendors keep a way out: Roofr lets you delete or duplicate, and AccuLynx allows edits. Rooftec's block is permanent today.
   - Under South Dakota law and the FTC rule, the homeowner may cancel. A homeowner who cancels and then wants the cheaper option is a realistic case.
   - The spec's denied-insurance path also needs it: "a linked cash version that needs fresh acceptance" (c-asphalt.md, C2).
   - Lifting the block only on `cancelled` respects invariant 2. It still touches T12's rules in about nine places, the project summary (CG13) and acceptance, so it is your decision.

### What to build (T13, this branch; migrations 013 and 014 are not on main yet, so they may still be edited)

1. **`server/deliveries.ts`, send route (after the superseded check at `:250`).**
   - Run `select 1 from estimate_version where project_id = $1 and state = 'accepted' and id <> $2`.
   - If a row comes back, answer `409 version_accepted`, "Another version of this project is accepted; changes go through a change order (T15)."
2. **`server/deliveries.ts`, handoff route (after the status checks, before `recheckFacts` at `:296`).**
   - The same check, answering `409 version_accepted`; the delivery stays `queued`.
   - This makes the in-person refusal explicit instead of a side effect, and refuses an SMS or email handoff before any `signed_link` exists.
3. **`db/migrations/014_deliveries_links_quote_guard.sql`, `delivery_guard()`.**
   - Add `if new.purpose <> 'executed_copy' and exists (select 1 from estimate_version a where a.company_id = ver.company_id and a.project_id = ver.project_id and a.state = 'accepted' and a.id <> ver.id) then raise exception 'version_accepted: another version of this project is accepted; changes go through a change order (T15)' using errcode = 'RT409'; end if;` in three places:
     - the INSERT branch, after the `version_closed` check (`:259-261`);
     - the `handed` branch, after `delivery_recheck` (`:354-357`);
     - the `queued -> sent` branch, after `delivery_recheck` (`:372-375`).
   - Do **not** add it to `handed -> sent`. That message already left Carson's phone, and `t13-fx15-communications.test.ts:228-242` records it as sent.
4. **`packages/domain/src/delivery.ts`, `linkClosed()`.**
   - Add an input `otherAccepted: boolean` that closes the link.
   - In `server/public-links.ts` `readLink()`, select `exists (select 1 from estimate_version a where a.company_id = v.company_id and a.project_id = v.project_id and a.state = 'accepted' and a.id <> v.id) as other_accepted`, and pass it through `closedOf()`.
   - B's live links then answer `410 link_closed`.
5. **Optional database backstop for item 4:** in `agreement_signature_guard()` (`013:743`), the link-row branch refuses with the same `version_accepted` RT409.
6. **Tests in `tests/integration/t13-fx15-communications.test.ts`.** After option 2 is accepted:
   - queueing option 1's quote by SMS answers 409 `version_accepted` and writes no delivery row;
   - handing off option 1's already-queued SMS answers 409, leaves it `queued` and makes no `signed_link`;
   - a raw-SQL delivery insert on `w.requests` raises `version_accepted`;
   - an option 1 link handed out before the acceptance answers `GET` and `/sign` with 410 `link_closed`;
   - the existing tests at `:228-242` and `:244-256` still pass.
   - Add a unit case for `linkClosed`.
7. **Records.** In CURRENT_STATE and the T13 task record, close F-A as decided and add the cancellation question as an open item.
8. **Optional, makes a later lift a one-function change.**
   - Add one non-definer helper, `project_has_accepted_version(p_company uuid, p_project uuid, p_except uuid) returns boolean`, with `set search_path = public, pg_temp` (table-guard requires that pin).
   - Use it in every check above.
   - If you approve the cancellation lift, only its body changes, to `… and not exists (select 1 from agreement g where g.company_id = a.company_id and g.version_id = a.id and g.state = 'cancelled')`.
   - The acceptance check (`another_version_accepted`), `server/quotes.ts:600`, `:773` and `:892`, and the project summary would then all follow it.

**How Rooftec differs from the vendors.** Rooftec is stricter than both: neither documents a hard block, and Roofr once recommended a second proposal after signing. The reasons are invariant 2, CG3, the one-agreement order hold and cancellation clocks, and the F2 rule you already have. The vendors' way out (deleting or editing) is replaced by change orders, plus the cancellation lift if you approve it.

**Confidence: medium.**
- High that both vendors handle changes after acceptance as change orders or amendments on the accepted record.
- High on the three code gaps; I read them directly.
- Medium on the hard block itself, because it goes beyond vendor practice.

---

## F-C. The signing-link token at the web server

### What AccuLynx does

- **Expiry and reminders.**
  - "You can even set automated signature reminders and expiration dates" (https://acculynx.com/smarter-docs/, formerly /smartdocs/, documented, verified).
  - A default was added in November 2023: "Define a "default expiration date" when sending out signature requests." (https://acculynx.com/acculynx-roofing-software-product-updates/, documented, verified; the page does not say "company-wide").
- **Signature requests go by email.**
  - "you'll be prompted to send that document to the customer or prospect for review via email" (https://acculynx.com/roofing-documents/, documented, verified).
  - "secure web link via email or text" is documented only for the presentation sent "prior to signature" (smarter-docs page; partly verified for signing).
- **Audit trail and copy.**
  - It records "name, email address, date, time, and IP address" (https://acculynx.com/esign-software/, verified).
  - The homeowner automatically gets their own copy (roofing-documents page, verified).
- **Provider.**
  - E-signature runs "through our partnership with ESign Live" (smarter-docs, verified quote; whether this is still current is unverified).
  - OneSpan, the former ESign Live, wrote in 2018 that its emailed signing URL "will not expire" (https://www.onespan.com/blog/onespan-sign-developer-session-authentication-token-and-signing-url-part1, verified; whether this applies to AccuLynx is inferred only).
- **The phone-tied login is for the portal, not for signing.** "Once a job is approved, you can invite homeowners …" (https://acculynx.com/acculynx-customer-portal-for-roofing-contractors/, verified).
- **Not published:** where the token sits, single use, revocation, an access code.

### What Roofr does

- **The link goes by Roofr's email, or in person.** "Send the proposal link to your customer via email to sign"; "Sign Now: Allows your customer to sign in person, right on your device" (https://help.roofr.com/en/articles/15525824-how-to-create-a-roofr-proposal, verified). Texting needs Roofr Texting and an opted-in contact (same page, verified).
- **Expiry is optional and set per proposal.** "If the date passes, the link will notify the recipient that 'This proposal has expired' and the status will change to Expired." "Users can choose to extend the date and resend." (https://help.roofr.com/en/articles/15589052-how-to-customize-your-roofr-proposal, verified)
- **Revocation exists.**
  - "Previously, resending meant cancelling the active signature request, moving the document back to draft…" (release 7.3, https://roofr.com/release-notes, verified).
  - Change orders have "cancel request" (change-orders page, verified).
  - Whether the old link stops working after a cancel is not documented.
- **Opens are tracked.** "Proposals now show a "Viewed" status when a homeowner opens them" (release notes, verified).
- **Not published:** the URL format, where the token sits, single use, an access code, or any homeowner login.
  - "No extra logins" on the PDF Signer page is about contractors, not homeowners (not supported as a homeowner claim).

### E-signature industry baseline

| Service | Where the token is | Lifetime | Extra checks |
|---|---|---|---|
| DocuSign | Embedded URL: "can be used only once and expires after 5 minutes", and "Do not store or email the returned URL." ([developers.docusign.com createRecipient](https://developers.docusign.com/docs/esign-rest-api/reference/envelopes/envelopeviews/createrecipient/), verified) | Emailed links without recipient authentication: "the link will expire after 5 clicks or 48 hours", which "cannot be configured or extended" (DocuSign employee, [community post](https://community.docusign.com/esignature-111/how-to-extend-the-validity-of-the-docusign-link-24751), verified) | Access code, phone, KBA, ID ([DocuSign dev blog](https://www.docusign.com/blog/dsdev-implementing-docusign-recipient-authentication), verified) |
| Dropbox Sign | Embedded: "only valid for 60 minutes … and expire as soon as they're accessed" ([developers.hellosign.com](https://developers.hellosign.com/docs/embedded-signing/walkthrough/), verified) | A request must be finished on the device, browser or IP that opened it ([help.dropbox.com](https://help.dropbox.com/share/signature-request-link-invalid), verified) | Access codes on Standard and Premium plans only ([help.dropbox.com](https://help.dropbox.com/security/dropbox-sign-signer-access-codes), verified) |
| Adobe Acrobat Sign | Emailed URL | "The default expiration timespan is seven days" (1 to 90 days; API 14 days); a new link goes only to the current recipient, at most 10 an hour ([helpx.adobe.com](https://helpx.adobe.com/sign/web/settings-configuration/security-settings/adobesign-document-link-expiration.html), verified) | Email OTP, password, phone, KBA, government ID |
| Documenso | In the path: `/sign/${recipient.token}` ([source](https://github.com/documenso/documenso/blob/main/packages/lib/jobs/definitions/emails/send-signing-email.handler.ts), verified) | "Every organisation has a default expiration period of 3 months" ([docs.documenso.com](https://docs.documenso.com/docs/users/documents/advanced/recipient-expiration), verified) | Account or 2FA to view; to sign, an Enterprise-only set ([document-auth.ts](https://github.com/documenso/documenso/blob/main/packages/lib/types/document-auth.ts), verified) |
| OneSpan Sign | In the query: `access?sessionToken={signerAuthToken}` | "The default expiry time for all these tokens is 30 minutes" ([docs.onespan.com](https://docs.onespan.com/docs/authentication-tokens), verified) | |

**What this means for Rooftec (inferred).**
- Emailed links are bearer links that work more than once and expire after days to months.
- Single-use URLs are used only for embedded sessions the server creates on the spot.
- Access codes are a paid extra.
- Rooftec's token is in the fragment and sent only in a header, so it is already stricter than Documenso (path) and OneSpan (query).

### OWASP and the standards

- **ASVS 5.0 V14.2.1 (L1):** "sensitive data is only sent to the server in the HTTP message body or header fields, and … the URL and query string do not contain sensitive information" ([ASVS V14](https://github.com/OWASP/ASVS/blob/master/5.0/en/0x23-V14-Data-Protection.md); partly verified).
  - The header half is met.
  - The token still sits in the emailed URL and in browser history, as it would in any emailed-link design.
- **ASVS 5.0 V16.2.5 (L2):** "session tokens, may only be logged by being hashed or masked" ([ASVS V16](https://github.com/OWASP/ASVS/blob/master/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md), verified). Caddy's default logging fails this today.
- **OWASP Logging Cheat Sheet:** "Access tokens" belong under "should be removed, masked, sanitized, hashed, or encrypted" ([cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), verified).
- **OWASP REST Security Cheat Sheet:** "In GET requests sensitive data should be transferred in an HTTP Header." It treats the body as equally acceptable ([cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), verified).
- **OWASP Forgot Password Cheat Sheet** (also about emailed token links): "adds the Referrer Policy tag with the no-referrer value", rate limiting, and "creating a restricted session from the token" ([cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), verified).
- **ASVS V3.4.5 (L2)** asks for a referrer policy against path and query leakage (partly verified: the token is in the fragment, so this is defense in depth).
- **RFC 9700 on fragments:** they can still leak "due to browser implementation issues", citing a since-fixed Chromium bug ([rfc9700](https://www.rfc-editor.org/rfc/rfc9700.txt), documented). So keeping `no-referrer` still matters.

### Caddy 2: what is true today, and the exact syntax for each option

**What is true today.**
- Caddy masks only "Cookie, Set-Cookie, Authorization and Proxy-Authorization" by default ([log directive](https://caddyserver.com/docs/caddyfile/directives/log), verified).
- The access log records `request.headers` ([logging](https://caddyserver.com/docs/logging), verified).
- Test on Caddy v2.11.9, the same version as `deploy/docker-compose.yml:10` `caddy:2.11.9-alpine`: the current config logged `"X-Rooftec-Link":["SECRET-TOKEN-abc123"]`.
- `deploy/Caddyfile:6-10` has `-Server`, which defers the whole header block ("automatically deferred until the time they are being written to the client", [header directive](https://caddyserver.com/docs/caddyfile/directives/header), verified). So line 8 overwrote the app's `no-referrer` in the same test.

**(a) Leave as is.** The token is logged in plaintext (fails ASVS V16.2.5) and `no-referrer` is lost.

**(b) Log filter plus `?Referrer-Policy`.**
- Filter syntax (log directive docs, verified):
  - `format filter { <field> <filter> }`;
  - "Nested fields can be referenced by representing a layer of nesting with >.";
  - "As a shortcut, the fields block can be omitted";
  - `<field> delete`, `<field> replace <replacement>`, and `hash`, which keeps the first 8 hex characters of SHA-256.
- Header names are logged in canonical form, so the key must be `request>headers>X-Rooftec-Link`. A Caddy maintainer: "the filter keys need to match exactly what's in the logs." ([caddy.community](https://caddy.community/t/header-filters-case-sensitive/18812), verified)
- `?Referrer-Policy …`: "The field is only written if it doesn't yet exist" (header docs, verified).
- Tested on v2.11.9:
  - the public route kept `no-referrer`;
  - other routes got `strict-origin-when-cross-origin`;
  - `Server` was removed and `nosniff` stayed.
- **A gap the test found, and the fix.**
  - With the app down (502), the error logger `http.log.error.log0` wrote the header in plaintext, even with the site filter in place.
  - A global `log default { format filter { … } }` ([global options](https://caddyserver.com/docs/caddyfile/options), verified) masked it there, and in the access log.

**(c) Token in a POST body.** No Caddy change is needed: Caddy's log example has no body field, only `bytes_read`. But the two read-only GETs (`server/public-links.ts:123`, `:161`) would become POSTs, and the tests and the page change with them.

**(d) Other options.**
- `log_skip` ("Skips access logging for matched requests.", [log_skip](https://caddyserver.com/docs/caddyfile/directives/log_skip), verified) loses the access log for public routes, and does not cover the error logger.
- Swapping the token once for a short-lived cookie, which Caddy masks by default (the Forgot Password cheat sheet's "restricted session"), adds session state Rooftec does not have.

### Choice

Option (b), extended to the global default logger:
- Keep the token in the fragment and the `X-Rooftec-Link` header.
- Keep the required link expiry. Rooftec has no default lifetime, so an unknown expiry is refused, which is stricter than Roofr's optional date.
- Keep the revoke action (`POST /links/:id/revoke`, `server/deliveries.ts:386`). Roofr's cancel-request is its equivalent.

### Why

1. **The vendors are silent here, so I used the baseline.** Neither AccuLynx nor Roofr publishes where the token goes or how logs treat it.
   - On lifetime and revocation, Rooftec already matches or beats both. Roofr's expiry is optional; Rooftec's is required. AccuLynx has expiration dates and defaults.
   - On logs, OWASP V16.2.5 and the Logging Cheat Sheet require masking. Caddy documents the filter for exactly this.
2. **Smallest change, and tested on the pinned version.** No app code changes, and a header is one of the two places ASVS V14.2.1 allows.
   - Option (c) would avoid relying on getting every Caddy logger right. But the global default-logger filter closes the one gap the test found, so (c) stays the fallback if the host check below fails.
3. **No access codes or single-use links.**
   - Neither vendor documents an access code for signing. At DocuSign, Dropbox Sign and Documenso they are paid or Enterprise extras.
   - The homeowner opens, consents, reads and signs, which is several requests on one link, so single use does not fit.
   - The token is 32 random bytes (`server/deliveries.ts:306`), so guessing it is not practical.
4. **Cost: $0.** Caddy is Apache-2.0 and already deployed.

### What to build

1. **`deploy/Caddyfile`** (whole file, as tested on v2.11.9 except for the address and upstream):

   ```
   # Every logger, including the error log a 502 writes, masks the customer link token (T13 F-C).
   {
   	log default {
   		format filter {
   			request>headers>X-Rooftec-Link replace REDACTED
   		}
   	}
   }

   # SITE_ADDRESS comes from deploy/.env. When it's a real domain, Caddy gets and renews a
   # free HTTPS certificate automatically, which gives crew phones a stable address.
   {$SITE_ADDRESS::80} {
   	encode zstd gzip

   	header {
   		X-Content-Type-Options nosniff
   		# Written only when the app sent none, so the public link's no-referrer stands (F-C).
   		?Referrer-Policy strict-origin-when-cross-origin
   		-Server
   	}

   	# Everything goes to the one Rooftec app (G1).
   	reverse_proxy app:3000

   	log {
   		format filter {
   			request>headers>X-Rooftec-Link replace REDACTED
   		}
   	}
   }
   ```

   - Line 8 `Referrer-Policy …` becomes `?Referrer-Policy …`.
   - Line 15 `log` becomes the filtered block.
   - The global block is new and must be the first block in the file.
   - `replace REDACTED` was tested. `hash` would let you match a log line to a link row, but it was not tested.
   - Never set `log_credentials`.
2. **`tests/unit/caddyfile.test.ts`** (new) reads `deploy/Caddyfile` and checks:
   - the global `log default` filter line;
   - the site `log` filter line;
   - `?Referrer-Policy`, with no unprefixed `Referrer-Policy` line;
   - no `log_credentials`.
   Keep comments clear of the phrases `tests/unit/no-trigger-bypass.test.ts` scans `deploy/` for.
3. **CI** (`.github/workflows/ci.yml`, the Docker job that runs `npm run stack`):
   - `docker run --rm -e SITE_ADDRESS=:80 -v "$PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.11.9-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`
   - I expect it to pass (inferred). `caddy validate` was run on the test copy, not on this exact file.
4. **Check on the host at deploy** (add to the deploy runbook):
   - `curl -s -o /dev/null -D - -H 'X-Rooftec-Link: CHECKCHECKCHECKCHECK01' https://$SITE_ADDRESS/api/public/link` shows `referrer-policy: no-referrer`. The dummy has a token's shape, so the app answers 404 `link_unavailable`.
   - `docker compose logs caddy | grep -c CHECKCHECKCHECKCHECK01` prints `0`.
   - HTTP/3 (443/udp is open) was not tested. Header names are expected to be canonical there too (inferred), so run one `curl --http3` request if the host's curl supports it.
   - This turns addendum §7's "Not run: the Caddy header-log and referrer checks (F-C)" into run.
5. **Stage 3 public page `/l`** (not built yet; `app/routes.ts` has no `l` route):
   - the route's `headers()` returns `Referrer-Policy: no-referrer`, `Cache-Control: no-store` and `X-Robots-Tag: noindex`, plus `<meta name="referrer" content="no-referrer">`;
   - nothing redirects `/l` to another origin, because browsers carry the fragment across redirects (RFC 9700; inferred risk).
6. **Records.** Close F-C in CURRENT_STATE and the task record. List `deploy/Caddyfile` and the new test in the files list delta.

**How Rooftec differs from the vendors.** Not in kind: the vendors publish nothing here. Rooftec's link is stricter than Documenso (path) and OneSpan (query), and its expiry is stricter than Roofr's.

**Confidence: high.** The Caddy syntax and behavior were reproduced on the pinned version. The OWASP requirements are explicit. The one weak point is that the vendors' own token handling is unknown.

---

## F-D. What a link session can read

### What AccuLynx shows the homeowner

There are two tiers.

**1. Per-document signing links**, with expiry dates and reminders (smarter-docs, verified; see F-C).

**2. An optional whole-job Customer Portal.**
- **Invite and login.** "Once a job is approved, you can invite homeowners to access the job information you want to share"; "They'll receive a secure web link and unique login tied to their mobile phone" (https://acculynx.com/acculynx-customer-portal-for-roofing-contractors/, documented, verified).
- **What it shows.** "View project details, documents, photos, estimates, and invoices in a single location" (same page, verified).
- **What it does.** Appointments, messages and payments: "apply for financing, make payments, send messages, and more" (https://acculynx.com/features/customer-portal-software/, verified).
- **The contractor curates it.** "Control what info is shared" (same page, verified).
- **How long access lasts.**
  - "the ability to automatically expire a customer's portal access when a job is complete", and "Now you can see when a customer last visited the portal." (https://acculynx.com/new-enhancements-to-the-acculynx-customer-portal, verified)
  - The page does not say expiry is the default.
- **Marketing pulls the other way:** "24/7 access to all their job information" (https://acculynx.com/2022-recap/, verified; marketing).
- **Payment links.** "the AccuPay link is disabled when an email is forwarded" (https://acculynx.com/acculynx-guide-to-invoice-worksheets/, verified).
- **Security page** (https://acculynx.com/data-security-trust/, verified):
  - a SOC 2 seal, with no type stated;
  - "least-privilege access development protocols";
  - encryption and 2FA;
  - **nothing on how portal or tenant access is isolated, and no pen tests.**
  - trust.acculynx.com is Vanta-hosted and JavaScript-only, so I could not read it.
- **Not found:** whether a homeowner sees other jobs at the same address, or how the login works.

### What Roofr shows the homeowner

- **One document per link.**
  - A proposal link ("Send the proposal link to your customer via email to sign", verified).
  - An invoice link: "Your customers will receive an email with a link to 'View invoice & pay'." (https://help.roofr.com/en/articles/15647213-how-to-use-roofr-payments, verified)
  - A change-order request, or a PDF Signer document: "These fields can only be signed by the customer that you are sending the document to." (https://help.roofr.com/en/articles/15646650-how-to-use-roofr-pdf-signer, verified)
  - "One document per link" is my inference from those pages.
- **No homeowner portal was found** (an absence). A 2020 review mentions "logging into the homeowner section of Roofr" (softwarefinder, reported; unclear).
- **After signing:** "Customers will still have access to their signed proposals", even after deletion (proposal article, verified). That may mean the emailed signed copy rather than a live link (partly verified), and no time limit is stated.
- **Security:**
  - roofr.com/security and roofr.com/trust return 404 (verified).
  - SOC 2 appears only in a job post: "map controls to NIST CSF 2.0, SOC 2, and CCPA/CPRA, run the audits" (https://wellfound.com/jobs/4718841-senior-security-engineer, reported).
  - The "SOC 2 and GDPR compliant" text on Zapier's page is Zapier's own claim (not supported for Roofr).

### Comparators (documented, verified; not the two vendors you named)

- **JobNimbus share link:** "A shared link does not expire." Revoking it means deleting the record (https://support.jobnimbus.com/how-do-i-share-records-with-people-who-are-not-on-my-jobnimbus-team).
- **CompanyCam:** a timeline link stays live until disabled, and guest links use email checks and expiry (intercom.help/companycamapp articles 6828401 and 6828444).

### Industry baseline (vendors silent on the database layer)

- **OWASP Authorization Cheat Sheet:** "Implement defense in depth."; "an application should be configured to deny access by default."; "Do not depend on any single framework, library, technology, or control to be the sole thing enforcing proper access control." (https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html, verified 2026-11-07)
- **OWASP Database Security Cheat Sheet:** "they should employ the principle of least privilege" (https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html, verified).
- **PostgreSQL restrictive policies:** "administrators can reduce the set of records which can be accessed as all restrictive policies must be passed for each record." (https://www.postgresql.org/docs/current/sql-createpolicy.html, verified)
- **PostgreSQL foreign keys:** "Referential integrity checks … always bypass row security" (https://www.postgresql.org/docs/current/ddl-rowsecurity.html, verified).
- **Supabase's dedicated role for unauthenticated traffic:** "`anon`: an unauthenticated request (the user is not signed in)"; "Always name the role a policy applies to, using the `to` clause." (https://supabase.com/docs/guides/database/postgres/row-level-security, verified)

### What Rooftec does today

**What the link page shows.** `GET /api/public/link` shows one delivery's documents:
- the contractor's identity block;
- the property line;
- the files with their SHA-256;
- the expiry and the consent state.

That is the same scope as Roofr (`server/public-links.ts:123-158`).

**Writes are closed.**
- `refuse_link_writes` (`014:747-767`) covers every row-level-security table except `evidence`, `agreement_signature` and `audit_event`, whose own guards check link rows.
- Table-guard enforces it at `tests/integration/table-guard.test.ts:182-195`.
- The GETs run in read-only transactions (`server/db.ts:200-235`).

**Reads are scoped to the company only.**
- The tenant policy shape is `company_id = (select app_company_id())` (`table-guard.test.ts:206-216`).
- SQL that reached a public route could read every project, contact, quote PDF and audit row in the company.
- The routes are parameterized and read only what they show.

**Lifetime.**
- The link expires at the local midnight after the earlier of the price-hold end and the entered day (`server/deliveries.ts:255-259`, `:310`).
- It closes when the version is closed or superseded, or the agreement is voided (`linkClosed`).
- It can be revoked.

### The three options weighed

**1. A dedicated link role** (for example `rooftec_link`, NOLOGIN; `withLinkTenant` would `set local role rooftec_link`).
- **Gain.** Deny by default through grants: SELECT on about 14 tables only, INSERT on `evidence`, `agreement_signature` and `audit_event`. This is the OWASP least-privilege and Supabase `anon` pattern.
- **Start-up check (`server/db-logins.ts`):**
  - `REQUEST_MEMBERSHIP` (`:303`) becomes two exact memberships;
  - `loginProblems` `others` (`:324-325`) allows `rooftec_link`;
  - the `direct` check (`:327`) compares against both;
  - a new fact, `canSetLink`, beside `canSetApp` (`:283`, `:329`);
  - the link probe in `openRuntimePools` (`:368-375`) switches to the new role.
- **Table-guard:**
  - the membership assertion (`:97-100`) expects two rows;
  - the definer runners map (`:142-149`) adds `rooftec_link` to `app_request_context()` and `resolve_signed_link(text)`;
  - the temporary-table check (`:157-166`) adds it;
  - a new exact grant list for it.
- **Elsewhere:** `tests/unit/no-trigger-bypass.test.ts:46-65` allows only `set local role rooftec_app`, so it must allow the second role.
- **The guards need grants too.** Every invoker-run guard on the link-write path reads tables the role would then need SELECT on: `agreement_signature_guard` reads `agreement`, `agreement_signer`, `agreement_return_file`, `delivery`, `estimate_version`, `signed_link` and (through `is_active_member`) `membership`.
- **Still not enough.** Narrowing rows inside those tables still needs `to rooftec_link` policies, which also breaks the one-shape rule (`:206-216`).
- **Verdict:** it breaks both safety rules, it is the largest change, and it carries the highest risk of breaking a guard.

**2. Restrictive per-link policies.** On every row-level-security table, one `as restrictive for select` policy, in one of two exact shapes:
- **Deny** on tables no public route or link-path guard reads: `using ((select app_link_id()) is null)`.
- **Narrow** on about 14 allowed tables: `using ((select app_link_id()) is null or <column> = (select l.<column> from signed_link l where l.id = (select app_link_id())))`, for example `project.id = l.project_id` and `estimate_document.version_id = l.version_id`, and `signed_link.id = (select app_link_id())` on the link table itself.

What it changes:
- **Start-up check:** no change. The one-role rule stays.
- **Table-guard:** `:199-217` changes from "every policy is the tenant shape" to "each table has exactly one permissive tenant policy of that shape, and exactly one restrictive SELECT policy named `link_reads` whose USING is the deny text or that table's text from a fixed map".
- **Cost:** a second `(select app_link_id())` verifier call per table per statement, in every session.
- **Work:** every guard on the link-write path must be audited against the allowlist.
- **Verdict:** this is the best mechanism if the read half is ever closed. It bends one rule into "two exact shapes" and leaves the other alone.

**3. Leave reads to the routes.**
- Both rules unchanged.
- The same as both vendors' published practice.
- Relies on the route code, behind the 256-bit token, the server-signed context, read-only GETs and parameterized SQL.

### Choice

Option 3 for T13, plus two tests that guard against the realistic failure: a future public route reading something it should not. Restrictive policies (option 2) are recorded as the chosen design for when the read half is closed.

**When to close it.** Before any customer page shows more than one delivery's documents (an AccuLynx-style job portal), or before a public route needs SQL outside the allowlist below. AccuLynx adds a login and contractor controls at exactly that point.

### Why

1. **This matches both vendors.**
   - Roofr: one document per link.
   - AccuLynx: per-document links, and a curated portal behind a login that can expire at completion.
   - Neither publishes database-level isolation for customer access. AccuLynx says only "least-privilege access development protocols"; Roofr has no security page.
   - Rooftec's link already shows exactly one delivery's documents, with a required expiry and revocation.
   - How long the link lasts after signing is within the vendors' range: Roofr keeps signed proposals reachable with no stated end; AccuLynx can expire portal access at completion. No change is needed.
2. **Rooftec's own rules hold.**
   - Invariant 1 (nothing crosses `company_id`) holds: the read half stays inside one company.
   - permissions.md asks for row-level security as "the second layer" behind API authorization. Rooftec has that at company scope.
3. **Where this falls short, plainly.** The OWASP baseline ("deny by default", do not rely on a single control) favors closing the read half at the database. For link reads, Rooftec does not meet that today; a route bug could expose other customers' records in the same company. I accept it for the pilot because:
   - the vendors publish nothing stronger;
   - the write half and the read-only GETs are already closed at the database;
   - closing the read half costs at least one safety rule, plus a guard audit, in a task that is already larger than planned (addendum §7).
   This is a judgement. If you would rather close it now, option 2 is the one to build.

### What to build

1. **No change** to `server/db-logins.ts` (`loginProblems`, `REQUEST_MEMBERSHIP`) or to `tests/integration/table-guard.test.ts` (the membership and policy-shape assertions).
2. **`tests/unit/public-link-sql.test.ts`** (new). It reads `server/public-links.ts` and checks that:
   - the tables after `from` / `join` in its SQL are within `signed_link`, `estimate_version`, `company`, `agreement`, `evidence`, `project`, `property`, `estimate_document`, `agreement_document` and `agreement_signature`;
   - the only `${…}` inside SQL text is `ISO_US(…)`;
   - nothing from `req` is put into SQL text.
   A new route that reads `contact`, `membership` or `audit_event` then fails CI and forces the decision above.
3. **`tests/integration/t13-public-link.test.ts`**: one company, two projects with different addresses and approved versions, and a link for project 1. Add this if it is not there yet. Then:
   - `GET` shows only project 1's property line;
   - `GET /files/<project 2's quote sha256>` answers 403 `wrong_audience`;
   - `/sign` with project 2's contract hash answers 409 `document_mismatch`.
4. **Records.** In CURRENT_STATE and the T13 task record, narrow F-D to "read half accepted for the pilot". Add:
   - the closing trigger;
   - the chosen design (restrictive `link_reads` policies in two exact shapes, the table-guard change described above, the start-up check unchanged);
   - the guard tables the allowlist must cover (`agreement_signer`, `agreement_return_file`, `delivery`, `membership`, plus the ten above).
5. **F-F** (hide `signed_link.token_sha256` from request SQL) stays optional. A hash alone does not open a link.

**How Rooftec differs.** Not from the vendors. From the OWASP baseline, yes, as described in "Why" above.

**Confidence: medium.** High on what the vendors show homeowners and on their silence about database isolation. Medium on accepting the gap, because the baseline points the other way.

---

## Open questions for you

1. **F-A:** Should an agreement cancelled within the SD or FTC window lift the `version_accepted` block for that project? The accepted version itself would never change. Until you decide, a homeowner who cancels and then picks another option needs a new Project on the same Property.
2. **F-D:** Do you accept the database read half for the pilot (my choice)? Or close it now with restrictive per-link policies, which changes table-guard's one-shape rule into two exact shapes?
3. **F-C:** Nothing for you to decide. The Caddyfile change is a deploy change outside the plan's file list, which you approved as part of the plan's tasks. It needs the host check at the next deploy.

## Sources

### AccuLynx (vendor)

- https://acculynx.com/guide-to-financial-worksheets-in-acculynx/
- https://acculynx.com/financial-worksheet-acculynx/
- https://apidocs.acculynx.com/reference/getestimatesforjob.md
- https://apidocs.acculynx.com/reference/getfinancialsforjob.md
- https://apidocs.acculynx.com/reference/getworksheetamendmentsbyid.md
- https://acculynx.com/spring-2026-product-updates/
- https://acculynx.com/smarter-docs/ (formerly /smartdocs/)
- https://acculynx.com/acculynx-roofing-software-product-updates/
- https://acculynx.com/spring-2024-product-updates/
- https://acculynx.com/roofing-documents/
- https://acculynx.com/esign-software/
- https://acculynx.com/acculynx-customer-portal-for-roofing-contractors/
- https://acculynx.com/features/customer-portal-software/
- https://acculynx.com/new-enhancements-to-the-acculynx-customer-portal
- https://acculynx.com/2022-recap/
- https://acculynx.com/acculynx-guide-to-invoice-worksheets/
- https://acculynx.com/data-security-trust/
- https://trust.acculynx.com/ (JavaScript-only; not readable)
- https://acculynx.com/ditch-file-cabinet-5-ways-reduce-contract-paperwork/ (2017 marketing post)

### Roofr (vendor)

- https://help.roofr.com/en/articles/15588886-how-to-create-a-roofr-proposal-template
- https://help.roofr.com/en/articles/15589052-how-to-customize-your-roofr-proposal
- https://help.roofr.com/en/articles/15525824-how-to-create-a-roofr-proposal
- https://help.roofr.com/en/articles/15589435-featured-how-to-manage-change-orders
- https://roofr.com/help/how-to-update-a-signed-proposal (301 to the change-orders article)
- https://www.youtube.com/watch?v=GADbR96ztpc
- https://help.roofr.com/en/articles/15605891-how-to-manage-roofr-job-cards
- https://help.roofr.com/en/articles/15647213-how-to-use-roofr-payments
- https://help.roofr.com/en/articles/15647520-how-to-manage-roofr-invoices
- https://help.roofr.com/en/articles/15646650-how-to-use-roofr-pdf-signer
- https://academy.roofr.com/lesson-videos/sending-proposals
- https://roofr.com/proposals
- https://roofr.com/release-notes
- https://roofr.com/product-blog/pdf-signer-turn-paperwork-into-progress
- https://roofr.com/privacy
- https://zapier.com/apps/roofr/integrations
- https://wellfound.com/jobs/4718841-senior-security-engineer (reported)

### Other reports and comparators

- https://contractortoolstack.com/software/acculynx/ (third party)
- https://www.onespan.com/blog/onespan-sign-developer-session-authentication-token-and-signing-url-part1
- https://support.jobnimbus.com/how-do-i-share-records-with-people-who-are-not-on-my-jobnimbus-team
- https://support.jobnimbus.com/i-sent-an-estimate-to-be-signed-but-the-link-has-expired.-why-did-this-happen (Legacy Estimates only)
- https://intercom.help/companycamapp/en/articles/6828401-how-to-share-photos-in-companycam
- https://intercom.help/companycamapp/en/articles/6828444-inviting-a-guest-to-a-project

### E-signature baseline

- https://developers.docusign.com/docs/esign-rest-api/reference/envelopes/envelopeviews/createrecipient/
- https://community.docusign.com/esignature-111/how-to-extend-the-validity-of-the-docusign-link-24751
- https://www.docusign.com/blog/dsdev-implementing-docusign-recipient-authentication
- https://developers.hellosign.com/docs/embedded-signing/walkthrough/
- https://help.dropbox.com/share/signature-request-link-invalid
- https://help.dropbox.com/security/dropbox-sign-signer-access-codes
- https://helpx.adobe.com/sign/web/settings-configuration/security-settings/adobesign-document-link-expiration.html
- https://github.com/documenso/documenso/blob/main/packages/lib/jobs/definitions/emails/send-signing-email.handler.ts
- https://docs.documenso.com/docs/users/documents/advanced/recipient-expiration
- https://github.com/documenso/documenso/blob/main/packages/lib/types/document-auth.ts
- https://docs.onespan.com/docs/authentication-tokens

### Standards and Caddy

- https://github.com/OWASP/ASVS/blob/master/5.0/en/0x23-V14-Data-Protection.md
- https://github.com/OWASP/ASVS/blob/master/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md
- https://github.com/OWASP/ASVS/blob/master/5.0/en/0x12-V3-Web-Frontend-Security.md
- https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html
- https://www.rfc-editor.org/rfc/rfc9700.txt
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referer
- https://www.postgresql.org/docs/current/sql-createpolicy.html
- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://caddyserver.com/docs/caddyfile/directives/log
- https://caddyserver.com/docs/logging
- https://caddyserver.com/docs/caddyfile/directives/header
- https://caddyserver.com/docs/caddyfile/directives/log_skip
- https://caddyserver.com/docs/caddyfile/options
- https://caddy.community/t/header-filters-case-sensitive/18812
- https://dunglas.dev/2022/04/caddy-logging-security-improvements

### Research notes and raw pages

The researchers' working notes, the fetched pages and the Caddy v2.11.9 test configurations and logs were session working files and are not kept in git. The cited pages above are public.

## Appendix: evidence from Carson's teardown notes (2026-11-07, 13:09–13:43 UTC)

Carson shared this session on 2026-11-07 ("there are more notes on acculynx and roofr that you can use if it helps with any decisions").
That session read public pages only (no accounts). Its files were in its own container; the texts below were rebuilt from its transcript
in the T13 session. Labels: D = vendor docs or API spec, D(obs) = observed headers/HTML,
M = marketing, R = review, I = inference.

### F-A (another version after one is accepted)
- AccuLynx: "the estimate is a sales artifact (many per job). The Financial Worksheet is the contract-of-record (one per job), seeded by
  'syncing your primary estimate'. After approval, changes become Amendments: change order, discount, new section, insurance claim,
  supplement, upgrade, or work not doing." (M/D, acculynx.com/financial-worksheet-acculynx/, /guide-to-financial-worksheets-in-acculynx/)
  Users without permission "submit for approval". Every post-sale change gets its own approval (teardown summary).
- Roofr: proposal states draft -> sent -> viewed -> signed/won | lost | expired. Change orders "Only from a won proposal. Details are
  pulled from the original"; the CO "shows original, change and new total"; customer signs the CO by email or text. Change orders are
  child records of a won proposal (API path api/proposal/{id}/.../change-orders/{id}, D(obs)). (help.roofr.com change-orders article,
  release notes 7.5)
- Roofr nuance: Zapier trigger "Proposal Total Adjusted: Triggers when a marked as won proposal has its total adjusted" (a won total moves
  through COs); managers can edit paid invoices (Apr 2026) - Rooftec is deliberately stricter (invariant 2).

### F-C (link token, headers)
- Roofr main app: X-Frame-Options DENY and CSP frame-ancestors 'self' (D(obs) on app.roofr.com/login). Its Instant Estimator page is
  deliberately frameable (no XFO/CSP) because it is an embeddable widget.
- Roofr: a custom Segment middleware redacts token, key, password and code URL parameters before analytics (D(obs)).
- Roofr: an expired proposal link shows "This proposal has expired"; the contractor can extend and resend. Proposal settings include an
  expiration date. Resend keeps the active signature request (release 7.3).
- AccuLynx: the email payment request carries an AccuPay link that is "disabled if the email is forwarded" (M).
  E-signature is via eSignLive (OneSpan) inside the paid Smart(er) Docs add-on, with "signature reminders and expirations" (M).
- Teardown recommendation 1: "Security headers before T13's signing page. Right now another website could embed the signing page and
  trick a customer into clicking 'Sign'. Both competitors block that; Rooftec doesn't yet."
- Rooftec today (checked 2026-11-07 on 5286674): no X-Frame-Options or frame-ancestors anywhere (server/, app/, deploy/Caddyfile);
  public-links.ts sets Referrer-Policy no-referrer; Caddyfile sets Referrer-Policy strict-origin-when-cross-origin unconditionally
  (overwrites the app's no-referrer) and has a bare `log` (logs request headers).

### F-D (what a link can read)
- AccuLynx Customer Portal (paid add-on): "branded, with automatic invites. It shows job status, appointments (per-event
  sharedWithCustomerPortal flag), documents, billing, financing, payments and messages. The contractor controls what is shared."
  (M, acculynx.com/features/customer-portal-software/; the flag is D in the API spec)
- Roofr: "The customer always gets a signed copy." Deleting a proposal deletes its metrics, but "Customers will still have access to
  their signed proposals" (D, help center). CC recipients and co-signers receive the proposal only after the main customer signs.
- Neither publishes how customer access is isolated. Roofr is hiring its first security engineer to own "NIST CSF 2.0, SOC 2, and
  CCPA/CPRA" (I: no SOC 2 yet). AccuLynx support articles were blocked (403).

### Other teardown items that touch T13 (not one of the three decisions)
- Item 4: a named list of business events (quote sent, signed, payment recorded) before T13, so T17 reads stored events.
- Item 3: stage timing stored, not dug out of the audit log (T17).
- Decision for Carson (not delegated): change-order kinds (scope change, hidden condition, supplement, credit) - T15.
