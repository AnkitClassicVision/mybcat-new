# Website migration handoff

This is a review branch. Keep the current domain, forms and CRM settings in place until a controlled test passes. The separately hosted design review uses local test receipts only. It must never serve as the public document root.

## December 14, 2026 staging checkpoint

**Production hold.** Continue [draft PR 182](https://github.com/AnkitClassicVision/mybcat-new/pull/182) on `codex/mybcat-lead-podcast-handoff`. Fetch its head before editing. The PR description reflects the earlier podcast change. This section supersedes its scope and counts.

- Tested application [c2b3d784561ed286ff31164791cf56bf210da6d0](https://github.com/AnkitClassicVision/mybcat-new/commit/c2b3d784561ed286ff31164791cf56bf210da6d0) on the [protected preview](https://mybcat-emikikhrc-mybcat.vercel.app/). The next commit records verification only.
- The separate [approved Site](https://mybcat-eye-care-studio.umyong.chatgpt.site/) is project `appgprj_6b1dcae8f7c08191b4f78d89ec86e3ad`, v14, source `838ffe6c4dbefe47a6d5dd1c276f84b4234cef04`. Public content and assets were ported to Astro. Never deploy its static root, test receipts, private plan or four preview aliases. The source Site was left unchanged.
- `Studio.astro` serves 170 pages including the home task picker, pricing scopes, service routes, training, Contact, blog listings, topics and podcast. Keep both white-coat scenes, the optical mirror scene and the founder and testimonial assets distinct. The 237 article cover assignments are in `src/data/article-visuals.json`. Preserve the live Astro article bodies, existing long-tail and campaign templates and guest exclusions. This is a functional port, with existing booking CTAs, additional contact fields and a separate gross-revenue estimate alongside the capacity model. Full visual parity, accessibility and business review of service and pricing claims remain open.
- Production was left on main `d9ee1aa382501b241268e33be9b114d183b4918e`. Vercel listed [dpl_CNSBvSEyWYRBRRH5eo2MnVMoMHZ1](https://mybcat-9y8ag9emi-mybcat.vercel.app/) as a ready production rollback candidate. Recheck before any release. A rollback cannot reverse writes or messages.

### What changed

All six campaign URLs use the same-origin `/api/forms/contact` handler. Reject missing configuration, transport failures, non-success HTTP, malformed or mismatched receipts. Keep details and allow retry with the same request key after an uncertain write. Pending controls prevent repeat submits. The key lives in memory for the unchanged attempt. Reloads and edited submissions can create a fresh inquiry. Never equate a receipt to email delivery.

Set `CAMPAIGN_SINK` independently from `CONTACT_SINK`. An unset campaign sink fails closed. Use **one** configured writer per request.

- `bridge` requires the existing receiver contract to support durable replay using `Idempotency-Key` and body `requestKey`, returning JSON with matching `requestKey`, nonempty opaque `receipt` and `status: "saved"`. Configure server-only `CAMPAIGN_BRIDGE_URL` and `CAMPAIGN_BRIDGE_TOKEN`. Use an isolated HTTPS test receiver. Preview rejects the known live bridge hostname. Verify the receiver contract before enabling, since an older receiver could write and then return an unrecognized response.
- `twenty` uses the linked-note writer below. It records campaign, page, normalized attribution, variant, promo or estimate details on the note. It does not by itself send the kit, assign sales follow-up or populate custom person fields. Check downstream automation, field mapping and delivery separately. Do not switch live campaign destinations as part of testing.
- iDoc and ODs show the embedded schedule only after a receipt and retain a separate direct link. The three kit pages acknowledge the request only. ROI shows the estimate independently. The default model gives $28,350 modeled monthly loss, $26,950 recovery at the current conversion rate and $2,100 additional gain if conversion improves by five percentage points. Only an accepted request fires `roi_calculator_email_submitted` and `mybcat_roi_calculator_email_submitted`. Other campaign inquiries use the contact event pair with a fixed form ID. All 17 previously unlabelled links now have approved placements.

### Verification evidence

- Protected Vercel GET checks passed on the home page, Contact, all six campaign URLs, both practice-growth routes, the five corrected blog posts, both blog listing pages sampled, podcast archive, episodes 97 and 121, trailer and both guest shares. All four legacy podcast paths reached the archive. Both shares had noindex and zero GTM markers. The deployed sitemap returned 754 entries. The private plan returned HTTP 404. GET requests to the POST-only contact and calendar endpoints returned 405 and 403 respectively. These responses do not establish a working POST.
- Node 24, `npm ci`, `npm run build`, `npm run check` (224 files, zero errors or warnings), changed-file lint and 233 unit tests passed. Two prebuild warnings reference the existing draft related post `test-ai-receptionist-benefits`. The rendered validator found 100,081 links, zero broken and 1,839 trailing-slash notices, all on the intentional discovery rewrite.
- All 617 URLs from the live sitemap remain in the 754-URL build sitemap. 772 pages, 768 tagged, four intentional exclusions, 843 redirect rules, five rewrites. 40 distinct booking placements rendered. Local redirect tests covered 49 site and 16 campaign labels. Both Google links resolved to the same schedule. No slot was taken.
- `CHROMIUM_PATH=/usr/bin/chromium node tests/staging.mjs` after build exercises 390 and 1366 px on Contact and all six campaign routes. Synthetic GraphQL and Calendar transports run behind the actual request handlers. Each run covers unconfigured, rejected, mismatched, offline, lost response after save and delayed accepted retry with double submit. Each produced one synthetic person, note and link, one inquiry per local collector, no premature booking, then one matched booking per collector. The separate calendar fixture keeps the same receipt across an appointment move and rejects declined and cancelled events. Direct clicks signaled intent only. These are isolated checks, with no evidence of real external writes or downstream message receipt.
- Intentional feed refresh was unchanged at 122 records. All 28 publisher transcript responses matched reviewed text ignoring whitespace. The inline files live in `src/data/podcast/transcripts`. Review future additions against the publisher before adding them. Episode 97, 121 and trailer audio returned HTTP 206. Chromium played the fetched MP3 samples, with one start on resume. Archive search, more results, transcript expansion, mobile navigation, task selection and blog search were exercised.
- The published GTM script contained GA4 `G-J779GKEPNJ`, Ads `AW-16494863852` and `AW-18218375176` and a `mybcat_booking_confirmed` trigger. Explicit contact and ROI custom-event triggers were not found in that script. Check the published configuration in Tag Assistant before assigning conversion credit. Do not add analytics counts together.

### External gates still open

The workspace has no configured integration secrets. Vercel denied project environment listing (HTTP 403), so private deployment settings could not be audited. The connector can fetch protected pages but cannot run the controlled form POST. The preview has no injected PostHog project key. Among 48 accessible calendars none was identified as a designated sales test calendar. Do not treat MyBCAT Bookings as a sandbox. No approved Twenty test workspace, isolated bridge, sales test schedule, recipient inbox or analytics test properties were identified.

1. Configure isolated settings as below, using the exact test origin and appropriately scoped credentials. Validate perimeter limits and redaction before accepting traffic. Keep synthetic activity outside all business reports.
2. Read back the contact, linked note, campaign fields, assignment and follow-up after a lost response and retry. Verify sales notification, kit arrival for each variant and expected replies in the controlled inbox.
3. Complete separate direct and inquiry-linked bookings, verify attendee, organizer, timezone and notifications, then reschedule and cancel. Reconcile by provider event ID. The browser stops after a match. Later cancellation, cross-tab deduplication and direct traffic require private reconciliation.
4. Verify consent, Inspectlet and PostHog masking, and one accepted inquiry and verified appointment per intended destination. Check the real GA4, Ads and PostHog receipts and cancellation treatment. Leave production paused until all gates pass.

## Map

| Current system | Proposed behavior | Check before activation |
| --- | --- | --- |
| Astro on Vercel | Keep Studio and both original layouts, static assets, robots, sitemap, structured data, redirects, rewrites and headers | Compare the prior public sitemap against the new build |
| Google Tag Manager | Keep GTM-MFK3VKPN with its existing deferred loader and noscript fallback | Check published GA4, Ads and third-party destinations, consent, recording masks and duplicates in Tag Assistant |
| PostHog and SEO attribution | Preserve both touch records, campaign normalization, existing event names and masked fields | Inspect sanitized test traffic. Confirm environment settings in the deployment itself |
| Contact | Replace the fire-and-forget browser bridge with same-origin /api/forms/contact and one server-side Twenty writer | Read the contact, note and link back in a test workspace. Verify assignment and follow-up with the sales workflow |
| Campaigns, event forms, ROI calculator and onboarding | Use the explicit single-writer contract above for repaired campaigns. Keep analysis and onboarding separate | Test each separately. Keep /forms/intake and /api/forms/intake distinct |
| Discovery | Keep /book/discovery and Google appointments. Check the sales calendar through /api/book/status after a saved contact | An open calendar only signals intent. Match a real calendar event before sending the existing GTM confirmation |
| Podcast | Keep /resources/podcast/, share URLs, feed, host, listening links and legacy redirects. Add stable episode URLs | Verify new episodes, date, audio, transcript and sitemap |
| Outcomes | Reconcile verified CRM notes, attended meetings and contracts privately | Match one known win and one lost deal. Review missing attribution separately |

## Activation conditions

1. Use server-side secrets from approved storage. Set CONTACT_SINK to twenty, TWENTY_GRAPHQL_URL to the intended workspace HTTPS GraphQL endpoint, TWENTY_API_KEY and a separate high-entropy CONTACT_ID_SECRET of at least 32 characters. Supply TWENTY_CF_CLIENT_ID and TWENTY_CF_CLIENT_SECRET together if the service is behind Access. An empty configuration returns 503 and preserves the form. Never merge with that as the only live form.
2. Isolate test credentials from production. On a review deployment set CONTACT_TEST_ORIGIN to that exact HTTPS origin. Verify the workspace schema and permission scope for people, notes and note targets, including client-assigned UUIDs, composite email filtering, bodyV2.blocknote and targetPersonId. The adapter never edits an existing person. Require the perimeter rate limits, abuse checks and redaction of request bodies before enabling the route. Confirm the business intake is never used for patient records.
3. Verify that a linked website inquiry triggers the intended sales work queue. This change does not email anyone or create an opportunity automatically. If the existing estate bridge also creates a sales notification, reproduce and verify that workflow before switching. A failed link can leave a person or note to reconcile. Retry the unchanged form in the same tab to repair the link. A fresh submission after reload has a new request key.
4. For optional booking confirmation, use an isolated sales-only Google Calendar reader. Set DISCOVERY_CALENDAR_ID, DISCOVERY_ORGANIZER, DISCOVERY_TITLE, CALENDAR_CLIENT_ID, CALENDAR_CLIENT_SECRET and CALENDAR_REFRESH_TOKEN. Verify the observed event title, organizer and 30-minute duration. Never use a clinical calendar. No token or raw appointment data goes to the browser. If unconfigured, attribution is disabled or the page closes, count bookings only through private reconciliation.
5. Visible pages with an eligible receipt check at 30-second intervals for up to ten minutes after a saved inquiry, using a ticket valid for 15 minutes. The event must be newly created, confirmed, future, correctly titled and have the same attendee. Cancellations after confirmation, changes of email, direct calendar traffic and different devices require reconciliation. Never infer bookings from redirects or iframe visibility.
6. Test rejected, delayed and replayed submissions before enabling the destination. Confirm a single note and link, zero duplicate opportunities, one attributable appointment and no PII in analytics. Check analytics destinations with debug traffic. Do not sum the same action across tools. Keep the legacy Vercel release for rollback. A rollback cannot undo a CRM write.

## Events

| Action | Event | Classification |
| --- | --- | --- |
| Start or failed confirmation | contact_form_started, contact_form_unconfirmed | Diagnostic |
| Verified contact receipt | contact_form_submitted in PostHog and mybcat_contact_form_submitted in GTM | One inquiry |
| Click, redirect or calendar displayed | mybcat_booking_click, booking_redirect, calendar_opened | Intent |
| Verified appointment | mybcat_booking_confirmed in GTM and discovery_call_scheduled in PostHog | One appointment, subject to cancellation |
| Actual play, completion or related action | podcast_play, podcast_finished, podcast_cta and their mybcat_ equivalents | Engagement only |

## Refresh and verification

Run these from the repository root. Supply a saved copy of the previous public sitemap to enforce route retention. The podcast catalog stays reproducible when the publisher is unavailable. Refresh intentionally and review the diff before release.

```sh
python3 scripts/refresh-podcast.py
npm run check
npm run build
node --test tests/unit/*.test.mjs
node tests/staging.mjs
npm run validate:links
node scripts/check-website-handoff.mjs /path/to/previous-sitemap-0.xml
```

Use the approved private reporting environment to pipe minimized JSON into `node scripts/website-funnel.mjs`. Do not add exports, contact data, notes or credentials to this repository. The report is an offline calculation. It does not schedule a data sync.

- Supply a numeric year and arrays named inquiries, meetings and contracts. Use ISO timestamps with time zones. The reporting year uses America/New_York.
- Use noteMetadata on a website note inside the trusted exporter. Attach pointOfContactId from the linked note target. Pass id, pointOfContactId, createdAt, channel and a test flag. Never send the note body to analytics.
- Meetings use eventId, inquiryId, pointOfContactId, updated, start, status, held, qualified and test. Only the latest status per event counts. Verify the link privately. Direct bookings without a proven source stay unknown.
- Contracts use companyId, opportunityId, inquiryId, pointOfContactId, stage, kind, recurring, agreementId, signedAt, annualCents, existingClient, deletedAt and test. Supply full acquisition history. Require CUSTOMER, kind new, a signed recurring agreement and a matching contact. Never infer signature from CRM stage or an onboarding status alone. Unmatched sales stay unknown. A missing price is reported separately.
- Count first signed companies once, excluding renewals. Organic credit requires first-touch organic_search. The report uses event dates for each stage, so it is a period report and should not be read as a cohort close rate.
