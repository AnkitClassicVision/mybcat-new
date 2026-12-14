/* global window, document, innerWidth */
// Run after astro build. No live network or tracking. Use the real handler with a synthetic GraphQL transport.
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { resolve, extname } from 'node:path';
import { statusHandler } from '../api/book/status.mjs';
import { contactHandler } from '../api/forms/contact.mjs';
import { campaigns } from '../src/utils/campaigns.mjs';

const origin = 'https://preview.example.org';
const root = resolve('.vercel/output/static');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const env = {
  CONTACT_ID_SECRET: randomUUID(),
  CONTACT_TEST_ORIGIN: origin,
  VERCEL_ENV: 'preview',
  TWENTY_GRAPHQL_URL: 'https://crm.example.org/graphql',
  TWENTY_API_KEY: 'fixture',
  DISCOVERY_CALENDAR_ID: 'test',
  DISCOVERY_TITLE: 'Discovery',
  DISCOVERY_ORGANIZER: 'host@example.org',
  CALENDAR_CLIENT_ID: 'fixture',
  CALENDAR_CLIENT_SECRET: 'fixture',
  CALENDAR_REFRESH_TOKEN: 'fixture',
};
const errors = [];
async function open(path, width, onSubmit) {
  const page = await browser.newPage({ viewport: { width, height: 850 } });
  page.setDefaultTimeout(4500);
  page.on('pageerror', (e) => errors.push([path, e.message]));
  await page.addInitScript(() => {
    // Hold only the calendar poll until the test creates an appointment.
    window.polls = [];
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...args) =>
      ms === 30000 ? window.polls.push(fn) : schedule(fn, ms, ...args);
    window.captured = [];
    window.posthog = { capture: (event, props) => window.captured.push({ event, ...props }) };
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/forms/contact' && onSubmit) return onSubmit(route);
    const file = resolve(root, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(root + '/') || !extname(file)) return route.abort();
    await route.fulfill({ path: file }).catch(() => route.abort());
  });
  await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.MyBCATLeadSource);
  return page;
}
async function campaignTest(campaign, width) {
  const path = campaigns[campaign]?.path || '/contact/';
  const requests = [],
    state = {};
  const gate = Promise.withResolvers();
  const transport = async (url, init) => {
    const {
      query,
      variables: { data },
    } = JSON.parse(init.body);
    for (const [op, key] of [
      ['FindContact', 'people'],
      ['InquiryNote', 'notes'],
      ['Receipt', 'noteTargets'],
    ]) {
      if (query.includes(op))
        return Response.json({ data: { [key]: { edges: state[key] ? [{ node: state[key] }] : [] } } });
    }
    for (const [op, key] of [
      ['createPerson', 'people'],
      ['createNoteTarget', 'noteTargets'],
      ['createNote', 'notes'],
    ]) {
      if (!query.includes(op + '(')) continue;
      assert.equal(state[key], undefined, 'duplicate ' + key);
      state[key] = data;
      return Response.json({ data: { [op]: data } });
    }
    throw Error('unexpected operation');
  };
  const page = await open(path + '?utm_source=partner&utm_medium=email', width, async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const settings =
      requests.length === 1 ? env : { ...env, CONTACT_SINK: 'twenty', CAMPAIGN_SINK: 'twenty' };
    if (requests.length === 2) return route.fulfill({ status: 422, json: { status: 'rejected' } });
    if (requests.length === 3)
      return route.fulfill({ json: { status: 'saved', requestKey: randomUUID(), receipt: 'wrong' } });
    if (requests.length === 4) return route.abort();
    const result = await contactHandler(settings, transport)(
      {
        method: 'POST',
        body,
        headers: { host: 'preview.example.org', origin, 'content-type': 'application/json' },
      },
      {
        setHeader() {},
        status(code) {
          return { json: (json) => ({ status: code, json }) };
        },
      },
    );
    if (requests.length === 5) return route.abort(); // response lost after all three writes
    if (requests.length === 6) await gate.promise;
    await route.fulfill(result);
  });
  let appointment;
  const calendar = statusHandler({ ...env, CAMPAIGN_SINK: 'twenty' }, async (url) =>
    Response.json(
      typeof url === 'string' ? { access_token: 'fixture' } : { items: appointment ? [appointment] : [] },
    ),
  );
  await page.route(origin + '/api/book/status', async (route) => {
    const result = await calendar(
      {
        method: 'POST',
        body: route.request().postDataJSON(),
        headers: { host: 'preview.example.org', origin, 'content-type': 'application/json' },
      },
      {
        setHeader() {},
        status(status) {
          return { json: (json) => ({ status, json }) };
        },
      },
    );
    await route.fulfill(result);
  });
  const roi = campaign === 'roi-calculator',
    kit = campaign.startsWith('idoc-');
  if (roi) {
    await page.locator('.calculate-btn').scrollIntoViewIfNeeded();
    await page.waitForSelector('astro-island:not([ssr]) .calculate-btn');
    await page.click('.calculate-btn');
    const estimate = await page.innerText('.results-section');
    for (const n of ['$28,350', '$26,950', '$2,100']) assert.ok(estimate.includes(n), n);
  }
  const form = page.locator(roi ? 'form:has(#workEmail)' : kit ? '#idoc-kit-form' : '#contact-form');
  const email = 'synthetic@example.org';
  for (const [name, id, value] of [
    ['firstname', 'firstName', 'Fixture'],
    ['lastname', 'lastName', 'Synthetic'],
    ['email', 'workEmail', email],
    ['mobilephone', 'mobilePhone', '2025550101'],
  ]) {
    await form.locator(roi ? '#' + id : '[name=' + name + ']').fill(value);
  }
  if (roi) await form.locator('#companyName').fill('Example Practice');
  const btn = form.locator('[type=submit]');
  const success = page.locator(roi ? 'p[role=status]' : kit ? '#idoc-kit-thanks' : '#post-submit-state');
  const event = roi ? 'roi_calculator_email_submitted' : 'contact_form_submitted';
  const count = () =>
    page.evaluate((event) => window.captured.filter((r) => r.event === event).length, event);
  for (let i = 1; i <= 5; i++) {
    await btn.evaluate((b) => b.click());
    await form.getByText(/couldn’t confirm/).waitFor();
    assert.equal(requests.length, i);
    assert.equal(await success.isVisible(), false);
    assert.equal(await count(), 0);
    assert.equal(await form.locator(roi ? '#workEmail' : '[name=email]').inputValue(), email);
    assert.equal(await page.locator('iframe#meetings-iframe[src]').count(), 0);
    if (roi) assert.ok(await page.locator('.results-section').isVisible());
    if (campaign === 'idoc' || campaign === 'odof')
      assert.ok(await page.locator('a[href*="-direct"]').isVisible());
  }
  await btn.evaluate((b) => b.click());
  await form.evaluate((node) => node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  assert.equal(await btn.isDisabled(), true);
  assert.equal(await success.isVisible(), false);
  gate.resolve();
  await success.waitFor();
  assert.equal(requests.length, 6);
  for (const body of requests) assert.deepEqual(body, requests[0]);
  assert.equal(state.noteTargets.noteId, state.notes.id);
  assert.equal(state.noteTargets.targetPersonId, state.people.id);
  assert.ok(state.notes.bodyV2.blocknote.includes(campaign));
  assert.equal(await count(), 1);
  const tags = await page.evaluate(() => [window.captured, window.dataLayer]);
  assert.equal(tags[1].filter((e) => e.event === 'mybcat_' + event).length, 1);
  assert.doesNotMatch(
    JSON.stringify(tags),
    /Fixture|Synthetic|2025550101|@example|Example Practice|mybcat_booking_confirmed|discovery_call_scheduled/i,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    path + ' overflow',
  );
  const poll = () =>
    page.evaluate(async () => {
      await window.polls.shift()();
    });
  const bookings = () =>
    page.evaluate(() => [
      window.captured.filter((x) => x.event === 'discovery_call_scheduled').length,
      window.dataLayer.filter((x) => x.event === 'mybcat_booking_confirmed').length,
    ]);
  await poll();
  assert.deepEqual(await bookings(), [0, 0]);
  appointment = {
    id: 'synthetic',
    status: 'confirmed',
    created: new Date().toISOString(),
    summary: 'Discovery',
    organizer: { email: env.DISCOVERY_ORGANIZER },
    attendees: [{ email }],
    start: { dateTime: '2099-01-09T10:00:00-05:00' },
    end: { dateTime: '2099-01-09T10:30:00-05:00' },
  };
  await poll();
  assert.deepEqual(await bookings(), [1, 1]);
  assert.equal(await page.evaluate(() => window.polls.length), 0);
  console.log(
    width,
    campaign,
    '6 requests, 1 person + linked note, 1 inquiry & 1 booking per local collector',
  );
  await page.close();
}
try {
  for (const width of [390, 1366]) {
    for (const campaign of [...Object.keys(campaigns), 'contact']) await campaignTest(campaign, width);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
