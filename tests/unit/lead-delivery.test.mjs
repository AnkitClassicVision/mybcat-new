import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contactHandler } from '../../api/forms/contact.mjs';
import { analyticsSettings, isLeadPage } from '../../src/utils/analytics-settings.mjs';
import { campaigns } from '../../src/utils/campaigns.mjs';
import { inquiryMailer, mailbox } from '../../src/utils/inquiry-mail.mjs';

const host = 'mybcat-123456789-mybcat.vercel.app';
const inbox = 'qa-website@mybcat.com';
const settings = {
  VERCEL_ENV: 'preview',
  CONTACT_TEST_ORIGIN: 'https://' + host,
  CONTACT_ID_SECRET: randomUUID(),
  CONTACT_SINK: 'twenty',
  CAMPAIGN_SINK: 'twenty',
  TWENTY_QA_REST_URL: 'https://crm.example.org/rest',
  TWENTY_QA_WORKSPACE_ID: randomUUID(),
  TWENTY_QA_REST_KEY: randomUUID(),
  TWENTY_FOLLOWUP_ASSIGNEE_ID: randomUUID(),
  MAIL_SINK: 'gmail',
  GMAIL_QA_FROM: inbox,
  GMAIL_QA_CLIENT_ID: 'test',
  GMAIL_QA_CLIENT_SECRET: randomUUID(),
  GMAIL_QA_REFRESH_TOKEN: randomUUID(),
};
const fields = {
  firstname: 'Fixture',
  lastname: 'Synthetic',
  email: 'synthetic-abcdef12-idoc-qr-390@example.org',
  mobilephone: '2025550101',
};
const kit = { campaign: 'idoc-qr', requestKey: randomUUID(), fields };
const sendScope = 'https://www.googleapis.com/auth/gmail.send';

function submitWith(fetcher, config = settings) {
  const handler = contactHandler(config, fetcher);
  return (body = kit, headers = {}) =>
    handler(
      {
        method: 'POST',
        headers: {
          host,
          origin: settings.CONTACT_TEST_ORIGIN,
          'content-type': 'application/json',
          ...headers,
        },
        body,
      },
      {
        setHeader() {},
        status(code) {
          return { json: (json) => ({ code, json }) };
        },
      },
    );
}

// A closed fixture with no default fetch path. Stores only generated test input.
function fixture(t, { scope = sendScope, loseReply = false, loseLink = false, ambiguous = false } = {}) {
  const rows = {},
    messages = [],
    writes = [],
    logs = [];
  let tokens = 0;
  t.mock.method(globalThis.console, 'info', (line) => logs.push(JSON.parse(line)));
  const objects = ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets'].map((namePlural) => ({
    namePlural,
    workspaceId: settings.TWENTY_QA_WORKSPACE_ID,
    ...(namePlural === 'people' && { duplicateCriteria: [['emailsPrimaryEmail']] }),
  }));
  const operations = {
    people: 'createPerson',
    notes: 'createNote',
    noteTargets: 'createNoteTarget',
    tasks: 'createTask',
    taskTargets: 'createTaskTarget',
  };
  const fetcher = async (url, init) => {
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.ok(!String(url).includes('synthetic'));
    if (typeof url === 'string') {
      assert.equal(init.method, 'POST');
      if (url === 'https://oauth2.googleapis.com/token') {
        tokens++;
        assert.equal(init.body.get('refresh_token'), settings.GMAIL_QA_REFRESH_TOKEN);
        return Response.json({ access_token: 'offline', scope });
      }
      assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
      assert.equal(init.headers.Authorization, 'Bearer offline');
      messages.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
      if (loseReply) throw Error('lost provider response');
      return Response.json({ id: randomUUID() });
    }
    assert.equal(url.origin, 'https://crm.example.org');
    assert.equal(init.headers.authorization, 'Bearer ' + settings.TWENTY_QA_REST_KEY);
    if (url.pathname === '/rest/metadata/objects') return Response.json({ data: { objects } });
    if (url.pathname === '/rest/people/duplicates') {
      assert.equal(init.method, 'POST');
      assert.equal(JSON.parse(init.body).data[0].emails.primaryEmail, fields.email);
      const matches = rows.people ? [rows.people] : [];
      return Response.json({
        data: [
          { personDuplicates: matches, totalCount: matches.length, pageInfo: { hasNextPage: ambiguous } },
        ],
      });
    }
    const collection = url.pathname.split('/').pop();
    assert.ok(Object.hasOwn(operations, collection));
    if (init.method === 'GET') {
      assert.notEqual(collection, 'people');
      const data = rows[collection] ? [rows[collection]] : [];
      return Response.json({
        data: { [collection]: data },
        totalCount: data.length,
        pageInfo: { hasNextPage: false },
      });
    }
    assert.equal(init.method, 'POST');
    writes.push(collection);
    if (rows[collection]) return Response.json({ errors: [{}] }, { status: 409 });
    rows[collection] = { ...JSON.parse(init.body), createdAt: new Date(Date.now() - 2000).toISOString() };
    if (collection === 'tasks') rows.tasks.status = 'TODO';
    if (collection === 'taskTargets' && loseLink) throw Error('lost link response');
    return Response.json({ data: { [operations[collection]]: rows[collection] } });
  };
  return {
    submit: submitWith(fetcher),
    rows,
    writes,
    messages,
    logs,
    get tokens() {
      return tokens;
    },
  };
}

for (const loseReply of [false, true]) {
  test(
    'confirmed task sends one alert and kit through repeated submissions with ' +
      (loseReply ? 'lost' : 'successful') +
      ' provider replies',
    async (t) => {
      const f = fixture(t, { loseReply });
      const first = await f.submit();
      assert.equal(first.code, 200);
      assert.equal(first.json.status, 'saved');
      assert.deepEqual(await f.submit(), first);
      assert.deepEqual(await f.submit(), first);
      assert.deepEqual(f.writes, ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets']);
      assert.equal(f.rows.tasks.assigneeId, settings.TWENTY_FOLLOWUP_ASSIGNEE_ID);
      assert.ok(f.rows.tasks.title.endsWith(first.json.receipt.slice(0, 13)));
      assert.equal(f.tokens, 1);
      assert.equal(f.messages.length, 2);
      for (const raw of f.messages) {
        assert.ok(raw.includes('To: ' + inbox + '\r\n'));
        assert.doesNotMatch(raw, /^(Cc|Bcc|Reply-To):/im);
        assert.doesNotMatch(raw, /synthetic-|2025550101/i);
        assert.ok(raw.includes('[' + first.json.receipt.slice(0, 13) + ']'));
      }
      const [alert] = f.messages.filter((x) => x.includes('Website follow-up - idoc-qr'));
      const [materials] = f.messages.filter((x) => x.includes('IDOC Connections practice kit'));
      assert.ok(!alert.includes('attachment;'));
      assert.equal(materials.match(/Content-Disposition: attachment;/g)?.length, 2);
      assert.equal(f.logs.length, 2);
      assert.ok(f.logs.every((x) => x.status === (loseReply ? 'verify' : 'accepted')));
      assert.doesNotMatch(JSON.stringify(f.logs), /synthetic|@|2025550101|offline/);
    },
  );
}
test('lost link acknowledgement cannot cause a duplicate send', async (t) => {
  const f = fixture(t, { loseLink: true });
  assert.equal((await f.submit()).code, 503);
  assert.equal((await f.submit()).code, 200);
  assert.equal(f.tokens, 0);
  assert.equal(f.writes.length, 5);
  assert.ok(f.rows.tasks.title.includes('idoc-qr'));
});
test('refuses a partial duplicate search before any writes or mail', async (t) => {
  const f = fixture(t, { ambiguous: true });
  assert.equal((await f.submit()).code, 503);
  assert.deepEqual(f.writes, []);
  assert.equal(f.tokens, 0);
});
test('over-scoped OAuth credentials never send a message', async (t) => {
  const f = fixture(t, { scope: sendScope + ' https://mail.google.com/' });
  assert.equal((await f.submit()).code, 200);
  assert.equal(f.messages.length, 0);
  assert.deepEqual(
    f.logs.map((x) => x.status),
    ['verify', 'verify'],
  );
});
test('preview cannot route mail through a live inbox or requester-supplied headers', () => {
  assert.equal(mailbox('a+b@example.org'), true);
  for (const input of ['a..b@example.org', 'a@localhost', 'a@x.org,b@y.com', 'a@x.org\r\nBcc: extra@x.org'])
    assert.equal(mailbox(input), false);
  for (const change of [
    { LEAD_SALES_INBOX: 'other@mybcat.com' },
    { GMAIL_QA_FROM: 'sales@mybcat.com' },
    { GMAIL_QA_FROM: 'qa-office@example.org' },
    { GMAIL_QA_REFRESH_TOKEN: '' },
    { TWENTY_FOLLOWUP_ASSIGNEE_ID: '' },
    { VERCEL_ENV: 'production' },
    { VERCEL_ENV: 'development' },
  ])
    assert.throws(() => inquiryMailer({ ...settings, ...change }, fields), /configuration/);
  assert.throws(() => inquiryMailer(settings, { ...fields, email: 'a@example.org' }), /configuration/);
});
test('spam traps, body limits, cross-site requests and throttled retries make no external requests', async () => {
  let calls = 0;
  const submit = submitWith(async () => {
    calls++;
    throw Error('unexpected');
  });
  assert.equal((await submit({ ...kit, fields: { ...fields, fax: 'bot' } })).code, 400);
  assert.equal((await submit({ ...kit, fax: 'bot' })).code, 400);
  assert.equal((await submit(kit, { 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await submit(kit, { 'content-length': '17000' })).code, 413);
  assert.equal((await submit({ ...kit, padding: 'x'.repeat(17000) })).code, 413);
  for (let i = 0; i < 26; i++) assert.equal((await submit({})).code, 400);
  assert.equal((await submit(kit)).code, 429);
  assert.equal(calls, 0);
});
test('preview never inherits business analytics or accepts mixed Google destinations', () => {
  const live = analyticsSettings({ VERCEL_ENV: 'production', PUBLIC_POSTHOG_PROJECT_TOKEN: 'phc_live' });
  const env = { VERCEL_ENV: 'preview', PUBLIC_POSTHOG_PROJECT_TOKEN: live.token };
  const silent = { container: '', measurement: '', token: '', host: '' };
  const qa = {
    ...env,
    PUBLIC_QA_GTM_ID: 'GTM-QATEST12',
    PUBLIC_QA_GA4_ID: 'G-QATEST1234',
    PUBLIC_QA_POSTHOG_PROJECT_TOKEN: 'phc_preview',
  };
  assert.deepEqual(analyticsSettings(env), silent);
  assert.deepEqual(
    analyticsSettings({
      ...qa,
      PUBLIC_QA_GTM_ID: live.container,
      PUBLIC_QA_POSTHOG_PROJECT_TOKEN: live.token,
    }),
    silent,
  );
  assert.deepEqual(
    analyticsSettings({
      ...qa,
      PUBLIC_QA_GA4_ID: live.measurement,
      PUBLIC_QA_POSTHOG_HOST: 'https://untrusted.test',
    }),
    silent,
  );
  assert.equal(analyticsSettings(qa).container, qa.PUBLIC_QA_GTM_ID);
  assert.equal(analyticsSettings(qa).measurement, qa.PUBLIC_QA_GA4_ID);
  assert.equal(analyticsSettings(qa).token, qa.PUBLIC_QA_POSTHOG_PROJECT_TOKEN);
  assert.equal(isLeadPage('/contact'), true);
  assert.equal(isLeadPage('/blog/'), false);
  for (const route of Object.values(campaigns)) assert.equal(isLeadPage(route.path), true);
});
