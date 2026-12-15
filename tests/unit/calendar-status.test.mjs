import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { statusHandler } from '../../api/book/status.mjs';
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
