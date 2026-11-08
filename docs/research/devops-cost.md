# Operating cost and hosting facts (Decision 24 and the plan's four cost categories)

## What this means for the plan

The research prices every plan cost category except category 4 (user device load), which has no vendor unit and was not researched. No monthly figure is computed, because the usage inputs are unknown. Free tiers are not a production baseline without decisions. Several pause after inactivity, bar commercial use, or keep no backups [DC-01, DC-07, DC-08, DC-14, DC-15, DC-23]. Point-in-time recovery is a paid add-on, and Supabase backups exclude Storage objects, so crew-photo recovery needs its own plan [DC-03]. License names for Inngest's server and for Zero are unconfirmed. Neither vendor's pages name the license, and GitHub and npm returned HTTP 403 [DC-19, DC-25, DC-31]. Access, production-use rights and data quality are separate questions, and no price here answers them. The three stack proposals are covered in docs/research/stack-options.md, which this document does not restate.

## Method and limits

Each price is a published list price or limit, quoted from the vendor page in the evidence ledger and dated 2026-11-02 UTC. The research pass ran 03:13 to 03:22 UTC. Verifiers re-observed every finding except DC-31 at 03:43 to 03:51 UTC. "b1" and "b2" are the two skeptic verdict files. No account, key, sign-in or paid request was used. Blocked: github.com (HTTP 403) and www.npmjs.com (HTTP 403). JavaScript-rendered: render.com/pricing and aws.amazon.com/s3/pricing. Findings that depend on them are marked partial or blocked.

## Managed Postgres, auth and storage

A Supabase Pro project has the lowest published fixed monthly price among the managed Postgres, auth and storage bundles reviewed [DC-01].

Recommendation: Do not run the pilot database on a free tier until the recovery and pause decisions below are made [DC-01, DC-07].

| Product | Published free tier | Published paid units | Backups and restore | Status | Findings |
|---|---|---|---|---|---|
| Supabase | Free $0: 500 MB database, 1 GB file storage, 5 GB egress, 50,000 MAU, 2 active projects. "paused after 1 week of inactivity" | Pro from $25/month with $10 compute credit; 8 GB disk then $0.125/GB; 100 GB storage then $0.0213/GB; 250 GB egress then $0.09/GB; 100,000 MAU then $0.00325/MAU. Compute add-ons Micro $10, Small $15, Medium $60, Large $110 per month. Team from $599/month | Daily backups on Pro (7 days), Team (14) and Enterprise (up to 30). Free has none. PITR add-on $100/month per 7 days, requires Small compute | verified | DC-01, DC-03 |
| Supabase PostGIS | Extension available | No plan restriction stated. Install in a dedicated schema such as `extensions`, never `public` | Not applicable | verified | DC-02 |
| Neon | Free: 100 CU-hours per project per month; 1 GB per project (20 GB per account) | Launch $0.106 per CU-hour; storage $0.35/GB-month; instant restore $0.20/GB-month up to 7 days; Scale $0.222 per CU-hour. "no monthly minimum" | Free: 6-hour history with a 1 GB change cap. Scale restore up to 30 days | verified | DC-04 |
| Railway | Free $1/month credit; Free Trial $5 one-time for 30 days | Hobby $5/month including $5; Pro $20/month per workspace including $20; RAM $10 per GB-month; CPU $20 per vCPU-month; volumes $0.15/GB-month; egress $0.05/GB | Not addressed in the findings | verified | DC-05 |
| Fly.io | No free tier for new organizations. Trial up to 2 hours of Machine runtime or 7 days | shared-cpu-1x 256MB $2.19/month; extra RAM $6.00/GB-month; volumes $0.15/GB-month; outbound $0.02/GB in North America; Managed Postgres from $38/month (Basic), storage $0.28/GB-month | Not addressed in the findings | verified | DC-06 |
| Render | Free web services spin down after 15 minutes idle; 750 free instance hours per workspace per month; free Postgres 1 GB | Starter $7/month (512 MB, 0.5 CPU); Standard $25/month (2 GB, 1 CPU); Postgres Basic-1gb $19/month; disks $0.25/GB-month; bandwidth $0.15/GB over included. Workspace plans per the verifier's raw-HTML read: Hobby $0, Pro $25, Scale $499, Enterprise custom, each plus compute | Free Postgres expires 30 days after creation, then a 14-day grace period. "don't support any form of backups" | partial (JavaScript-rendered prices) | DC-07 |
| Vercel | Hobby $0, "for personal, non-commercial use"; 100 GB/month fast data transfer; 1M function invocations; 1 GB Blob | Pro $20/month with $20 included credit; 1 TB/month then from $0.15/GB; functions from $0.60 per 1M; Blob $0.023/GB | Not addressed in the findings | verified | DC-08 |
| Cloudflare Workers and Pages | Workers Free 100,000 requests/day, 10 ms CPU per invocation. Pages Free 500 builds/month, 20,000 files | Workers Paid $5/month minimum, 10M requests and 30M CPU-ms included, then $0.30 per million requests and $0.02 per million CPU-ms. Static asset requests "free and unlimited" | Not addressed in the findings | verified | DC-09 |

No other auth vendor was priced. Supabase's monthly active user allowance is the only auth figure [DC-01]. Neon is Postgres only, so it needs separate auth and photo storage [DC-04]. Its 6-hour Free restore window is the only free restore window in this set [DC-04].

## Object storage for photos

Cloudflare R2 charges no egress [DC-10]. Backblaze B2 charges egress only above three times average monthly storage, unless files go through a partner CDN [DC-11]. The S3 price table is rendered with JavaScript, so only two observable rates are listed [DC-12].

| Product | Published free tier | Published paid units | Egress | Status | Findings |
|---|---|---|---|---|---|
| Cloudflare R2 (Standard) | 10 GB-month, 1M Class A and 10M Class B operations per month | Storage $0.015/GB-month; Class A $4.50 per million; Class B $0.36 per million. Infrequent Access $0.01/GB-month, 30-day minimum, $0.01/GB retrieval | "Free". Egress "does not incur data transfer (egress) charges" | verified | DC-10 |
| Backblaze B2 | First 10 GB free | "Starts at $6.95 / TB / mo". Page states "No minimum storage duration fees". Class B and C transactions free on pay-as-you-go | Free up to 3x average monthly storage, then $0.01/GB. Free through partners including Cloudflare, Fastly and bunny.net | verified | DC-11 |
| AWS S3 | Not stated | S3 Standard GET $0.0004 per 1,000 requests (US East example). LIST $0.005 per 1,000 (example). Storage and PUT rates not readable | First 100 GB/month to the internet free. Per-GB rate beyond that not readable. A prose example shows $0.09 per GB, which is not the rate table | partial (JavaScript-rendered) | DC-12 |
| Supabase Storage | 1 GB file storage (Free) | 100 GB then $0.0213/GB (Pro) | 5 GB (Free). 250 GB then $0.09/GB (Pro) | verified | DC-01 |

Supabase database backups do not include Storage API objects [DC-03]. Photo recovery therefore needs its own plan.

Recommendation: Measure photos per job, file size, retention and download frequency before comparing these options (inputs 3 and 4 below) [DC-03, DC-10, DC-11].

## Map tile costs

OpenFreeMap is the only tile source in this set with no published cap or fee. It publishes no availability guarantee [DC-13]. Every other source prices by tile, session, request, credit or billable event [DC-14, DC-15, DC-16, DC-17]. Google's 3D tiles cost about ten times its 2D rate per 1,000 events [DC-17].

| Source | Published free allowance | Published paid units | Terms as documented | Status | Findings |
|---|---|---|---|---|---|
| OpenFreeMap (public instance) | "completely free"; "no limits on the number of map views or requests"; no keys | None published | Offline downloads capped at 3,000 tiles or 50 MB, 4 parallel requests; unique User-Agent required; "may discontinue it at any time without notice"; commercial use not addressed | verified | DC-13 |
| MapTiler Cloud | Free $0: 5k map sessions and 100k requests per month; service pauses at quota | Flex $30/month: 25k sessions, 500k requests; overage $2.50 per 1k sessions and $0.15 per 1k requests. A 512px raster tile counts as 4 requests | Free is "Suitable for testing, PoC, prototyping, personal, or non-commercial use"; MapTiler logo | verified | DC-14 |
| Stadia Maps | Free $0: 200,000 credits per month | Starter $20/month: 1,000,000 credits; 3 cents per 1,000 extra. Vector or raster tile 1 credit; satellite 4 credits per tile; static map 20 credits | Free: "Commercial use not allowed" | verified | DC-15 |
| Esri Location Platform | 2,000,000 basemap tiles per month | Tiles $0.15 per 1,000 after free allowance. Basemap sessions $4 per 1,000 after 1,000 free. Static maps $0.90 per 1,000 after 1,000 free. Geocodes (not stored) $0.50 per 1,000 after 20,000 free. Satellite listed only as a style under basemap tiles | Terms are a linked PDF, not summarized. Price is not a rights answer | verified (price only) | DC-16 |
| Google Map Tiles API | 2D Map Tiles: 100,000 billable events per month | 2D $0.60 per 1,000 (to 1M), then $0.48, $0.36, $0.18, $0.045 at higher tiers. Street View Tiles $2.00 per 1,000 after 100,000 free. Photorealistic 3D Tiles $6.00 per 1,000 after 1,000 free, down to $2.40 | Usage page still cites a $200 monthly credit "available until February 28, 2025", a date that has passed | verified | DC-17 |

Recommendation: Pair OpenFreeMap with a documented fallback, either self-hosted or a paid provider, rather than treating it as guaranteed [DC-13].

## Durable workflow engines

Temporal, Inngest and Trigger.dev bill in their own units: actions, executions or compute seconds. pg-boss and Graphile Worker have no vendor fee, but they run inside your Postgres. Their retention and deferral settings matter for multi-week waits [DC-18 to DC-22].

| Engine | License (as documented) | Hosting and published price | Durable waits (as documented) | Idempotency or dedupe (as documented) | Status | Findings |
|---|---|---|---|---|---|---|
| Temporal | Server "MIT-licensed" and "100% open-source" | Cloud pay-as-you-go, no base fee. Actions from $50 per million (self-service down to $25). Active storage $0.042/GBh; retained $0.00105/GBh. "Free $150 credits for 90 days". Business: greater of $500/month or 10% of usage | Timers; the research reads these as supporting multi-week waits. Timer starts are billed Actions | Workflow starts deduplicated by Workflow ID are not counted | verified | DC-18 |
| Inngest | Not stated on pricing or self-hosting pages. The 1.0 announcement says SSPL, converting to Apache 2.0 after three years. Current file not read | Free $0: 50,000 executions per month, 24-hour history. Pro $99/month: 1M executions, then $50 per 1M (tiered overage down to $0.000015 per execution). Executions = runs x (steps + 1). Self-host as a single binary | step.sleep "can last up to one year", but the whole run must finish within the plan's maximum (30 days Free, 90 Pro, 366 Business). waitForEvent returns null on timeout; no numeric maximum documented | Event-id and function-level idempotency each apply "per 24 hour period" | partial | DC-19 |
| Trigger.dev | Apache 2.0; self-hostable | Free $0 with $5/month compute credit, 20 concurrent runs. Hobby $10/month. Pro $50/month. Compute per second, e.g. Small 1x at $0.0000338/s | Waits over 5 seconds do not count toward compute. wait.forToken has no timeout unless set; completed by HTTP POST to its URL | Idempotency keys stored 30 days by default; run, attempt or global scope; failed runs clear the key | verified | DC-20 |
| pg-boss | MIT, "always will be". Requires PostgreSQL 13 or higher | No vendor fee (implication); runs on your Postgres | startAfter defers jobs by seconds, ISO string or Date. expireInSeconds maximum 86400, so long waits must be deferred jobs | singletonKey and singletonSeconds throttle; queue policies (standard, short, singleton, stately, exclusive, key_strict_fifo). send() may return null when a policy rejects a job | verified (repository blocked; license from pgboss.io) | DC-21 |
| Graphile Worker | MIT ("liberal MIT license"). Worker Pro is proprietary | Free; Worker Pro $100/month standard, $25+/month early-access sponsorship. Pro adds live migration and crashed-worker recovery | runAt schedules future runs | jobKey with jobKeyMode replace, preserve_run_at or unsafe_dedupe | verified | DC-22 |

Inngest's license name is not on its pricing or self-hosting pages, so it remains unconfirmed [DC-19, DC-31]. The pg-boss and WatermelonDB licenses come from project documentation, because their GitHub repositories were blocked [DC-21, DC-26, DC-31]. The Temporal "$150 credits for 90 days" offer comes from its pricing page only [DC-18].

Recommendation: Keep long-lived deduplication in MERK's own database. Inngest's windows are 24 hours [DC-19], and Trigger.dev's default key storage is 30 days [DC-20]. Raise pg-boss's 14-day default retention before using it for signature waits [DC-21].

## Offline-first sync options

The options differ on where conflicts are resolved. PowerSync describes server-authoritative reconciliation [DC-23]. WatermelonDB's push must abort when the server holds a newer record [DC-26]. RxDB's default handler keeps the master state [DC-27]. Electric syncs reads only [DC-24]. Zero's mutators roll back pending local effects once the server result replicates [DC-25].

| Option | License (as documented) | Published price | Conflict and write handling (as documented) | Status | Findings |
|---|---|---|---|---|---|
| PowerSync | Open Edition under the Functional Source License, source-available and not OSI-approved; client SDKs Apache-2.0 | Free $0: 2 GB synced, 500 MB hosted, 50 peak clients; deactivated after 1 week inactive (one line) or 2 weeks (another). Pro from $49/month: 30 GB synced, 10 GB hosted, 1,000 clients; $1/GB overage; $30 per 1,000 clients over. Team from $599/month | Writes queue locally and drain to your backend. "server-authoritative reconciliation". Default per-field last-write-wins, customizable. "Deletes always win" | verified | DC-23 |
| Electric | Apache 2.0 | Cloud pay-as-you-go: $1 per 1M writes; $0.10/GB-month retention; reads, egress and fan-out "ALWAYS FREE"; "Under $5/mo waived". Postgres Sync adds $2 per 1M writes. Pro $249/month and Scale $1,999/month act as prepaid credit | Read-path sync only. Writes go through your own API | verified | DC-24 |
| Zero (Rocicorp) | Vendor says "open-source and fully self-hostable". License name not stated on pages read | Cloud Zero Hobby $30/month; Professional $300/month; BYOC $1,000+/month. Generally available "As of March 2026" | Mutators run on the client, then on the server in a transaction. Needs Postgres 15 or later with wal_level logical. Supabase partial support; Neon fully supported but billed while zero-cache runs | partial | DC-25 |
| Replicache | Code open-sourced; no longer charged | Free to use. "now in maintenance mode" | Users told to migrate to Zero. Merges conflicts "using a form of server reconciliation" | partial | DC-25 |
| WatermelonDB | MIT (docs site; GitHub blocked) | No vendor fee (implication) | Sync with your own backend. Push endpoint must be fully transactional and must abort when a record changed on the server after lastPulledAt. No per-column merge rule | verified | DC-26 |
| RxDB | Core Apache 2.0 | Pro from $99/month, billed annually; Pro Plus from $239/month; Corporate $4,800/year. Premium storages (OPFS, IndexedDB, SQLite, Filesystem), WebCrypto encryption and fulltext search are paid | "RxDB resolves all conflicts on the client". Default handler "will always drop the fork state and use the master state". Dedicated plugins for Supabase and others; no dedicated PostgreSQL plugin | verified | DC-27 |

Recommendation: Do not adopt Replicache for new work. It is in maintenance mode, and its users are told to migrate to Zero [DC-25]. Zero also constrains the Postgres host. Supabase is partial support and needs a direct connection or session pooler. Neon bills while zero-cache runs [DC-25].

## Monitoring and backups

Sentry's free Developer plan covers one user, which is the first limit a second reviewer would hit [DC-28].

| Item | Published facts | Status | Findings |
|---|---|---|---|
| Sentry Developer | Free "forever": 5k errors, 5M spans, 50 replays, 1 GB attachments, 1 user, 30-day lookback | verified | DC-28 |
| Sentry Team and Business | Team $29/month ($26 annual) with 50k errors. Business $89/month ($80 annual). Team pay-as-you-go error overage $0.0003625 per error from 50k to 100k. Data beyond reserved volume plus budget is dropped, not billed | verified | DC-28 |
| Supabase backups | Daily backups on Pro (7 days), Team (14) and Enterprise (up to 30). None on Free. Storage objects excluded | verified | DC-03 |
| Supabase PITR | Add-on for Pro and higher, about $100/month for 7 days; requires Small compute. Enabling PITR stops daily backups. Worst-case RPO two minutes | verified | DC-03 |
| Neon restore | Free 6-hour history. Launch instant restore $0.20/GB-month, up to 7 days. Scale keeps history up to 30 days, priced per CU-hour | verified | DC-04 |
| Render free Postgres | No backups; expires 30 days after creation | partial | DC-07 |
| Railway, Fly, Vercel, Cloudflare | Backups not addressed in the findings | not addressed | DC-05, DC-06, DC-08, DC-09 |

## Claude Code cost and model configuration

The costs page says Claude Code "charges by API token consumption", with subscription plans priced separately. It gives no per-token prices. Its average is around $13 per developer per active day and $150-250 per developer per month. These are context, not a MERK budget [DC-29]. /usage shows session cost at list price. Spend can be capped in the Console or the claude.ai admin console. Thinking tokens bill as output, and agent teams use "approximately 7x more tokens" in plan mode [DC-29].

On the Anthropic API, the opus, sonnet and haiku aliases resolve to the current large, mid-sized and small models. The default is the large model on Pro, Max, Ultra, Team, Enterprise and the API [DC-30]. The default effort is "high on every model that supports effort, except that the large model, the mid-sized model, and the small model default to medium and the previous large model defaults to xhigh" [DC-30]. Effort can be set with /effort, --effort or settings. /status shows the resolved model [DC-30]. Fable usage can bill to usage credits. the small model costs more on 1M-context prompts over 100K tokens [DC-30].

Recommendation: Record the full model ID and effort in each task record, because alias resolution differs by provider [DC-30]. This matches the plan's rule to record actual model and effort [DC-29].

## Cost-category table (plan categories 1-4)

Category 1 is priced by token use, so it cannot be totaled without usage data [DC-29]. Category 2 has only generic compute units, because rendering was not researched [DC-05, DC-06, DC-07]. Category 3 holds most of the published units. Category 4 was not researched.

| Plan category | Component | Published unit or allowance (retrieved 2026-11-02 UTC) | Status | Findings |
|---|---|---|---|---|
| 1. Coding and model usage | Claude Code | Token-billed, or subscription plans priced separately. Page average around $13 per developer per active day and $150-250 per month (context only). /usage shows list-price session cost | verified | DC-29, DC-30 |
| 2. Rendering compute and assets | Generic compute only (rendering not researched) | Railway vCPU $20/month, RAM $10/GB-month; Fly shared-cpu-1x 256MB $2.19/month; Render Standard 2 GB, 1 CPU $25/month | verified (Railway, Fly); partial (Render) | DC-05, DC-06, DC-07 |
| 3a. Hosting, Postgres/PostGIS, auth | Supabase, Neon, Railway, Fly, Render, Vercel, Cloudflare | Supabase Pro from $25/month; Neon $0.106 per CU-hour (Launch); Fly Managed Postgres from $38/month; Vercel Pro $20/month; Cloudflare Workers Paid $5/month minimum | verified; partial (Render) | DC-01 to DC-09 |
| 3b. Object storage for crew photos | R2, B2, S3 | R2 $0.015/GB-month, no egress charge; B2 from $6.95 per TB per month, egress above 3x storage $0.01/GB; S3 storage and PUT rates not readable | verified; partial (S3) | DC-10 to DC-12 |
| 3c. Map tiles | OpenFreeMap, MapTiler, Stadia, Esri, Google | OpenFreeMap: no published fee or cap. MapTiler Flex $30/month. Stadia Starter $20/month. Esri 2,000,000 free basemap tiles, then $0.15 per 1,000. Google 2D 100,000 free events, then $0.60 per 1,000 | verified | DC-13 to DC-17 |
| 3d. Durable workflow engine | Temporal, Inngest, Trigger.dev, pg-boss, Graphile Worker | Temporal Actions from $50 per million; Inngest Pro $99/month; Trigger.dev Pro $50/month; pg-boss and Graphile Worker open-source with no vendor fee; Worker Pro $100/month | verified; partial (Inngest) | DC-18 to DC-22 |
| 3e. Offline-first sync | PowerSync, Electric, Zero, Replicache, WatermelonDB, RxDB | PowerSync Pro from $49/month; Electric $1 per 1M writes; Zero Cloud Hobby $30/month; RxDB Pro from $99/month billed annually; WatermelonDB no vendor fee | verified; partial (Zero, Replicache) | DC-23 to DC-27 |
| 3f. Error monitoring and backups | Sentry; Supabase, Neon, Render backups | Sentry Developer free; Team $29/month. Supabase daily backups on Pro only; Render free Postgres has no backups | verified; partial (Render) | DC-03, DC-04, DC-07, DC-28 |
| 4. User device load | Not a vendor-priced item | No published unit. Not researched | not_run | None |

## Inputs Carson must supply before any monthly estimate

Inputs 1 to 4 are usage counts. Inputs 5 to 12 are decisions for Carson, or depend on one.

1. Pilot users in the first 90 days, by role, and how many are active in the same month. This drives monthly active users, Sentry users and PowerSync peak clients [DC-01, DC-23, DC-28].
2. Jobs per month, and how many need a signature and payment workflow with multi-day or multi-week waits. Inngest caps run length at 30 days on Free and 90 on Pro [DC-19].
3. Crew photos per job, file size, and required retention. This drives storage GB-months and operations [DC-10].
4. How often photos and proposals are downloaded or exported. Supabase charges $0.09 per GB egress beyond 250 GB on Pro. R2 has no egress charge [DC-01, DC-10].
5. Decision for Carson: Is point-in-time recovery required, and for how long (7, 14 or 28 days)? Supabase PITR is about $100 per month per 7 days, plus Small compute. Neon restore is $0.20 per GB-month [DC-03, DC-04].
6. Decision for Carson: Can the pilot tolerate a free project that pauses or deactivates after inactivity (Supabase Free, PowerSync Free), or must it always be reachable? [DC-01, DC-23]
7. Decision for Carson: What monthly spend ceiling applies to category 3 during the pilot?
8. Decision for Carson: Which basemap option for the pilot? OpenFreeMap has no SLA and needs a documented fallback. Paid alternatives are MapTiler Flex at $30 per month, Stadia Starter at $20 per month, or Esri's free basemap tiles within its terms [DC-13, DC-14, DC-15, DC-16].
9. Decision for Carson: Self-host the workflow engine on your own Postgres (no vendor fee, and you run it), or use a managed service priced per action or execution [DC-18 to DC-22].
10. Decision for Carson: Will crews mostly work offline, which needs a sync engine, or online with occasional loss? This decides whether Decision 20 needs a sync vendor line [DC-23 to DC-27].
11. Decision for Carson: Are source-available or unconfirmed licenses acceptable for self-hosted parts (PowerSync Open Edition under the Functional Source License; Inngest's server, whose current license is unconfirmed), or only OSI-approved licenses such as MIT and Apache? [DC-19, DC-23]
12. Decision for Carson: Which Claude billing path funds category 1: a subscription with usage credits, or Console API billing with a workspace spend limit? This lets /usage figures be reconciled with the bill [DC-29].

## Decisions this informs

- Decision 24 (what proves readiness and affordability): all cost findings in this document.
- Decision 1 (who uses the first version): the monthly-active-user allowance [DC-01].
- Decision 3: map tile and imagery prices and terms [DC-13 to DC-17].
- Decision 10 (corrections and conflicting measurements): offline sync conflict handling, linked with Decision 20 [DC-23 to DC-27].
- Decision 15 (what approves a quote or change): durable workflow engines for signature waits [DC-18 to DC-22].
- Decision 16: durable waits for verified events [DC-18 to DC-22].
- Decision 18 (mandatory inspection and closeout records): photo storage and recovery [DC-03, DC-10, DC-11].
- Decision 20: offline write queue and conflict path [DC-23 to DC-27]. Static PWA hosting is also linked [DC-09].
- Decision 22: basic city context direction [DC-13, DC-17].
- Gap G1 (platform and stack): every hosting, workflow and sync row above feeds the stack decision in docs/research/stack-options.md.

## Evidence ledger

| Finding id | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| DC-01 | Supabase plans, add-ons, PITR, overage | verified | official_documentation | https://supabase.com/pricing | 2026-11-02T03:13Z | Confirmed (b1) |
| DC-02 | PostGIS on Supabase | verified | official_documentation | https://supabase.com/docs/guides/database/extensions/postgis | 2026-11-02T03:15Z | Confirmed (b1) |
| DC-03 | Supabase backups, PITR, Storage exclusion | verified | official_documentation | https://supabase.com/docs/guides/platform/backups | 2026-11-02T03:15Z | Confirmed (b1); Pro includes $10 compute credit (note) |
| DC-04 | Neon plans and restore windows | verified | official_documentation | https://neon.com/pricing | 2026-11-02T03:13Z | Refuted in part (b1): implication corrected; claim and status stand |
| DC-04 | Neon PostGIS | verified | official_documentation | https://neon.com/docs/extensions/postgis | 2026-11-02T03:15Z | Confirmed (b1) |
| DC-05 | Railway plans and usage rates | verified | official_documentation | https://railway.com/pricing | 2026-11-02T03:15Z | Confirmed (b1) |
| DC-06 | Fly.io machines, egress, Managed Postgres | verified | official_documentation | https://docs.fly.io/about/pricing | 2026-11-02T03:16Z | Confirmed (b1) |
| DC-07 | Render free tier limits | partial | official_documentation | https://render.com/docs/free | 2026-11-02T03:17Z | Confirmed (b1); verifier's upgrade not applied (rule 2) |
| DC-07 | Render paid rows (JavaScript-rendered) | partial | official_documentation | https://render.com/pricing | 2026-11-02T03:14Z | Confirmed (b1) from raw HTML |
| DC-08 | Vercel Hobby and Pro | verified | official_documentation | https://vercel.com/pricing | 2026-11-02T03:15Z | Confirmed (b1) |
| DC-09 | Cloudflare Workers pricing | verified | official_documentation | https://developers.cloudflare.com/workers/platform/pricing/ | 2026-11-02T03:15Z | Confirmed (b1) |
| DC-09 | Cloudflare Pages limits | verified | official_documentation | https://developers.cloudflare.com/pages/platform/limits/ | 2026-11-02T03:17Z | Confirmed (b1) |
| DC-10 | Cloudflare R2 pricing | verified | official_documentation | https://developers.cloudflare.com/r2/pricing/ | 2026-11-02T03:15Z | Confirmed (b1) |
| DC-11 | Backblaze B2 pricing | verified | official_documentation | https://www.backblaze.com/cloud-storage/pricing | 2026-11-02T03:15Z | Confirmed (b1); minor refinements |
| DC-12 | AWS S3 pricing (JavaScript-rendered) | partial | official_documentation | https://aws.amazon.com/s3/pricing/ | 2026-11-02T03:15Z | Confirmed (b1); LIST example added |
| DC-13 | OpenFreeMap home page | verified | official_documentation | https://openfreemap.org/ | 2026-11-02T03:13Z | Confirmed (b1) |
| DC-13 | OpenFreeMap terms | verified | official_documentation | https://openfreemap.org/tos/ | 2026-11-02T03:13Z | Confirmed (b1) |
| DC-14 | MapTiler Cloud pricing | verified | official_documentation | https://www.maptiler.com/cloud/pricing/ | 2026-11-02T03:16Z | Confirmed (b1) |
| DC-15 | Stadia Maps pricing | verified | official_documentation | https://stadiamaps.com/pricing/ | 2026-11-02T03:16Z | Confirmed (b1) |
| DC-16 | Esri Location Platform pricing | verified | official_documentation | https://location.arcgis.com/pricing/ | 2026-11-02T03:16Z | Confirmed (b2); terms PDF not summarized |
| DC-17 | Google Map Tiles pricing list | verified | official_documentation | https://developers.google.com/maps/billing-and-pricing/pricing | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-17 | Google Map Tiles usage and billing | verified | official_documentation | https://developers.google.com/maps/documentation/tile/usage-and-billing | 2026-11-02T03:15Z | Confirmed (b2) |
| DC-18 | Temporal Cloud pricing | verified | official_documentation | https://temporal.io/pricing | 2026-11-02T03:15Z | Confirmed (b2) |
| DC-18 | Temporal Cloud actions | verified | official_documentation | https://docs.temporal.io/evaluate/cloud/actions | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-18 | Temporal home page (license) | verified | official_documentation | https://temporal.io/ | 2026-11-02T03:21Z | Confirmed (b2) |
| DC-19 | Inngest pricing | partial | official_documentation | https://www.inngest.com/pricing | 2026-11-02T03:15Z | Confirmed (b2); tiered overage nuance |
| DC-19 | Inngest step.sleep | partial | official_documentation | https://www.inngest.com/docs/durable-execution/primitives/step-sleep | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-19 | Inngest idempotency | partial | official_documentation | https://www.inngest.com/docs/durable-execution/guides-and-advanced/idempotency | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-19 | Inngest step.waitForEvent | partial | official_documentation | https://www.inngest.com/docs/durable-execution/primitives/step-waitforevent | 2026-11-02T03:20Z | Confirmed (b2) |
| DC-19 | Inngest 1.0 announcement (license wording) | partial | official_documentation | https://www.inngest.com/blog/inngest-1-0-announcing-self-hosting-support | 2026-11-02T03:21Z | Confirmed (b2) |
| DC-19 | inngest-cli on npm | partial | blocked | https://www.npmjs.com/package/inngest-cli | 2026-11-02T03:22Z | Blocked (HTTP 403); not retried |
| DC-20 | Trigger.dev pricing | verified | official_documentation | https://trigger.dev/pricing | 2026-11-02T03:15Z | Confirmed (b2) |
| DC-20 | Trigger.dev wait.for | verified | official_documentation | https://trigger.dev/docs/wait-for | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-20 | Trigger.dev wait.forToken | verified | official_documentation | https://trigger.dev/docs/wait-for-token | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-20 | Trigger.dev idempotency | verified | official_documentation | https://trigger.dev/docs/idempotency | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-21 | pg-boss home page | verified | official_documentation | https://pgboss.io/ | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-21 | pg-boss jobs API | verified | official_documentation | https://pgboss.io/api/jobs | 2026-11-02T03:21Z | Confirmed (b2) |
| DC-21 | pg-boss queues API | verified | official_documentation | https://pgboss.io/api/queues | 2026-11-02T03:21Z | Confirmed (b2) |
| DC-22 | Graphile Worker docs | verified | official_documentation | https://worker.graphile.org/docs | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-22 | Graphile Worker add-job | verified | official_documentation | https://worker.graphile.org/docs/library/add-job | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-22 | Graphile Worker Pro | verified | official_documentation | https://worker.graphile.org/docs/pro | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-23 | PowerSync pricing | verified | official_documentation | https://powersync.com/pricing | 2026-11-02T03:15Z | Confirmed (b2) |
| DC-23 | PowerSync update conflicts | verified | official_documentation | https://docs.powersync.com/handling-writes/handling-update-conflicts | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-23 | PowerSync licensing terms | verified | official_documentation | https://powersync.com/legal/licensing-terms | 2026-11-02T03:22Z | Confirmed (b2); FSL version not on page |
| DC-24 | Electric pricing | verified | official_documentation | https://electric.ax/pricing | 2026-11-02T03:17Z | Confirmed (b2); electric-sql.com redirects here |
| DC-24 | Electric writes guide | verified | official_documentation | https://electric.ax/docs/guides/writes | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-25 | Replicache home page | partial | official_documentation | https://replicache.dev/ | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-25 | Zero home page | partial | official_documentation | https://zero.rocicorp.dev/ | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-25 | Zero Postgres connection | partial | official_documentation | https://zero.rocicorp.dev/docs/connecting-to-postgres | 2026-11-02T03:20Z | Confirmed (b2) |
| DC-25 | Zero general availability | partial | official_documentation | https://zero.rocicorp.dev/docs/status | 2026-11-02T03:20Z | Confirmed (b2); license name absent |
| DC-26 | WatermelonDB docs | verified | official_documentation | https://watermelondb.dev/docs | 2026-11-02T03:19Z | Confirmed (b2); quotation corrected |
| DC-26 | WatermelonDB sync backend | verified | official_documentation | https://watermelondb.dev/docs/Sync/Backend | 2026-11-02T03:19Z | Confirmed (b2) |
| DC-27 | RxDB premium | verified | official_documentation | https://rxdb.info/premium/ | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-27 | RxDB replication | verified | official_documentation | https://rxdb.info/replication.html | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-28 | Sentry pricing | verified | official_documentation | https://sentry.io/pricing/ | 2026-11-02T03:15Z | Confirmed (b2) |
| DC-28 | Sentry pricing docs | verified | official_documentation | https://docs.sentry.io/pricing/ | 2026-11-02T03:17Z | Confirmed (b2) |
| DC-29 | Claude Code costs | verified | official_documentation | https://code.claude.com/docs/en/costs | 2026-11-02T03:13Z | Confirmed (b2) |
| DC-30 | Claude Code model configuration | verified | official_documentation | https://code.claude.com/docs/en/model-config | 2026-11-02T03:13Z | Confirmed (b2); quotation completed |
| DC-31 | pg-boss GitHub repository | blocked | blocked | https://github.com/timgit/pg-boss | 2026-11-02T03:16Z | Not re-verified (no verdict) |
| DC-31 | WatermelonDB GitHub repository | blocked | blocked | https://github.com/Nozbe/WatermelonDB | 2026-11-02T03:16Z | Not re-verified (no verdict) |
| DC-31 | inngest-cli on npm | blocked | blocked | https://www.npmjs.com/package/inngest-cli | 2026-11-02T03:22Z | Not re-verified (no verdict) |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
