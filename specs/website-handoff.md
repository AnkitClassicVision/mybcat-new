# Website migration handoff

This is a review branch. Keep the current domain, forms and CRM settings in place until a controlled test passes. The separately hosted design review uses local test receipts only. It must never serve as the public document root.

## Map

| Current system | Proposed behavior | Check before activation |
| --- | --- | --- |
| Astro on Vercel | Keep both layouts, static assets, robots, sitemap, structured data, redirects, rewrites and headers | Compare the prior public sitemap against the new build |
| Google Tag Manager | Keep GTM-MFK3VKPN with its existing deferred loader and noscript fallback | Check published GA4, Ads and third-party destinations, consent, recording masks and duplicates in Tag Assistant |
| PostHog and SEO attribution | Preserve both touch records, campaign normalization, existing event names and masked fields | Inspect sanitized test traffic. Confirm environment settings in the deployment itself |
| Contact | Replace the fire-and-forget browser bridge with same-origin /api/forms/contact and one server-side Twenty writer | Read the contact, note and link back in a test workspace. Verify assignment and follow-up with the sales workflow |
| Campaigns, event forms, ROI calculator and onboarding | Retain the current destinations. Analysis events now follow receiver acceptance and omit email identification | Test each separately. Keep /forms/intake and /api/forms/intake distinct |
| Discovery | Keep /book/discovery and Google appointments. Check the sales calendar through /api/book/status after a saved contact | An open calendar only signals intent. Match a real calendar event before sending the existing GTM confirmation |
| Podcast | Keep /resources/podcast/, share URLs, feed, host, listening links and legacy redirects. Add stable episode URLs | Verify new episodes, date, audio, transcript and sitemap |
| Outcomes | Reconcile verified CRM notes, attended meetings and contracts privately | Match one known win and one lost deal. Review missing attribution separately |

## Activation conditions

1. Use server-side secrets from approved storage. Set CONTACT_SINK to twenty, TWENTY_GRAPHQL_URL to the intended workspace HTTPS GraphQL endpoint, TWENTY_API_KEY and a separate high-entropy CONTACT_ID_SECRET of at least 32 characters. Supply TWENTY_CF_CLIENT_ID and TWENTY_CF_CLIENT_SECRET together if the service is behind Access. An empty configuration returns 503 and preserves the form. Never merge with that as the only live form.
2. Isolate test credentials from production. On a review deployment set CONTACT_TEST_ORIGIN to that exact HTTPS origin. Verify the workspace schema and permission scope for people, notes and note targets, including client-assigned UUIDs, composite email filtering, bodyV2.blocknote and targetPersonId. The adapter never edits an existing person. Require the perimeter rate limits, abuse checks and redaction of request bodies before enabling the route. Confirm the business intake is never used for patient records.
3. Verify that a linked website inquiry triggers the intended sales work queue. This change does not email anyone or create an opportunity automatically. If the existing estate bridge also creates a sales notification, reproduce and verify that workflow before switching. A failed link can leave a person or note to reconcile. Retry the unchanged form in the same tab to repair the link. A fresh submission after reload has a new request key.
4. For optional booking confirmation, use an isolated sales-only Google Calendar reader. Set DISCOVERY_CALENDAR_ID, DISCOVERY_ORGANIZER, DISCOVERY_TITLE, CALENDAR_CLIENT_ID, CALENDAR_CLIENT_SECRET and CALENDAR_REFRESH_TOKEN. Verify the observed event title, organizer and 30-minute duration. Never use a clinical calendar. No token or raw appointment data goes to the browser. If unconfigured, attribution is disabled or the page closes, count bookings only through private reconciliation.
5. The visible contact page checks at 30-second intervals for up to ten minutes after a saved inquiry, using a ticket valid for 15 minutes. The event must be newly created, confirmed, future, correctly titled and have the same attendee. Cancellations after confirmation, changes of email, direct calendar traffic and different devices require reconciliation. Never infer bookings from redirects or iframe visibility.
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
node --test tests/unit/*.test.mjs
./node_modules/.bin/astro build
node scripts/check-website-handoff.mjs /path/to/previous-sitemap-0.xml
```

Use the approved private reporting environment to pipe minimized JSON into `node scripts/website-funnel.mjs`. Do not add exports, contact data, notes or credentials to this repository. The report is an offline calculation. It does not schedule a data sync.

- Supply a numeric year and arrays named inquiries, meetings and contracts. Use ISO timestamps with time zones. The reporting year uses America/New_York.
- Use noteMetadata on a website note inside the trusted exporter. Attach pointOfContactId from the linked note target. Pass id, pointOfContactId, createdAt, channel and a test flag. Never send the note body to analytics.
- Meetings use eventId, inquiryId, pointOfContactId, updated, start, status, held, qualified and test. Only the latest status per event counts. Verify the link privately. Direct bookings without a proven source stay unknown.
- Contracts use companyId, opportunityId, inquiryId, pointOfContactId, stage, kind, recurring, agreementId, signedAt, annualCents, existingClient, deletedAt and test. Supply full acquisition history. Require CUSTOMER, kind new, a signed recurring agreement and a matching contact. Never infer signature from CRM stage or an onboarding status alone. Unmatched sales stay unknown. A missing price is reported separately.
- Count first signed companies once, excluding renewals. Organic credit requires first-touch organic_search. The report uses event dates for each stage, so it is a period report and should not be read as a cohort close rate.
