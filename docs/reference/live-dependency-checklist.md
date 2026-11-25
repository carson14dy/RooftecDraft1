# Live-dependency checklist (T13, P04)

What T13's agreements, cancellation clocks, order hold and deliveries depend on before a real customer sees them. Plan rev 19 names this list as P04 evidence (c-asphalt.md, T13 line). It was written on 2026-11-07 from the T13 plan's open item 20, and Carson confirms the list.

Every item states its mode today, what it costs and who owns it. "Blocks" means production refuses the action until the item is done. Each block is shown on screen with its constant ID.

## Wording, signatures and settings

| Item | Mode today | Cost | Owner | What it blocks |
|---|---|---|---|---|
| Counsel review of the contract, notice and execution-record wording, and signature of the rules pack (CLK-1 to CLK-8, version 0.1) | Every unapproved clause ends "pending counsel"; the pack reads "pending counsel", signed by no one | First non-$0 spend: about $1,000–$2,000 with the CPA review (plan §13 item 19). Needs Carson's approval | Carson arranges counsel | Use with a customer. Nothing technical blocks; the labels stay until counsel signs |
| CLK-6, mail grace added to the hold | Unset | $0 | Counsel; Carson | The hold's release time is unknown. The only exit is an Owner override after both windows end, with the oral notice and acknowledgments recorded |
| CLK-10, price-hold days (`valid_until`) | Unset | $0 | Carson; counsel | Acceptance and execution (`validity_unknown`). A link needs an expiry day entered by Owner/Admin |
| CLK-11, material-escalation rule | Unset | $0 | Counsel; Carson | Nothing blocks; the contract prints the term as pending |
| S49 contractor identity: legal name and address | Unset | $0 | Carson | Preparing an agreement (the notice must give the contractor's address) |
| S22 City license and S23 excise license numbers | Unset | $0 | Carson | Nothing blocks; documents print "not set" |
| E-records consent wording (N18-7) | Recorded per channel; the wording is "pending counsel" | $0 | Counsel | Electronic delivery is allowed only with the channel's consent flag and the manual consent on file |
| Holiday coverage of the rules pack | 2026-01-01 to 2028-12-31 (the 5 U.S.C. 6103 holidays) | $0 | Carson; counsel signs the new pack version | Due before 2029-01-01. A clock that needs a date past the coverage is unknown, and the hold stays closed |
| Document of record (D20/R1) | Recorded per agreement, not enforced | $0 | Carson | Recommended before job 3: jobs 3–5 signed on Rooftec's counsel-reviewed PDF |

## Channels and signing

| Item | Mode today | Cost | Owner |
|---|---|---|---|
| Text messages from Carson's own phone | Manual: Rooftec writes an `sms:` link, Carson's phone sends it, and Carson confirms "sent" | $0 | Carson |
| Email from Carson's own mailbox | Manual: a `mailto:` link, then Carson confirms "sent" | $0 | Carson |
| Paper handed over in person | Manual: recorded as sent at handover | $0 | Carson |
| PDF sign-and-return | Live: the signed paper or a photo of it is uploaded with its SHA-256 (capped at PHO-3) and counts as a manual signature | $0 | Carson |
| The customer's signing page (`/l`) | Simulated: labelled "SIMULATED SIGNING: this page does not sign anything". A simulated signature never counts and cannot execute an agreement | $0 | Goes live only after counsel approves the page and its evidence, with a migration and Carson's dated line |
| Documenso | Unused | $0; it would run as a separate unmodified process (W9) | Carson decides post-pilot (N18-6) |
| Messages sent by the app itself (SMS or email) | Off | Paid (10DLC registration, per-message fees): on the spending ladder | Carson, post-pilot |
| Payment links (MNY-8) | Off: a manual ledger (T14) | Card and ACH fees | Carson |

## Hosting

| Item | Mode today | Cost | Owner |
|---|---|---|---|
| The first host (app.rooftecstudio.com on AWS; tasks A52 to A55) | Not live: the customer's link cannot be opened by a customer yet | The charge list in the app plan, section 3 (approved by Carson, 2026-11-17) | Carson: the AWS stack, GitHub deploy settings, DNS |
| `ROOFTEC_DB_LOGIN_SECRET` in `deploy/.env` | Required at T10's first deploy | $0 | Carson |
| Link-token check at the web server (T13 decision F-C) | Built: Caddy masks the `X-Rooftec-Link` header in its logs and keeps the link's no-referrer | $0 | Run the host check in infra/oracle/README.md step 6 at T10 |

## Not built in T13

- A counsel sign-off screen and a CapabilityLedger table (T17); this checklist is a document until then.
- Rate limiting on public links.
- Offline agreement work.
