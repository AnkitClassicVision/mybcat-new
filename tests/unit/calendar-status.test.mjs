import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { statusHandler } from '../../api/book/status.mjs';
import { contactHandler } from '../../api/forms/contact.mjs';
import { appointment, ticket, verify, confirmed } from '../../src/utils/calendar-confirmation.mjs';
import { requester, windowLimit } from '../../src/utils/intake-limit.mjs';

const now = Date.now();
const email = 'synthetic@example.org';
const host = 'host@example.org';
const key = randomUUID();
const settings = {
  CONTACT_SINK: 'twenty',
  DISCOVERY_CALENDAR_ID: 'test',
  DISCOVERY_ORGANIZER: host,
  DISCOVERY_TITLE: 'Discovery',
  CONTACT_ID_SECRET: key,
  CALENDAR_CLIENT_ID: 'test',
  CALENDAR_CLIENT_SECRET: 'test',
  CALENDAR_REFRESH_TOKEN: 'test',
};
const value = ticket(email, key, now - 30000);
const auth = verify(value, key, now);
const date = (offset) => new Date(now + offset).toISOString();
const event = {
  id: 'abc',
  summary: 'Discovery (Synthetic)',
  created: date(-15000),
  organizer: { email: host },
  attendees: [{ email, responseStatus: 'accepted' }],
  status: 'confirmed',
  start: { dateTime: date(3600000) },
  end: { dateTime: date(5400000) },
};
const moved = { ...event, start: { dateTime: date(7200000) }, end: { dateTime: date(9000000) } };

const project = 'prj_R0iHVn4L3vU6hjlJE7Uvg3Inqkcs';
const sha = 'a'.repeat(40);
const preview = {
  VERCEL_ENV: 'preview',
  VERCEL_GIT_COMMIT_REF: 'codex/mybcat-lead-podcast-handoff',
  VERCEL_PROJECT_ID: project,
  VERCEL_GIT_COMMIT_SHA: sha,
  VERCEL_URL: 'mybcat-123456789-mybcat.vercel.app',
  VERCEL_BRANCH_URL: 'mybcat-new-git-codex-mybcat-lead-podcast-handoff-mybcat.vercel.app',
  CONTACT_TEST_REVISION: project + ':' + sha,
  CONTACT_ID_SECRET: key,
  CONTACT_SINK: 'twenty',
  DISCOVERY_TITLE: 'Discovery',
  DISCOVERY_ORGANIZER: host,
  DISCOVERY_CALENDAR_ID: 'studio@group.calendar.google.com',
  CALENDAR_QA_PROJECT_NUMBER: '1234567890',
  CALENDAR_QA_READER: 'mybcat-pr182-cal-read@mybcat-example.iam.gserviceaccount.com',
};
const identity = randomUUID();
const branchHeaders = {
  host: preview.VERCEL_BRANCH_URL,
  origin: 'https://' + preview.VERCEL_BRANCH_URL,
  'content-type': 'application/json',
  'x-vercel-oidc-token': identity,
};
function post(handler, body, headers = branchHeaders) {
  return handler({ method: 'POST', headers, body }, {
    setHeader() {},
    status(code) {
      return { json: (data) => ({ code, data }) };
    },
  });
}

test('only the pinned deployment and its exact branch alias accept same-origin forms', async () => {
  const form = contactHandler(preview);
  for (const name of [preview.VERCEL_URL, preview.VERCEL_BRANCH_URL]) {
    const headers = { ...branchHeaders, host: name, origin: 'https://' + name };
    assert.equal((await post(form, {}, headers)).code, 400);
  }
  for (const override of [
    { VERCEL_ENV: 'production' },
    { VERCEL_GIT_COMMIT_REF: 'other' },
    { VERCEL_GIT_COMMIT_SHA: 'b'.repeat(40) },
    { VERCEL_PROJECT_ID: 'prj_other', CONTACT_TEST_REVISION: 'prj_other:' + sha },
    { VERCEL_URL: '' },
    { VERCEL_BRANCH_URL: undefined },
    { VERCEL_BRANCH_URL: preview.VERCEL_BRANCH_URL + '.example.org' },
    { CONTACT_TEST_ORIGIN: 'https://' + preview.VERCEL_URL },
  ]) assert.equal((await post(contactHandler({ ...preview, ...override }), {})).code, 403);
  const other = preview.VERCEL_BRANCH_URL + '.example.org';
  for (const headers of [
    { ...branchHeaders, host: preview.VERCEL_URL },
    { ...branchHeaders, origin: 'https://' + preview.VERCEL_URL },
    { ...branchHeaders, origin: 'https://' + other, host: other, 'x-forwarded-host': preview.VERCEL_BRANCH_URL },
  ]) assert.equal((await post(form, {}, headers)).code, 403);
});

test('invalid credentials, preview context or ticket cannot reach the Google APIs', async () => {
  let calls = 0;
  const deny = () => { calls++; throw Error('unexpected call'); };
  const body = { ticket: value };
  for (const override of [
    { VERCEL_ENV: 'production' },
    { VERCEL_GIT_COMMIT_REF: 'main' },
    { CONTACT_TEST_REVISION: '' },
    { DISCOVERY_CALENDAR_ID: 'primary' },
    { CALENDAR_QA_READER: 'someone@example.org' },
    { CALENDAR_QA_PROJECT_NUMBER: '../project' },
    { CALENDAR_CLIENT_ID: 'mixed' },
    { CALENDAR_CLIENT_SECRET: 'mixed' },
    { CALENDAR_REFRESH_TOKEN: 'mixed' },
  ]) assert.equal((await post(statusHandler({ ...preview, ...override }, deny), body)).code, 403);
  const read = statusHandler(preview, deny);
  assert.equal((await post(read, { ticket: 'invalid' })).code, 403);
  const missing = { ...branchHeaders, 'x-vercel-oidc-token': undefined };
  assert.deepEqual(await post(read, body, missing), { code: 503, data: { confirmed: false } });
  assert.equal(calls, 0);
});

test('the protected reader exchanges a fresh identity for five minutes of read-only events', async () => {
  const grant = randomUUID();
  const access = randomUUID();
  async function probe(items, fail) {
    let calls = 0;
    const fetcher = async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      if (++calls === fail) return new Response(null, { status: 403 });
      if (calls === 1) {
        assert.equal(url, 'https://sts.googleapis.com/v1/token');
        assert.equal(options.body.get('subject_token'), identity);
        assert.equal(options.body.get('audience'),
          '//iam.googleapis.com/projects/1234567890/locations/global/workloadIdentityPools/mybcat-web-pr182-qa/providers/vercel-preview');
        return Response.json({ access_token: grant });
      }
      if (calls === 2) {
        assert.equal(decodeURIComponent(url), 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
          preview.CALENDAR_QA_READER + ':generateAccessToken');
        assert.equal(options.headers.Authorization, 'Bearer ' + grant);
        assert.deepEqual(JSON.parse(options.body),
          { scope: ['https://www.googleapis.com/auth/calendar.events.readonly'], lifetime: '300s' });
        return Response.json({ accessToken: access });
      }
      assert.equal(options.headers.Authorization, 'Bearer ' + access);
      assert.equal(options.method ?? 'GET', 'GET');
      assert.equal(url.origin, 'https://www.googleapis.com');
      assert.equal(decodeURIComponent(url.pathname), '/calendar/v3/calendars/' + preview.DISCOVERY_CALENDAR_ID + '/events');
      assert.ok(!url.href.includes('synthetic'));
      return Response.json({ items });
    };
    const result = await post(statusHandler(preview, fetcher), { ticket: value });
    assert.equal(calls, fail ?? 3);
    for (const secret of [identity, grant, access, value, email])
      assert.ok(!JSON.stringify(result).includes(secret));
    return result;
  }
  for (const fail of [1, 2, 3])
    assert.deepEqual(await probe([], fail), { code: 503, data: { confirmed: false } });
  const absent = { code: 200, data: { confirmed: false } };
  assert.deepEqual(await probe([]), absent);
  const saved = await probe([event]);
  assert.equal(saved.code, 200);
  assert.equal(saved.data.confirmed, true);
  assert.match(saved.data.receipt, /^[a-f0-9]{64}$/);
  assert.deepEqual(await probe([moved]), saved);
  assert.deepEqual(await probe([{ ...event, attendees: [] }]), absent);
  assert.deepEqual(await probe([{ ...event, status: 'cancelled' }]), absent);
});

function calendar(...pages) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(String(url));
    assert.equal(init.redirect, 'error');
    if (typeof url === 'string') {
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      return Response.json({ access_token: 'test' });
    }
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.equal(url.searchParams.get('showDeleted'), 'false');
    assert.match(url.searchParams.get('fields'), /recurringEventId/);
    assert.equal(init.cache, 'no-store');
    assert.ok(!url.href.includes('synthetic'));
    const index = Number(url.searchParams.get('pageToken') || 0);
    return Response.json({
      items: pages[index],
      nextPageToken: index + 1 < pages.length ? String(index + 1) : undefined,
    });
  };
  return { fetcher, calls };
}

test('rejects malformed, old, recurring and non-appointment events and declined or hidden attendees', () => {
  assert.equal(appointment(event, settings, auth, now), true);
  assert.equal(appointment(null, settings, auth, now), false);
  for (const change of [
    { id: ' ' },
    { summary: 'Discovery (' },
    { summary: 'Discovery (name) unrelated' },
    { organizer: { email } },
    { created: date(-40000) },
    { status: 'cancelled' },
    { end: { dateTime: date(7200000) } },
    { eventType: 'outOfOffice' },
    { recurringEventId: 'other' },
    { recurrence: ['RRULE:DAILY'] },
    { attendeesOmitted: true },
    { attendees: {} },
    { attendees: [null] },
    ...[
      { self: true },
      { resource: true },
      { organizer: true },
      { responseStatus: 'declined' },
      { responseStatus: 'invalid' },
    ].map((item) => ({ attendees: [{ email, ...item }] })),
  ])
    assert.equal(appointment({ ...event, ...change }, settings, auth, now), false);
});

test('one stable receipt survives a move, cancellation clears it and incomplete or ambiguous pages fail closed', async () => {
  const run = (...pages) => confirmed(auth, settings, calendar(...pages).fetcher);
  assert.equal(await run([]), null);
  const receipt = await run([event]);
  assert.match(receipt, /^[a-f0-9]{64}$/);
  assert.equal(await run([], [moved]), receipt);
  assert.equal(await run([event], [moved]), receipt);
  assert.equal(await run([{ ...moved, status: 'cancelled' }]), null);
  assert.equal(await run([event], [{ ...event, id: 'different' }]), null);
  await assert.rejects(run([event], [], [], []), /incomplete/);
  await assert.rejects(run([event], null), /calendar/);
});

test('polling is same-origin, bounded per ticket and does not contact Google on rejection', async () => {
  const { fetcher, calls } = calendar([moved]);
  const handler = statusHandler(settings, fetcher);
  const headers = { origin: 'https://mybcat.com', host: 'mybcat.com', 'content-type': 'application/json' };
  const send = (body, extra = {}) => {
    const response = {};
    return handler(
      { method: 'POST', headers: { ...headers, ...extra }, body },
      {
        setHeader(k, v) {
          response[k] = v;
        },
        status(code) {
          return { json: (data) => ({ data, code, headers: response }) };
        },
      },
    );
  };
  const body = { ticket: value };
  assert.equal((await send(body, { 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await send({ ticket: value + 'a' })).code, 403);
  assert.equal((await send({ ticket: 'x'.repeat(1050) })).code, 413);
  assert.equal(calls.length, 0);
  for (let i = 0; i < 6; i++) {
    const answer = await send(body);
    assert.equal(answer.code, 200);
    assert.equal(answer.data.confirmed, true);
    assert.equal(answer.headers['Cache-Control'], 'no-store');
    assert.match(answer.data.receipt, /^[a-f0-9]{64}$/);
  }
  const limited = await send(body);
  assert.equal(limited.code, 429);
  assert.ok(+limited.headers['Retry-After'] > 0);
  assert.equal(limited.data.confirmed, false);
  assert.equal(calls.length, 12);
});

test('intake limits expire, preserve retries and ignore client forwarding headers', () => {
  const wait = windowLimit(1, 60000);
  assert.equal(wait('visitor', 'first', 0), 0);
  assert.equal(wait('visitor', 'first', 1000), 0);
  assert.equal(wait('visitor', 'second', 1000), 59);
  assert.equal(wait('other', 'first', 2000), 0);
  assert.equal(wait('visitor', 'second', 60000), 0);
  const req = {
    headers: { 'x-forwarded-for': '192.0.2.1', 'x-vercel-forwarded-for': '192.0.2.2' },
    socket: { remoteAddress: '127.0.0.1' },
  };
  assert.equal(requester(req, {}), '127.0.0.1');
  assert.equal(requester(req, { VERCEL: '1' }), '192.0.2.2');
  req.headers['x-vercel-forwarded-for'] = 'spoofed';
  assert.equal(requester(req, { VERCEL: '1' }), 'unknown');
});

test('funnel counts a move once and never revives a cancelled booking on an out-of-order replay', async () => {
  const { report } = await import('../../scripts/website-funnel.mjs');
  const snapshot = {
    eventId: 'appointment',
    status: 'confirmed',
    start: '2026-12-20T12:00:00Z',
    updated: '2026-12-14T12:00:00Z',
  };
  const move = { ...snapshot, start: '2026-12-21T13:00:00Z', updated: '2026-12-15T12:00:00Z' };
  const cancel = { eventId: snapshot.eventId, status: 'cancelled', updated: move.updated };
  const count = (...meetings) => report({ year: 2026, meetings }).byFirstTouch.unknown?.confirmed ?? 0;
  assert.equal(count(snapshot, move, snapshot), 1);
  assert.equal(count(move, cancel, snapshot), 0);
  assert.equal(count(cancel, move, snapshot), 0);
  assert.equal(count(snapshot, { ...move, start: '2027-01-06T13:00:00Z' }), 0);
});

test('a cancellation without an update time is not undone by a stale replay in either order', async () => {
  const { report } = await import('../../scripts/website-funnel.mjs');
  const prior = { eventId: 'fixture', start: '2026-11-03T15:00:00Z', status: 'confirmed', updated: '2026-10-11T12:00:00Z' };
  const cancellation = { eventId: prior.eventId, status: 'cancelled' };
  for (const meetings of [[prior, cancellation], [cancellation, prior], [prior, cancellation, prior]]) {
    const summary = report({ year: 2026, meetings });
    assert.equal(summary.byFirstTouch.unknown?.confirmed ?? 0, 0);
  }
});

test('private matches use the original booking time, without guessing a direct or ambiguous source', async () => {
  const { report } = await import('../../scripts/website-funnel.mjs');
  const lead = { id: 'lead-fixture', pointOfContactId: 'person-fixture', channel: 'organic_search', createdAt: '2026-05-07T18:00:00Z' };
  const booked = { eventId: 'fixture-event', start: '2026-06-19T12:00:00Z', updated: '2026-05-07T18:10:00Z',
    bookedAt: '2026-05-07T18:05:00Z', pointOfContactId: lead.pointOfContactId, status: 'confirmed', matchVerified: true };
  const moved = { ...booked, updated: '2026-05-10T02:00:00Z', start: '2026-07-20T12:00:00Z' };
  const summary = (meetings, inquiries = [lead]) => report({ year: 2026, inquiries, meetings });
  const known = summary([moved, booked, moved], [lead, lead, { ...lead, id: 'after', createdAt: '2026-06-01T20:00:00Z' }]);
  assert.equal(known.byFirstTouch.organic_search.confirmed, 1);
  assert.equal(summary([{ ...booked, inquiryId: lead.id, bookedAt: null }]).byFirstTouch.organic_search.confirmed, 1);
  assert.doesNotMatch(JSON.stringify(known), /fixture|2026-/);
  for (const event of [
    { ...booked, matchVerified: false }, { ...moved, bookedAt: undefined }, { ...moved, bookedAt: null },
    { ...moved, inquiryId: 'bad' }, { ...moved, pointOfContactId: 'wrong' },
    { ...booked, inquiryId: lead.id, bookedAt: '2026-05-07T17:59:59Z' },
    { ...booked, bookedAt: 'invalid' }, { ...moved, bookedAt: '2026-07-30T18:00:00Z' },
  ]) assert.equal(summary([event]).byFirstTouch.unknown.confirmed, 1);
  assert.equal(summary([booked], [lead, { ...lead, id: 'another' }]).byFirstTouch.unknown.confirmed, 1);
});

test('signed history disqualifies prior customers, and a known loss never counts as a sale', async () => {
  const { report } = await import('../../scripts/website-funnel.mjs');
  const lead = { id: 'lead', pointOfContactId: 'source', createdAt: '2026-02-02T12:00:00Z', channel: 'organic_search' };
  const win = { companyId: 'new', opportunityId: 'sale', inquiryId: lead.id, pointOfContactId: lead.pointOfContactId,
    stage: 'CUSTOMER', kind: 'new', recurring: true, agreementId: 'agreement', signedAt: '2026-04-12T15:00:00Z' };
  const earlier = { ...win, agreementId: 'prior', signedAt: '2025-06-01T12:00:00Z', opportunityId: 'past' };
  const loss = { ...win, companyId: 'lost', opportunityId: 'loss', stage: 'LOST', agreementId: null, signedAt: null };
  const count = (...contracts) => report({ year: 2026, inquiries: [lead], contracts }).organicWins;
  assert.equal(count(win, win, loss), 1);
  assert.equal(count(loss), 0);
  for (const sameTime of [
    { ...win, recurring: false, agreementId: 'setup' }, { ...win, opportunityId: null },
  ]) {
    assert.equal(count(win, sameTime), 1);
    assert.equal(count(sameTime, win), 1);
  }
  for (const conflict of [{ ...win, kind: 'renewal' }, { ...win, existingClient: true }]) {
    assert.equal(count(win, conflict), 0);
    assert.equal(count(conflict, win), 0);
  }
  const conflicting = { ...win, annualCents: 1200, inquiryId: 'unmatched', opportunityId: 'other' };
  for (const contracts of [[win, conflicting], [conflicting, win]]) {
    const result = report({ year: 2026, inquiries: [lead], contracts });
    assert.equal(result.organicWins, 0);
    assert.equal(result.byFirstTouch.unknown.newPractices, 1);
    assert.equal(result.byFirstTouch.unknown.unpriced, 1);
  }
  for (const prior of [{ ...earlier, kind: 'renewal' }, { ...earlier, existingClient: true }, earlier]) {
    assert.equal(count(win, prior), 0);
    assert.equal(count(prior, win), 0);
    assert.equal(count(win, { ...prior, test: true }), 1);
  }
});

test('a new-business label cannot override contrary sales evidence', async () => {
  const { report } = await import('../../scripts/website-funnel.mjs');
  const lead = { id: 'source', pointOfContactId: 'person', createdAt: '2026-02-02T12:00:00Z', channel: 'organic_search' };
  const signed = {
    companyId: 'practice', opportunityId: 'deal', inquiryId: lead.id, pointOfContactId: lead.pointOfContactId,
    stage: 'CUSTOMER', kind: 'new', recurring: true, agreementId: 'signed', signedAt: '2026-04-12T15:00:00Z',
    bcatOpportunityType: 'NEW_BUSINESS', upsellOrNewDeal: 'NEW_DEAL', bcatDiscoveryOutcome: 'WON_TO_ONBOARDING',
  };
  const count = (...contracts) => report({ year: 2026, inquiries: [lead], contracts }).organicWins;
  assert.equal(count(signed, signed), 1);
  for (const contradiction of [
    { onboardingStatus: 'EXISTING_CLIENT' }, { bcatDiscoveryOutcome: 'CLOSED_LOST' },
    { closedLostReason: 'DUPLICATE_TEST' }, { bcatOpportunityType: 'UPSELL_EXPANSION' },
    { bcatOpportunityType: 'WIN_BACK' }, { bcatOpportunityType: 'ACQUISITION' },
    { upsellOrNewDeal: 'RENEWAL' }, { upsellOrNewDeal: 'UPSELL' }, { upsellOrNewDeal: 'EXPANSION' },
  ]) {
    const rejected = { ...signed, ...contradiction };
    assert.equal(count(rejected), 0);
    assert.equal(count(rejected, signed), 0);
    assert.equal(count(signed, rejected), 0);
  }
  for (const missing of [
    { agreementId: ' ' }, { agreementId: true }, { recurring: 'false' }, { signedAt: '2026-04-12T15:00:00' },
  ]) assert.equal(count({ ...signed, ...missing }), 0);
  const renewal = { ...signed, agreementId: 'second', signedAt: '2026-09-01T13:00:00Z', upsellOrNewDeal: 'RENEWAL' };
  assert.equal(count(renewal, signed), 1);
  assert.equal(count(signed, renewal), 1);
  const setup = { ...signed, agreementId: 'setup', kind: 'setup', recurring: false };
  assert.equal(count(signed, setup), 1);
  assert.equal(count(setup, signed), 1);
  assert.equal(count({ ...signed, kind: 'setup', recurring: false }, signed), 1);
  assert.equal(count({ ...signed, kind: 'setup', recurring: false }), 0);
  const legacy = { companyId: signed.companyId, stage: 'CUSTOMER', onboardingStatus: 'EXISTING_CLIENT',
    signedAt: '2025-04-10' };
  assert.equal(count(legacy, signed), 0);
  assert.equal(count(signed, legacy), 0);
  assert.equal(count(signed, { ...legacy, test: true }), 1);
  assert.equal(count(signed, { ...legacy, deletedAt: '2025-05-01T18:00:00Z' }), 1);
});
