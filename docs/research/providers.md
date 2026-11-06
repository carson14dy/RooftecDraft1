# Provider landscape (informational): e-sign, payments, measurement imports, imagery, solar

**Informational; no provider selected or authorized.** The plan forbids opening accounts, signing contracts and sending anything. Every source is a public, read-only page retrieved 2026-11-02 between 02:53 and 03:06 UTC. No account, key, API call or metered request was used. Prices are published list prices, not quotes, budgets or selections. Where a page was blocked, the table says so.

## What this means for the plan

Each reviewed e-sign and payment provider offers a test path, whether a sandbox, a test mode or a sandbox key [RC-01, RC-05, RC-09, RC-14, RC-16, RC-21]. Each also documents completion or payment events [RC-07, RC-10, RC-13, RC-17, RC-18, RC-22]. These are availability facts. They do not show that any output is legally valid, and none of them is a test of delivery. Audit evidence differs. DocuSign and Dropbox Sign document a completion certificate or audit trail. PandaDoc limits its audit trail API to administrators. Documenso's webhook check is a plain shared secret [RC-04, RC-08, RC-11, RC-13].

Imagery and roof geometry carry tighter terms. As published, Google Street View cannot be stored or shown on the same screen as a non-Google map [RC-29]. Google's Solar API terms list energy-system uses and do not list roofing estimates [RC-34]. Nearmap and Vexcel require deletion on termination, and Vexcel caps stored downloads at one week [RC-36, RC-37].

For measurement reports, Hover and EagleView publish machine-readable formats [RC-24, RC-25]. Roofr has no documented machine format, and iRoofing's XML export has no published schema [RC-26, RC-28]. No reviewed term settles whether a contractor's imported report may be stored in MERK. That rights question stays open for every vendor.

## E-sign (Decision 15)

Sandbox availability, webhook evidence, audit trail and terms sit in separate columns. A sandbox result is not a validity finding. A listed event is not a delivery test. Prices are quoted from extracted page text, with spacing around currency symbols normalized.

| Provider | Sandbox availability | Webhook evidence | Audit trail or certificate | Published price (retrieved UTC) | Terms and license notes |
|---|---|---|---|---|---|
| DocuSign eSignature API | Free developer account. It runs a "non-production (demo) environment". Envelopes sent from it are "not valid for legal purposes". Going live means promoting the integration key to production [RC-01]. | Connect events include "envelope-completed" and "recipient-completed". Failed deliveries retry with exponential back-off. Signatures are HMAC-SHA256 in "X-Docusign-Signature-N" headers [RC-03]. | Certificate of Completion is retrievable as a PDF with documentId "certificate", or inside the "archive" ZIP. Its field contents were not seen on an official page [RC-04, partial]. | Starter "$50 /month", "$600 billed annually", "Starting amount of 40 envelopes/month". Intermediate "$300 /month", "$3,600 billed annually", 100 envelopes/month. Advanced "$480 /month", "$5,760 billed annually". Enhanced: "Contact Sales", "5-user minimum". Retrieved 2026-11-02 02:55 UTC [RC-02]. | Whether Connect is included in each tier is not stated [RC-02]. The older pricing URL returned HTTP 404 [RC-02]. |
| Dropbox Sign API | "test_mode" works "even from a free account". Test requests are "not legally binding" and watermarked. Test mode allows 10 requests per minute. Production sends return HTTP 402 without a paid plan [RC-05]. | Callbacks include signature_request_signed, signature_request_all_signed and signature_request_downloadable. event_hash is HMAC-SHA256 of event_time plus event_type, keyed with the API key. The endpoint must reply "Hello API Event Received". Retries run up to 6 times. Events "may arrive out of order" and can repeat [RC-07]. | Audit trail is appended to executed requests, with timestamps, IP addresses and a SHA-256 document hash. "Just Me" self-signed documents have none [RC-08]. | Essentials "Starting at 50 signature requests / mo." At 50 requests with yearly billing the page shows "$75 USD / mo" and "$900 USD billed yearly". Standard "$250 USD / mo" and "$3,000 USD billed yearly" at 100 requests. Premium "Get a custom quote". Test mode "Free". Retrieved 2026-11-02 03:05 UTC [RC-06, partial]. | The "$15 USD" and "$180 USD" strings repeat under every tier and are not Essentials prices [RC-06]. |
| PandaDoc API | No separate sandbox environment. A "Sandbox API Key" comes with the free trial. Listed availability: "Enterprise plan, Business plan" [RC-09]. | Events "document_state_changed" (status "document.completed"), "recipient_completed" and "document_completed_pdf_ready". "recipient_completed" does not mean the document is complete. Payloads are HMAC-SHA256 of the body with a shared key, sent in a "signature" query parameter. "X-PandaDoc-Webhook-Event-Id" supports de-duplication [RC-10]. | Audit trail API for workspace administrators only, with timestamps, IP addresses and user identity. Signature certificate on the last PDF page only for signed or initialed documents. None for manually completed documents [RC-11]. | Blocked. The API pricing page returned HTTP 429 at 03:00 UTC. The verifier reports a bot-challenge page, not a true rate limit [RC-09]. | The signature sits in the URL query string, which affects log hygiene [RC-10]. Completed documents stay available to signers for 6 months [RC-11]. |
| Documenso | Hosted demo (staging) environment that "replicates the production environment", with test card 4242 4242 4242 4242 [RC-14]. Free hosted plan allows 5 documents per month [RC-12]. | Events include DOCUMENT_COMPLETED, DOCUMENT_SIGNED and DOCUMENT_RECIPIENT_COMPLETED. Verification is a plain secret in the X-Documenso-Secret header, not an HMAC of the payload [RC-13]. | Completed PDFs carry an X.509 digital seal, optionally with a timestamp from a Time Stamping Authority [RC-14]. Appended certificate or audit-log pages were found only on a third-party mirror, so they are unconfirmed [RC-14, partial]. | Free "$0", "5 documents per month". Individual "$25 per/month", "$300 billed yearly". Teams "$40 per/month", "$480 billed yearly", "Includes 5 users. Additional users $8 per month". Platform "$250 per/month", "$3,000 billed yearly". Retrieved 2026-11-02 02:57 UTC [RC-12]. | AGPL-3.0 [RC-12]. Self-hosting needs a generated signing certificate. Enterprise features need a license key. The self-hosting page lists PostgreSQL, SMTP and S3-compatible storage as configuration topics. It does not say on that page that SMTP and S3 are required [RC-12, corrected]. |

Webhook authenticity differs. DocuSign, Dropbox Sign and PandaDoc document HMAC signatures [RC-03, RC-07, RC-10]. Documenso uses a shared secret [RC-13]. Dropbox Sign warns that events can repeat, and PandaDoc supplies an event ID for de-duplication, so handlers must be idempotent [RC-07, RC-10]. No sample certificate or webhook was produced in this pass. The next step is a later, authorized sandbox test [RC-04, RC-14].

## Payments (Decision 16)

Stripe and Square both document test environments and signed webhooks. Square's processing prices could not be retrieved. The findings point to Invoicing over Payment Links for deposit and balance workflows [RC-19]. Each product has a gate. Stripe Invoicing needs hosted partial payments enabled [RC-19]. Square installments need the paid Invoices Plus plan [RC-22, RC-23].

| Item | Stripe | Square |
|---|---|---|
| Test environment | Sandboxes: "the payments you create aren't processed by card networks or payment providers." Disputes and refunds can be simulated. Real card details are barred in test mode [RC-16]. | Free "isolated server environment" at connect.squareupsandbox.com, with up to 10 test accounts beyond the default. Sandbox invoices limit total attachments to 1 KB [RC-21, RC-22]. |
| Webhook evidence | Stripe-Signature header: a timestamp plus v1 HMAC-SHA256 of the timestamp and payload, keyed with the endpoint secret. Default tolerance is 5 minutes. "Don't use a tolerance value of 0" [RC-17]. | x-square-hmacsha256-signature header, an HMAC-SHA-256 keyed with the subscription's signature key. The page does not spell out how the notification URL and raw body are combined, so use the SDK helper or confirm the order [RC-21, corrected]. Retries run for up to 24 hours [RC-21]. |
| Payment state events | invoice.paid, invoice.payment_failed, invoice.overdue, payment_intent.partially_funded, charge.dispute.created, charge.dispute.funds_withdrawn, charge.refunded, refund.created, refund.failed [RC-18]. invoice.paid also fires when an invoice is marked paid out of band, so provenance must be recorded [RC-18]. | invoice.payment_made, invoice.refunded, invoice.scheduled_charge_failed, payment.updated, refund.updated, dispute.created and dispute.state.changed [RC-22]. Status: documented, not exercised. |
| Partial payments and installments | Invoicing accepts "multiple, smaller payments" through a separate PaymentIntent, up to the amount remaining. Hosted-page partial payments must be enabled in invoice settings. Not supported for subscription invoices charged automatically [RC-19, corrected]. Payment Links do not support partial payments or payment plans [RC-19]. | Up to 12 installment payments, with or without a deposit, "supported only with an Invoices Plus subscription". BANK_ON_FILE "cannot be set using the Invoices API" [RC-22]. The Invoices Plus price could not be read [RC-23]. |
| Published pricing (retrieved UTC) | Retrieved 2026-11-02 02:57 and 03:03 UTC [RC-20]. "2.9% + 30¢ per successful transaction for domestic cards"; "+ 0.5% for manually entered cards"; "+ 1.5% for international cards". ACH Direct Debit "0.8%" with a "$5.00 cap". Post-payment invoices "0.4% on transaction total" with a "$2.00 cap per invoice". Invoicing Starter "0.4% Per paid invoice"; Plus "0.5% Per paid invoice". Payment Links "Included at no additional charge for businesses on standard payments pricing". Disputes "$15.00 for each dispute you receive" and "$15.00 for each dispute you respond to manually". The page says the countered fee is returned on won disputes and is silent on the received fee [RC-20, corrected]. Instant Payouts "1.5%", with a minimum fee of 50¢. | Blocked. squareup.com pricing pages returned HTTP 429 on two attempts, at 02:55 and 02:57 UTC [RC-23]. Processing rates and the Invoices Plus price are unknown. |
| Notes | The page shows US English and USD but does not label itself as US pricing [RC-20]. | The Invoices API is the documented route for deposit and balance tracking, gated by a paid plan [RC-22]. |

## Measurement report imports (Decisions 5 and 13)

A documented export format does not decide whether a contractor may import a vendor's report. The table keeps format, API access and terms apart.

| Vendor | Documented formats | API or partner access | Terms relevant to import | Status |
|---|---|---|---|---|
| EagleView | ESX is an optional add-on with a Roof or Full House Report, downloaded from the delivery email or Order History [RC-24]. The verifier found a public index listing a Measurement Orders API that returns "PDF, XML, JSON, DXF, JPG" [RC-24, batch 2 re-check 03:34:28 UTC]. | The developer portal is a JavaScript page in the original fetch. Its public text index links the API docs and sandbox hosts [RC-24]. | Report terms allow "internal use only", no reproduction or redistribution "outside of your company", and no modification "in any way" [RC-24]. Contractors "agree to always conduct a preliminary site survey" [RC-24]. The terms do not address third-party software or API use [RC-24]. | Partial. Capabilities documented; rights unresolved. |
| Hover | PDF, JSON (full_json, summarized_json, sketch_json, roof_lines, paint_measurements), XLSX, SKP, ESX, XML 3D and FML [RC-25]. XML 3D carries no deprecation notice; Hover recommends the version=v2 parameter [RC-25, corrected]. Pricing: Starter "PDF, ESX only"; Pro "$999/year"; Business "$2,999/year"; Enterprise "Custom pricing". Retrieved 2026-11-02 03:00 UTC [RC-25]. | Public REST API with OAuth 2.0 and webhooks [RC-25]. The pricing page lists API access as "Included in plan" on all four tiers, including Starter [RC-25, corrected]. Contractor-level access still needs confirmation. | Terms posted 05/11/2026 bar making "the Hover Platform, including any Hover Data, available to any third-party other than as expressly permitted" and using Hover Data "to build or promote a product or service competitive to Hover" [RC-25]. | Verified as documentation. Third-party clause and contractor access open. |
| Roofr Reports | ESX add-on "adds $10 to your report order", total "under $31, regardless of roof size", delivered "in as little as 3 hours". Help center: best effort within 24 hours during BETA, and it needs the highest-resolution imagery [RC-26]. PDF, XML and API are not documented on fetched pages [RC-26]. | None found [RC-26]. | Terms, last updated January 22, 2024: use "for your own internal, personal use" and not for a third party. Scraping is barred, and so is copying or storing "any significant portion of the Content" [RC-26]. | Partial. |
| GAF QuickMeasure | Blocked. The gaf.com page returned HTTP 403 "Access Denied" from Akamai. Formats are unknown [RC-27]. | Unknown [RC-27]. | Unknown [RC-27]. | Blocked. |
| iRoofing | Site says users can "review, export, or share" reports, with no format named. App Store release 3.9.12: "Now you can export your iRoofing measurements into XML." No schema is published [RC-28]. | None found [RC-28]. | Android EULA, February 2017, bars reverse engineering and "derivative works of the Application". The verifier notes this covers the software, not measurement data, so rights to exported XML remain open [RC-28]. | Partial. |

EagleView's developer portal is a JavaScript page. The verifier found its public text index and documented formats. The open question for EagleView is contractual, not technical [RC-24].

## Front-of-house imagery

These sources bear on Decisions 3 and 21. Terms, coverage and the layout in the approved mock are separate questions. Coverage and image dates were not tested for Street View or Mapillary.

### Google Street View

| Clause | Published text | Source |
|---|---|---|
| Storage | "(i) pre-fetch, index, store, reshare, or rehost Google Maps Content outside the services" [RC-29]. | Maps Platform Terms, last modified 2026-08-26, retrieved 2026-11-02 02:55 UTC. |
| Caching | "Customer will not cache Google Maps Content except as expressly permitted under the Maps Service Specific Terms." [RC-29] | Same page. |
| Same screen | Customer will not "(ii) display Street View imagery and non-Google Maps on the same screen" [RC-29]. | Same page. |
| Exception | "you can store panorama ID values indefinitely" [RC-29]. Service terms, last modified 2026-10-28, permit caching of pano_ID [RC-29]. | Street View policies page and service terms, retrieved 2026-11-02 02:55 UTC. |
| Price | "Static Street View ... 10,000 [free] ... $7.00" per 1,000 events [RC-29]. | Pricing page, retrieved 2026-11-02 03:03 UTC. |
| Delete on termination | No delete-on-termination clause appears in the quoted passages [RC-29]. | Not applicable. |

As published, a Street View photo cannot be stored with a property record. It also cannot sit beside the MapLibre and OpenFreeMap basemap in the approved mock [RC-29]. The verifier confirmed the quoted text [RC-29].

### Mapillary

Mapillary's Terms, effective 2024-02-15, make other users' content subject to the "Creative Commons Share Alike (CC BY-SA) license". The verifier found that phrase links to CC BY-SA 4.0 [RC-30]. Developer use requires registering the app for a client_id. Products must "materially supplement those provided via the Mapillary Services". A visible Mapillary logo with a link back is required. Commercial use is limited to listed purposes [RC-30]. The help-center license article returned a bot wall (HTTP 403), so the license was read from the Terms alone [RC-30]. Coverage, image dates and building match were not checked. Checking them needs an API call, and app registration is currently prohibited [RC-30]. Status: not run.

### Bing Streetside and Azure Maps

Microsoft's notice says: "Beginning June 30, 2024, no new customers can license Bing Maps for Enterprise." Services and product support end June 30, 2028 [RC-31]. The Azure Maps migration table has no Streetside row. The table is labeled "high-level", so its silence is not a formal statement [RC-31, corrected]. On the published record, Bing Streetside is not a viable new integration [RC-31]. The verifier found the older Microsoft URL now redirects to a May 2024 Bing Maps blog post, which is the live source.

## Google Solar API (Decision 23 and screening)

Access, production-use rights and coverage sit on separate rows. The rights row decides whether a use is allowed. The coverage row only says where the data is published. No account, key or API call was used.

| Dimension | Finding | Status |
|---|---|---|
| Access and data | buildingInsights returns per-segment pitchDegrees, azimuthDegrees and planeHeightAtCenterMeters, plus stats.areaMeters2. Google describes that area as "the roof area (accounting for tilt), not the ground footprint area." It also returns imageryDate, which is "approximate", and imageryQuality. dataLayers returns DSM, RGB, mask, flux and hourly shade GeoTIFF URLs [RC-32]. | Documented. Not called. |
| List prices | Solar API Building Insights "10,000 $10.00 $5.00 $4.50 $4.00 $3.50" per 1,000 events. Enterprise Solar API Data Layers "1,000 $75.00 $37.50 $33.75 $30.00 $26.25" per 1,000. Limit of 600 queries per minute. NOT_FOUND responses are free but count toward limits [RC-33]. Retrieved 2026-11-02 03:03 UTC and 02:57 UTC. | Verified as list price. |
| Production-use rights | Use is limited to "(a) to determine the feasibility of installing energy systems", "(b) to design or install an energy system, or (c) for a Downstream Transaction" [RC-34]. Cached Solar Data must be deleted after "up to 30 consecutive calendar days", except fixed media for a Downstream Transaction [RC-34]. Roofing estimates are not a listed use. The policy page adds that Solar results shown on a map must appear on a Google Map [RC-34]. | Unresolved. |
| Coverage | At documentation level, Sioux Falls lies inside the HIGH and MEDIUM coverage polygons in the 20260506 files, last modified 2026-05-13 [RC-35]. Google says: "The data shown here is an approximation of the exact coverage. You may encounter a 404 error in certain areas." [RC-35]. Per-building availability was not tested. | Verified for the pilot city, at documentation level. |

Recommendation: have counsel read Service Specific Terms section 20.1 against a roofing estimate before any Solar API key is created [RC-34]. Keep Solar roof geometry out of roofing estimates until then.

## Nearmap and Vexcel terms headlines

Access, production-use rights and coverage stay apart here too. Neither vendor publishes a price [RC-36, RC-37]. Vexcel lists a "Sandbox Evaluation" that routes to a demo request [RC-37]. Coverage was not tested.

| Vendor | Constraint | Published text | Source |
|---|---|---|---|
| Nearmap | Advanced export retention | "the Customer may continue to retain any such Advanced Export data until the Agreement expires or is terminated. Following termination... the Customer must delete, destroy or return to Nearmap all exported data" [RC-36]. | Product-specific terms, retrieved 2026-11-02 02:55 UTC. |
| Nearmap | Format conversion | Changing the file format "remains Nearmap Data in general and is not considered a Derivative Work" [RC-36]. | Same page. |
| Nearmap | DSM and True Ortho API caching | Caching is permitted "during the Subscription Term only", and "must delete and destroy all 3D data" on expiration or termination [RC-36]. | Same page. |
| Nearmap | AI attributes | "must not use AI Attributes as training datasets". The verifier notes the clause targets training that lets the licensee run models without Nearmap [RC-36]. | Same page. |
| Nearmap | ArcGIS Image | Permitted ML outputs may be used after termination "but not any Nearmap Data" [RC-36]. | Same page. |
| Vexcel | Use | License "solely for Licensee's Internal Use" [RC-37]. | EULA, retrieved 2026-11-02 03:00 UTC. |
| Vexcel | Derivatives | "Derivatives" excludes "any portion of the images or pixels themselves" and "any vectorized representations or similar derivatives of the Product" [RC-37]. | Same page. |
| Vexcel | Storage | Licensee "shall not store Product or Modified Product in its internal database for more than one week after downloading" [RC-37]. | Same page. |
| Vexcel | Termination | "Upon termination of the Agreement, Licensee must destroy all downloaded Product, Modified Product, and Derivatives" [RC-37]. | Same page. |
| Vexcel | AI | AI input only "in a private instance of such program" [RC-37]. | Same page. |
| Vexcel | Access and price | "Sandbox Evaluation" is listed. No public price [RC-37]. The EULA is labeled "September 2025" and has no effective-date clause [RC-37, corrected]. | Platform and EULA pages. |

Read across: both vendors require exported or downloaded data to be deleted or destroyed at termination [RC-36, RC-37]. Vexcel's definition also excludes vectorized representations from "Derivatives", so traced roof geometry is outside the permission as published [RC-37].

## South Dakota UETA note

Background only; not legal advice. South Dakota's Uniform Electronic Transactions Act is SDCL chapter 53-12, "Electronic Transactions" (SL 2000, ch. 225). Under 53-12-13, no record or signature may be denied legal effect "solely because it is in electronic form." Under 53-12-16, an electronic signature satisfies a law that requires a signature. Under 53-12-9, a party may refuse other electronic transactions, and that right "may not be waived by agreement" [RC-15]. The statute text was verified, and it bears on the pilot's contracts, since plan v16 places the pilot in Sioux Falls, SD (opening paragraph, line 14 of the repo file). Nothing here shows that any provider's output is valid, and the contract-specific rules still need qualified review.

## Questions only Carson can answer

Decision for Carson: answer these before any provider is selected or any account is opened.

1. For e-sign (Decision 15): is a self-hosted AGPL option (Documenso) acceptable operationally, or do you prefer a hosted vendor with a certificate of completion and HMAC-signed webhooks (DocuSign, Dropbox Sign, PandaDoc)? Which matters more at pilot scale: lowest monthly cost or strongest audit evidence?
2. For payments (Decision 16): do you expect deposit-then-balance invoices with installments (Square requires Invoices Plus; Stripe uses separate PaymentIntents), and do you want ACH/bank payments at launch (Stripe lists 0.8% capped at $5; Square's API cannot set bank-on-file auto-pay)?
3. Which measurement vendors do you or your crews actually buy from today (EagleView, Hover, Roofr, GAF QuickMeasure, iRoofing), and in which form do you receive them (PDF, ESX, XML, JSON)? Can you supply one anonymized sample report per vendor for schema sampling in a later authorized task?
4. Front-of-house imagery: given Google's rule against showing Street View beside a non-Google map and against storing images, would you accept (a) a Mapillary photo with CC BY-SA attribution when available, (b) a crew-taken photo as the default, or (c) an "unavailable" state, rather than Google Street View?
5. Google Solar API: do you intend MERK's solar workflow to produce energy-system proposals (within Google's permitted uses), and are you comfortable keeping Solar roof geometry strictly inside the solar workflow until counsel confirms whether roofing estimates qualify?
6. Nearmap/Vexcel: are you willing to accept delete-on-termination terms for premium imagery and exports (Vexcel also caps stored downloads at one week), or should premium imagery stay view-only inside Projects?

## Decisions this informs

- Decision 15 (e-sign): RC-01 to RC-15. The UETA note also bears on this decision.
- Decision 16 (payments): RC-16 to RC-23.
- Decisions 5 and 13 (measurement report imports): RC-24 to RC-28. The Solar findings RC-32, RC-34 and RC-35 also cite Decision 5.
- Decisions 3 and 21 (front-of-house imagery): RC-29 to RC-31.
- Decision 23 (Google Solar API and screening): RC-32 to RC-35.
- Decisions 4 and 22 (Nearmap and Vexcel): RC-36 and RC-37. Decision 4 is also cited for the Street View, Mapillary and Solar terms [RC-29, RC-30, RC-34].
- Decisions 10, 11 and 24 (versioning, material recipes, affordability): cited by the findings for report formats and published prices [RC-02, RC-20, RC-24, RC-25, RC-33].

## Evidence ledger

Verdicts come from two verifier files. Batch 1 (verify_providers_b1.json) re-checked RC-01 to RC-18. Batch 2 (verify_providers_b2.json) re-checked RC-19 to RC-37, except RC-23 and RC-27, which have no verdict and are marked not re-verified. The status shown is after the verifier correction. Jurisdiction-only corrections to RC-15 and RC-35 were not applied, on the coordinator's instruction. Their statute text and Sioux Falls coverage findings stand as verified.

| Finding | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| RC-01 | Developer account is a non-production sandbox | verified | official_documentation | https://developers.docusign.com/platform/account/ | 2026-11-02T02:55:12Z | Not refuted (b1) |
| RC-01 | Developer account is a non-production sandbox | verified | official_documentation | https://ecom.docusign.com/plans/developer | 2026-11-02T02:55:12Z | Not refuted (b1); redirects to /plans-and-pricing/developer |
| RC-02 | DocuSign developer plan tiers and prices | verified | official_documentation | https://ecom.docusign.com/plans/developer | 2026-11-02T02:55:12Z | Not refuted (b1) |
| RC-02 | DocuSign developer plan tiers and prices | verified | blocked (HTTP 404) | https://www.docusign.com/products/pricing/api-plans | 2026-11-02T02:53:17Z | Not refuted (b1); 404 confirmed |
| RC-03 | Connect events, retries, HMAC headers | verified | official_documentation | https://developers.docusign.com/platform/webhooks/connect/event-triggers/ | 2026-11-02T02:55:12Z | Not refuted (b1) |
| RC-03 | Connect events, retries, HMAC headers | verified | official_documentation | https://developers.docusign.com/platform/webhooks/connect/ | 2026-11-02T02:55:12Z | Not refuted (b1) |
| RC-03 | Connect events, retries, HMAC headers | verified | official_documentation | https://developers.docusign.com/platform/webhooks/connect/hmac/ | 2026-11-02T03:03:37Z | Not refuted (b1) |
| RC-04 | Certificate of Completion retrievable by API | partial | official_documentation | https://developers.docusign.com/docs/esign-rest-api/how-to/download-envelope-documents/ | 2026-11-02T03:00:03Z | Not refuted (b1); partial kept |
| RC-04 | Certificate of Completion retrievable by API | partial | blocked | https://support.docusign.com/s/document-item?language=en_US&bundleId=gav1643676262430&topicId=aue1578456404923.html | 2026-11-02T02:55:24Z | Not refuted (b1); page is a loading shell |
| RC-05 | Dropbox Sign test_mode is free and returns 402 without a plan | verified | official_documentation | https://developers.hellosign.com/docs/overview.md | 2026-11-02T02:57:34Z | Not refuted (b1) |
| RC-06 | Dropbox Sign pricing page tiers | partial | official_documentation | https://sign.dropbox.com/api/pricing | 2026-11-02T03:05:34Z | Refuted (b1); placeholder prices removed; partial |
| RC-07 | Dropbox Sign callback events and verification | verified | official_documentation | https://developers.hellosign.com/api/manual-reference-pages/glossary/callbacks-events.md | 2026-11-02T02:57:34Z | Not refuted (b1) |
| RC-07 | Dropbox Sign callback events and verification | verified | official_documentation | https://developers.hellosign.com/docs/events/walkthrough.md | 2026-11-02T02:57:34Z | Not refuted (b1); page now at /docs/guides/events-and-callbacks/walkthrough.md |
| RC-08 | Dropbox Sign audit trail | verified | official_documentation | https://help.dropbox.com/security/dropbox-sign-audit-trail-overview | 2026-11-02T03:00:03Z | Not refuted (b1) |
| RC-08 | Dropbox Sign audit trail | verified | official_documentation | https://developers.hellosign.com/api/manual-reference-pages/glossary/security-compliance.md | 2026-11-02T03:02:13Z | Not refuted (b1) |
| RC-09 | PandaDoc sandbox key and availability | partial | official_documentation | https://developers.pandadoc.com/reference/sandbox.md | 2026-11-02T03:00:03Z | Not refuted (b1) |
| RC-09 | PandaDoc sandbox key and availability | partial | blocked (HTTP 429) | https://www.pandadoc.com/api/pricing/ | 2026-11-02T03:00:03Z | Not refuted (b1); 429 body is a bot challenge |
| RC-10 | PandaDoc webhook events and signature | verified | official_documentation | https://developers.pandadoc.com/docs/webhook-events.md | 2026-11-02T03:00:03Z | Not refuted (b1) |
| RC-10 | PandaDoc webhook events and signature | verified | official_documentation | https://developers.pandadoc.com/docs/webhook-verification.md | 2026-11-02T03:00:03Z | Not refuted (b1) |
| RC-11 | PandaDoc audit trail and certificate | verified | official_documentation | https://developers.pandadoc.com/reference/list-document-audit-trail.md | 2026-11-02T03:00:03Z | Not refuted (b1) |
| RC-11 | PandaDoc audit trail and certificate | verified | official_documentation | https://support.pandadoc.com/en/articles/9714781-signature-certificate-of-completed-documents | 2026-11-02T03:00:03Z | Not refuted (b1) |
| RC-12 | Documenso AGPL, self-hosting, hosted prices | verified; SMTP/S3 partial | official_documentation | https://raw.githubusercontent.com/documenso/documenso/main/LICENSE | 2026-11-02T02:55:24Z | Refuted in part (b1); SMTP/S3 element partial |
| RC-12 | Documenso AGPL, self-hosting, hosted prices | verified; SMTP/S3 partial | official_documentation | https://docs.documenso.com/developers/self-hosting | 2026-11-02T02:55:24Z | Refuted in part (b1); page now at /docs/self-hosting |
| RC-12 | Documenso AGPL, self-hosting, hosted prices | verified; SMTP/S3 partial | official_documentation | https://documenso.com/pricing | 2026-11-02T02:57:34Z | Refuted in part (b1); prices confirmed |
| RC-13 | Documenso webhook shared secret header | verified | official_documentation | https://docs.documenso.com/docs/developers/webhooks/events | 2026-11-02T03:03:37Z | Not refuted (b1) |
| RC-13 | Documenso webhook shared secret header | verified | official_documentation | https://docs.documenso.com/docs/developers/webhooks/verification | 2026-11-02T03:03:37Z | Not refuted (b1) |
| RC-14 | Documenso demo environment and X.509 seal | partial | official_documentation | https://docs.documenso.com/docs/developers/demo-environment | 2026-11-02T03:03:37Z | Not refuted (b1) |
| RC-14 | Documenso demo environment and X.509 seal | partial | official_documentation | https://docs.documenso.com/docs/concepts/signing-certificates | 2026-11-02T03:03:37Z | Not refuted (b1) |
| RC-14 | Documenso demo environment and X.509 seal | partial | prior_report | https://mintlify.com/documenso/documenso/concepts/signing-certificates | 2026-11-02T03:00:03Z | Not refuted (b1); not confirmed on official site |
| RC-15 | SDCL 53-12 statute text | verified (text) | official_documentation | https://sdlegislature.gov/api/Statutes/53-12.html | 2026-11-02T03:00:03Z | Refuted (b1) on jurisdiction framing only; not applied per coordinator; statute text verified |
| RC-15 | SDCL 53-12 statute text | verified (text) | official_documentation | https://sdlegislature.gov/api/Statutes/53-12-13.html | 2026-11-02T03:03:37Z | Same as above |
| RC-15 | SDCL 53-12 statute text | verified (text) | official_documentation | https://sdlegislature.gov/api/Statutes/53-12-16.html | 2026-11-02T03:03:37Z | Same as above |
| RC-15 | SDCL 53-12 statute text | verified (text) | official_documentation | https://sdlegislature.gov/api/Statutes/53-12-9.html | 2026-11-02T02:55:14Z | Same as above |
| RC-16 | Stripe sandbox and test mode | verified | official_documentation | https://docs.stripe.com/sandboxes.md | 2026-11-02T02:55:18Z | Not refuted (b1) |
| RC-16 | Stripe sandbox and test mode | verified | official_documentation | https://docs.stripe.com/testing.md | 2026-11-02T02:55:18Z | Not refuted (b1) |
| RC-17 | Stripe webhook signature and tolerance | verified | official_documentation | https://docs.stripe.com/webhooks.md | 2026-11-02T02:55:18Z | Not refuted (b1) |
| RC-18 | Stripe payment and refund event catalog | verified | official_documentation | https://docs.stripe.com/api/events/types.md | 2026-11-02T02:55:18Z | Not refuted (b1) |
| RC-18 | Stripe payment and refund event catalog | verified | official_documentation | https://docs.stripe.com/refunds.md | 2026-11-02T02:55:18Z | Not refuted (b1) |
| RC-19 | Stripe Invoicing partial payments | documented | official_documentation | https://docs.stripe.com/invoicing/partial-payments.md | 2026-11-02T02:55:18Z | Refuted (b2); status downgraded; hosted-page setting and subscription exclusion added |
| RC-19 | Stripe Invoicing partial payments | documented | official_documentation | https://docs.stripe.com/invoicing.md | 2026-11-02T02:55:18Z | Refuted (b2); status downgraded |
| RC-20 | Stripe published US standard pricing | verified | official_documentation | https://stripe.com/pricing | 2026-11-02T02:57:34Z | Not refuted (b2); minor wording corrections |
| RC-20 | Stripe published US standard pricing | verified | official_documentation | https://stripe.com/invoicing/pricing | 2026-11-02T03:03:37Z | Not refuted (b2); Plus rate source |
| RC-21 | Square sandbox and webhook signature | documented | official_documentation | https://developer.squareup.com/docs/devtools/sandbox/overview | 2026-11-02T02:57:34Z | Refuted (b2); status downgraded; hash concatenation order not stated |
| RC-21 | Square sandbox and webhook signature | documented | official_documentation | https://developer.squareup.com/docs/webhooks/step3validate | 2026-11-02T02:57:34Z | Refuted (b2); status downgraded |
| RC-21 | Square sandbox and webhook signature | documented | official_documentation | https://developer.squareup.com/docs/webhooks/overview | 2026-11-02T02:55:24Z | Refuted (b2); status downgraded |
| RC-22 | Square Invoices API and events | documented | official_documentation | https://developer.squareup.com/docs/invoices-api/overview | 2026-11-02T02:55:24Z | Refuted (b2); status downgraded |
| RC-22 | Square Invoices API and events | documented | official_documentation | https://developer.squareup.com/reference/square/webhooks | 2026-11-02T03:00:03Z | Refuted (b2); status downgraded |
| RC-23 | Square pricing pages | blocked | blocked (HTTP 429) | https://squareup.com/us/en/pricing | 2026-11-02T02:55:24Z | Not re-verified (no verdict) |
| RC-23 | Square pricing pages | blocked | blocked (HTTP 429) | https://squareup.com/us/en/payments/pricing | 2026-11-02T02:57:34Z | Not re-verified (no verdict) |
| RC-24 | EagleView ESX, report terms, developer portal | partial | official_documentation | https://www.eagleview.com/wp-content/uploads/2026/05/ESX-Files-Contractor-UserGuide.pdf | 2026-11-02T03:00:03Z | Refuted (b2); capability sub-claim corrected; rights partial |
| RC-24 | EagleView ESX, report terms, developer portal | partial | official_documentation | https://www.eagleview.com/terms/ | 2026-11-02T03:03:37Z | Refuted (b2); rights partial |
| RC-24 | EagleView ESX, report terms, developer portal | partial | unavailable | https://developer.eagleview.com/ | 2026-11-02T02:57:46Z | Refuted (b2); JavaScript shell |
| RC-24 | EagleView ESX, report terms, developer portal | partial | verifier re-check (not in original evidence) | https://developer.eagleview.com/llms.txt | 2026-11-02T03:34:28Z (batch 2 re-check) | Refuted (b2); lists Measurement Orders formats and API |
| RC-24 | EagleView ESX, report terms, developer portal | partial | official_documentation | https://www.eagleview.com/blog/streamline-estimates-in-xactimate-with-eagleview-reports-and-esx-files/ | 2026-11-02T03:00:03Z | Refuted (b2); ESX purchase confirmed |
| RC-25 | Hover deliverables, pricing, terms | verified | official_documentation | https://developers.hover.to/reference/measurements-and-deliverables | 2026-11-02T03:00:03Z | Refuted (b2); XML 3D deprecation claim removed; API listed as included |
| RC-25 | Hover deliverables, pricing, terms | verified | official_documentation | https://developers.hover.to/reference/get-esx-export | 2026-11-02T03:00:03Z | Refuted (b2); same correction |
| RC-25 | Hover deliverables, pricing, terms | verified | official_documentation | https://hover.to/pricing | 2026-11-02T03:00:03Z | Refuted (b2); same correction |
| RC-25 | Hover deliverables, pricing, terms | verified | official_documentation | https://hover.to/terms-of-use | 2026-11-02T03:02:13Z | Refuted (b2); same correction |
| RC-25 | Hover deliverables, pricing, terms | verified | blocked (proxy 502) | https://docs.hover.to/ | 2026-11-02T02:57:46Z | Refuted (b2); 502 again on re-check |
| RC-26 | Roofr ESX add-on and terms | partial | official_documentation | https://roofr.com/product-blog/order-esx-reports-directly-in-roofr | 2026-11-02T03:00:03Z | Not refuted (b2) |
| RC-26 | Roofr ESX add-on and terms | partial | official_documentation | https://help.roofr.com/en/articles/15525823-how-to-manage-esx-files | 2026-11-02T03:00:03Z | Not refuted (b2) |
| RC-26 | Roofr ESX add-on and terms | partial | official_documentation | https://roofr.com/terms | 2026-11-02T02:57:46Z | Not refuted (b2) |
| RC-27 | GAF QuickMeasure page | blocked | blocked (HTTP 403) | https://www.gaf.com/en-us/for-professionals/tools/quickmeasure | 2026-11-02T02:57:46Z | Not re-verified (no verdict) |
| RC-28 | iRoofing export and EULA | partial | official_documentation | https://iroofing.org/roof-measurements/ | 2026-11-02T03:03:37Z | Not refuted (b2) |
| RC-28 | iRoofing export and EULA | partial | official_documentation | https://apps.apple.com/us/app/id441840532 | 2026-11-02T03:05:34Z | Not refuted (b2) |
| RC-28 | iRoofing export and EULA | partial | official_documentation | https://iroofing.org/terms-of-use/ | 2026-11-02T02:57:46Z | Not refuted (b2) |
| RC-29 | Google Street View terms and pricing | verified | official_documentation | https://cloud.google.com/maps-platform/terms | 2026-11-02T02:55:24Z | Not refuted (b2) |
| RC-29 | Google Street View terms and pricing | verified | official_documentation | https://developers.google.com/maps/documentation/streetview/policies | 2026-11-02T02:55:24Z | Not refuted (b2) |
| RC-29 | Google Street View terms and pricing | verified | official_documentation | https://cloud.google.com/maps-platform/terms/maps-service-terms | 2026-11-02T02:55:24Z | Not refuted (b2) |
| RC-29 | Google Street View terms and pricing | verified | official_documentation | https://developers.google.com/maps/billing-and-pricing/pricing | 2026-11-02T03:03:37Z | Not refuted (b2) |
| RC-30 | Mapillary terms and license | verified | official_documentation | https://www.mapillary.com/terms | 2026-11-02T02:55:24Z | Refuted (b2); license version named by link (CC BY-SA 4.0); status unchanged |
| RC-30 | Mapillary terms and license | verified | official_documentation | https://www.mapillary.com/developer/api-documentation | 2026-11-02T02:57:40Z | Refuted (b2); same correction |
| RC-30 | Mapillary terms and license | verified | blocked (HTTP 403 bot wall) | https://help.mapillary.com/hc/en-us/articles/115001770409-Licenses | 2026-11-02T03:03:37Z | Refuted (b2); same correction |
| RC-31 | Bing Maps for Enterprise retirement | verified | official_documentation | https://www.microsoft.com/en-us/maps/bing-maps/discontinued-services | 2026-11-02T03:03:37Z | Not refuted (b2); now redirects to Bing Maps blog, May 2024 |
| RC-31 | Bing Maps for Enterprise retirement | verified | official_documentation | https://learn.microsoft.com/en-us/azure/azure-maps/migrate-bing-maps-overview | 2026-11-02T02:57:40Z | Not refuted (b2); table is labeled high-level |
| RC-31 | Bing Maps for Enterprise retirement | verified | inference | https://learn.microsoft.com/en-us/bingmaps/ | 2026-11-02T02:57:40Z | Not refuted (b2) |
| RC-32 | Solar API fields and data layers | documented | official_documentation | https://developers.google.com/maps/documentation/solar/reference/rest/v1/buildingInsights/findClosest | 2026-11-02T02:57:40Z | Refuted (b2); status downgraded; no live call |
| RC-32 | Solar API fields and data layers | documented | official_documentation | https://developers.google.com/maps/documentation/solar/data-layers | 2026-11-02T02:57:40Z | Refuted (b2); status downgraded |
| RC-32 | Solar API fields and data layers | documented | official_documentation | https://developers.google.com/maps/documentation/solar/building-insights | 2026-11-02T02:57:40Z | Refuted (b2); status downgraded |
| RC-33 | Solar API list prices and limits | verified | official_documentation | https://developers.google.com/maps/billing-and-pricing/pricing | 2026-11-02T03:03:37Z | Not refuted (b2) |
| RC-33 | Solar API list prices and limits | verified | official_documentation | https://developers.google.com/maps/documentation/solar/usage-and-billing | 2026-11-02T02:57:40Z | Not refuted (b2) |
| RC-34 | Solar API terms 20.1 and 20.2 | verified | official_documentation | https://cloud.google.com/maps-platform/terms/maps-service-terms | 2026-11-02T02:55:24Z | Not refuted (b2) |
| RC-34 | Solar API terms 20.1 and 20.2 | verified | official_documentation | https://developers.google.com/maps/documentation/solar/policies | 2026-11-02T02:57:40Z | Not refuted (b2) |
| RC-35 | Solar API coverage, documentation level | verified (documentation level) | observed_aggregate | https://developers.google.com/maps/documentation/solar/coverage/20260506_HIGH.geojson | 2026-11-02T03:04:29Z | Refuted (b2) on pilot-city framing; not applied per coordinator; documentation-level status kept |
| RC-35 | Solar API coverage, documentation level | verified (documentation level) | observed_aggregate | https://developers.google.com/maps/documentation/solar/coverage/20260506_MEDIUM.geojson | 2026-11-02T03:04:29Z | Same as above |
| RC-35 | Solar API coverage, documentation level | verified (documentation level) | official_documentation | https://developers.google.com/maps/documentation/solar/coverage | 2026-11-02T02:57:40Z | Same as above |
| RC-35 | Solar API coverage, documentation level | verified (documentation level) | official_documentation | https://developers.google.com/maps/documentation/solar/release-notes | 2026-11-02T03:02:13Z | Same as above |
| RC-36 | Nearmap product-specific terms | verified | official_documentation | https://www.nearmap.com/legal/product-specific-terms | 2026-11-02T02:55:24Z | Not refuted (b2); optional AI wording tightened |
| RC-37 | Vexcel pricing, EULA, sandbox | verified | official_documentation | https://vexceldata.com/ | 2026-11-02T02:55:24Z | Not refuted (b2); EULA date and login placement added |
| RC-37 | Vexcel pricing, EULA, sandbox | verified | official_documentation | https://vexceldata.com/eula/ | 2026-11-02T03:00:03Z | Not refuted (b2); same |
| RC-37 | Vexcel pricing, EULA, sandbox | verified | official_documentation | https://vexceldata.com/platform/ | 2026-11-02T03:00:03Z | Not refuted (b2); same |
| RC-37 | Vexcel pricing, EULA, sandbox | verified | official_documentation | https://vexceldata.com/tou/ | 2026-11-02T03:00:03Z | Not refuted (b2); same |
| RC-37 | Vexcel pricing, EULA, sandbox | verified | inference | https://www.google.com/search?q=Vexcel+Data+Program+pricing | 2026-11-02T03:00:03Z | Not refuted (b2); no rate card found |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
