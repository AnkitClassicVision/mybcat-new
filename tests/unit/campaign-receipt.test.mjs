import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { contactHandler } from '../../api/forms/contact.mjs';
import { parseCampaign } from '../../src/utils/campaign-intake.mjs';
import { campaigns } from '../../src/utils/campaigns.mjs';
import { appointment, confirmed, ticket, verify } from '../../src/utils/calendar-confirmation.mjs';

const origin = 'https://preview.example.org';
const headers = { origin, host: 'preview.example.org', 'content-type': 'application/json' };
const input = {
  requestKey: randomUUID(),
  campaign: 'idoc-qr',
  fields: { firstname: 'Synthetic', lastname: 'Test', email: 'qa@example.org', mobilephone: '2025550101' },
};
const run = (env, fetcher, body = input) =>
  contactHandler({ VERCEL_ENV: 'preview', CONTACT_TEST_ORIGIN: origin, ...env }, fetcher)(
    { method: 'POST', headers, body },
    {
      setHeader() {},
      status(code) {
        return { json: (body) => ({ code, body }) };
      },
    },
  );

test('campaign routes are explicit, bounded and isolated from the default contact writer', async () => {
  for (const campaign of ['unknown', '__proto__', null, ['idoc'], 'roi-calculator']) {
    assert.equal((await run({}, null, { ...input, campaign })).code, 400);
  }
  for (const campaign of Object.keys(campaigns).filter((k) => k !== 'roi-calculator')) {
    const parsed = parseCampaign({
      ...input,
      campaign,
      fields: { ...input.fields, promo_code: 'fake', variant: 'fake' },
    });
    assert.equal(parsed.contact.source, campaigns[campaign].source);
    assert.equal(parsed.contact.variant, campaigns[campaign].variant);
    assert.equal(parsed.contact.promo_code, campaigns[campaign].promo);
    assert.equal((await run({ CONTACT_SINK: 'twenty' }, null, { ...input, campaign })).code, 503);
  }
  assert.equal((await run({ CONTACT_TEST_ORIGIN: '' })).code, 403);
});

test('bridge requires a matching receipt and sends a stable idempotency key after ambiguous failure', async () => {
  const env = {
    CAMPAIGN_SINK: 'bridge',
    CAMPAIGN_BRIDGE_URL: 'https://test.example.org/',
    CAMPAIGN_BRIDGE_TOKEN: 'fixture',
  };
  const saved = { status: 'saved', requestKey: input.requestKey, receipt: randomUUID() };
  for (const body of [
    null,
    {},
    { ...saved, error: true },
    { ...saved, status: 'rejected' },
    { ...saved, receipt: ' ' },
    { ...saved, requestKey: randomUUID() },
  ]) {
    assert.equal((await run(env, async () => Response.json(body))).code, 503);
  }
  const writes = new Set();
  let calls = 0;
  const receiver = async (url, init) => {
    calls++;
    writes.add(init.headers['Idempotency-Key']);
    const body = JSON.parse(init.body);
    assert.equal(body.context.source, 'idoc-connections');
    assert.equal(body.requestKey, input.requestKey);
    if (calls === 1) throw Error('timeout');
    return Response.json(saved);
  };
  assert.equal((await run(env, receiver)).code, 503);
  assert.deepEqual((await run(env, receiver)).body, saved);
  assert.deepEqual([...writes], [input.requestKey]);
  assert.equal(
    (
      await run(
        { ...env, CAMPAIGN_BRIDGE_URL: 'https://estate-form-bridge.mybcat-estate.workers.dev' },
        receiver,
      )
    ).code,
    503,
  );
  assert.equal(calls, 2);
});

test('a moved appointment keeps one opaque receipt and a cancelled or declined one does not confirm', async () => {
  const now = Date.now(),
    key = randomUUID();
  const env = {
    CONTACT_ID_SECRET: key,
    DISCOVERY_ORGANIZER: 'host@example.org',
    DISCOVERY_TITLE: 'Discovery',
    DISCOVERY_CALENDAR_ID: 'test',
  };
  const auth = verify(ticket(input.fields.email, key, now - 5000), key, now);
  const event = {
    id: 'test',
    status: 'confirmed',
    created: new Date(now - 1000).toISOString(),
    summary: 'Discovery',
    organizer: { email: env.DISCOVERY_ORGANIZER },
    attendees: [{ email: input.fields.email }],
    start: { dateTime: '2099-01-09T10:00:00-05:00' },
    end: { dateTime: '2099-01-09T10:30:00-05:00' },
  };
  const fetcher = async (url) =>
    Response.json(typeof url === 'string' ? { access_token: 'fixture' } : { items: [event] });
  const first = await confirmed(auth, env, fetcher);
  assert.match(first, /^[a-f0-9]{64}$/);
  event.start.dateTime = '2099-07-10T10:00:00-04:00';
  event.end.dateTime = '2099-07-10T10:30:00-04:00';
  assert.equal(await confirmed(auth, env, fetcher), first);
  assert.equal(
    appointment(
      { ...event, attendees: [{ email: input.fields.email, responseStatus: 'declined' }] },
      env,
      auth,
    ),
    false,
  );
  event.status = 'cancelled';
  assert.equal(await confirmed(auth, env, fetcher), null);
});
