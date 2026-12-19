import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contactHandler } from '../../api/forms/contact.mjs';
import { checkDelivery } from '../../scripts/website-delivery.mjs';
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
  const target = config.VERCEL_ENV === 'production' ? 'mybcat.com' : host;
  return (body = kit, headers = {}) =>
    handler(
      {
        method: 'POST',
        headers: {
          host: target,
          origin: 'https://' + target,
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
function fixture(
  t,
  {
    scope = sendScope,
    loseReply,
    loseLink,
    ambiguous = false,
    config = settings,
    email = fields.email,
    beforeLink,
    beforeCreate,
    conflictStatus = 409,
  } = {},
) {
  const rows = {},
    messages = [],
    writes = [],
    logs = [];
  let tokens = 0;
  t.mock.method(globalThis.console, 'info', (line) => logs.push(JSON.parse(line)));
  const objects = ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets'].map((namePlural) => ({
    namePlural,
    workspaceId: config.TWENTY_QA_WORKSPACE_ID ?? config.TWENTY_WORKSPACE_ID,
    ...(namePlural === 'people' && {
      duplicateCriteria: [['emailsPrimaryEmail']],
    }),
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
        assert.equal(
          init.body.get('refresh_token'),
          config.GMAIL_QA_REFRESH_TOKEN ?? config.GMAIL_REFRESH_TOKEN,
        );
        return Response.json({ access_token: 'offline', scope });
      }
      assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
      assert.equal(init.headers.Authorization, 'Bearer offline');
      messages.push(Buffer.from(JSON.parse(init.body).raw, 'base64url').toString());
      if (loseReply) throw Error('lost provider response');
      return Response.json({ id: randomUUID() });
    }
    assert.equal(
      url.origin,
      config.VERCEL_ENV === 'production' ? 'https://crm.mybcat.com' : 'https://crm.example.org',
    );
    assert.equal(
      init.headers.authorization,
      'Bearer ' + (config.TWENTY_QA_REST_KEY ?? config.TWENTY_REST_KEY),
    );
    assert.ok(!decodeURIComponent(url.search).includes(email));
    if (url.pathname === '/rest/metadata/objects') return Response.json({ data: { objects } });
    if (url.pathname === '/rest/people/duplicates') {
      assert.equal(init.method, 'POST');
      assert.equal(JSON.parse(init.body).data[0].emails.primaryEmail, email);
      const matches = rows.people ? [rows.people] : [];
      return Response.json({
        data: [
          {
            personDuplicates: matches,
            totalCount: matches.length,
            pageInfo: { hasNextPage: ambiguous },
          },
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
    if (collection === 'taskTargets' && beforeLink) await beforeLink();
    if (beforeCreate) {
      const failure = await beforeCreate(collection, JSON.parse(init.body), rows);
      if (failure) return new Response(null, { status: failure });
    }
    if (rows[collection]) return Response.json({ errors: [{}] }, { status: conflictStatus });
    rows[collection] = {
      ...JSON.parse(init.body),
      createdAt: new Date(Date.now() - 2000).toISOString(),
    };
    if (collection === 'tasks') rows.tasks.status = 'TODO';
    if (collection === 'taskTargets' && loseLink) throw Error('lost link response');
    return Response.json({
      data: { [operations[collection]]: rows[collection] },
    });
  };
  return {
    submit: submitWith(fetcher, config),
    submitFresh: (body) => submitWith(fetcher, config)(body),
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
test(
  'two workers racing to repair one missing task link can dispatch only once',
  { timeout: 5000 },
  async (t) => {
    // Both retries must see the task before either worker can insert its link.
    const barrier = Promise.withResolvers();
    let attempts = 0;
    const f = fixture(t, {
      async beforeLink() {
        attempts++;
        if (attempts === 1) throw Error('interrupted before linking');
        if (attempts === 3) barrier.resolve();
        await barrier.promise;
      },
    });
    assert.equal((await f.submit()).code, 503);
    assert.equal(f.tokens, 0);
    const results = await Promise.all([f.submitFresh(), f.submitFresh()]);
    const [saved, concurrent] = results;
    assert.equal(saved.code, 200);
    assert.deepEqual(concurrent, saved);
    assert.deepEqual(await f.submitFresh(), saved);
    assert.equal(attempts, 3);
    assert.equal(f.rows.taskTargets.taskId, f.rows.tasks.id);
    assert.equal(f.rows.taskTargets.targetPersonId, f.rows.people.id);
    assert.equal(f.tokens, 1);
    assert.deepEqual(f.logs.map((x) => x.kind).sort(), ['kit', 'sales']);
    assert.equal(f.messages.length, 2);
  },
);

test('simultaneous REST submissions share one receipt and one delivery after a Twenty 400', async (t) => {
  const f = fixture(t, { conflictStatus: 400 });
  const [first, second] = await Promise.all([f.submit(), f.submitFresh()]);
  assert.equal(f.writes.filter((collection) => collection === 'people').length, 2);
  assert.equal(first.code, 200);
  assert.deepEqual(second, first);
  assert.deepEqual(await f.submitFresh(), first);
  assert.equal(f.tokens, 1);
  assert.equal(f.messages.length, 2);
  assert.deepEqual(f.logs.map((x) => x.kind).sort(), ['kit', 'sales']);
});

test('a rejected create needs a matching record and never bypasses identity or link checks', async (t) => {
  for (const [target, status, change] of [
    ['people', 400, () => undefined],
    ['people', 409, (row) => ({ ...row, emails: { primaryEmail: 'other@example.org' } })],
    ['notes', 400, (row) => ({ ...row, id: randomUUID() })],
    ['noteTargets', 409, (row) => ({ ...row, targetPersonId: randomUUID() })],
    ['tasks', 400, (row) => ({ ...row, assigneeId: randomUUID() })],
    ['taskTargets', 400, (row) => ({ ...row, taskId: randomUUID() })],
    ['taskTargets', 403, (row) => row],
    ['taskTargets', 503, (row) => row],
  ]) {
    const f = fixture(t, {
      beforeCreate(collection, record, rows) {
        if (collection !== target) return;
        rows[collection] = change(record);
        return status;
      },
    });
    assert.equal((await f.submit()).code, 503, target);
    assert.equal(f.writes.at(-1), target);
    assert.equal(f.messages.length, 0);
  }
});

test('production configuration splits sales and kit recipients and survives a cold retry offline', async (t) => {
  const config = {
    VERCEL_ENV: 'production',
    CONTACT_SINK: 'twenty',
    CAMPAIGN_SINK: 'twenty',
    CONTACT_ID_SECRET: randomUUID(),
    TWENTY_REST_URL: 'https://crm.mybcat.com/rest',
    TWENTY_WORKSPACE_ID: randomUUID(),
    TWENTY_REST_KEY: randomUUID(),
    TWENTY_FOLLOWUP_ASSIGNEE_ID: randomUUID(),
    MAIL_SINK: 'gmail',
    GMAIL_FROM: 'qa-from@mybcat.com',
    LEAD_SALES_INBOX: 'qa-sales@mybcat.com',
    GMAIL_CLIENT_ID: 'test',
    GMAIL_CLIENT_SECRET: randomUUID(),
    GMAIL_REFRESH_TOKEN: randomUUID(),
  };
  const email = 'visitor@fixture.localhost';
  const input = { ...kit, fields: { ...fields, email } };
  let calls = 0;
  const deny = async () => {
    calls++;
    throw Error('unexpected network call');
  };
  for (const invalid of [
    { VERCEL_ENV: 'production' },
    { ...config, MAIL_SINK: '' },
    { ...config, MAIL_SINK: 'workflow', TWENTY_FOLLOWUP_ASSIGNEE_ID: '' },
    { ...config, GMAIL_REFRESH_TOKEN: '' },
    { ...config, TWENTY_QA_REST_KEY: randomUUID() },
  ])
    assert.equal((await submitWith(deny, invalid)(input)).code, 503);
  assert.equal((await submitWith(deny, config)(kit)).code, 503);
  assert.equal(calls, 0);
  const f = fixture(t, { config, email });
  const saved = await f.submit(input);
  assert.equal(saved.code, 200);
  assert.deepEqual(await f.submitFresh(input), saved);
  assert.deepEqual(f.writes, ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets']);
  assert.equal(f.tokens, 1);
  assert.equal(f.messages.length, 2);
  for (const raw of f.messages) {
    const isKit = raw.includes('IDOC Connections practice kit');
    assert.ok(raw.includes('To: ' + (isKit ? email : config.LEAD_SALES_INBOX) + '\r\n'));
    assert.doesNotMatch(raw, /^(Cc|Bcc|Reply-To):|\[QA\]/im);
    assert.equal((raw.match(/Content-Disposition: attachment;/g) || []).length, isKit ? 2 : 0);
  }
  assert.deepEqual(f.logs.map((x) => x.kind).sort(), ['kit', 'sales']);
});

test('workflow alerts can be matched to the assigned task without sending from the form', async (t) => {
  const f = fixture(t, { config: { ...settings, MAIL_SINK: 'workflow' } });
  const saved = await f.submit();
  assert.equal(saved.code, 200);
  assert.deepEqual(await f.submitFresh(), saved);
  assert.equal(f.rows.tasks.title, 'Website follow-up · idoc-qr · ' + saved.json.receipt.slice(0, 13));
  assert.deepEqual(f.writes, ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets']);
  assert.equal(f.tokens, 0);
  assert.equal(f.messages.length, 0);
});

test('lost link acknowledgement cannot cause a duplicate send', async (t) => {
  const f = fixture(t, { loseLink: true });
  assert.equal((await f.submit()).code, 503);
  assert.equal((await f.submit()).code, 200);
  assert.equal(f.tokens, 0);
  assert.equal(f.writes.length, 5);
  assert.ok(f.rows.tasks.title.includes('idoc-qr'));
  const evidence = { complete: true, qa: true, tasks: [{ title: f.rows.tasks.title, assigned: true }],
    messages: [], events: f.logs };
  assert.deepEqual(checkDelivery(evidence), { ok: false, status: { sales: 'missing', kit: 'missing' } });
});

test('private delivery checks require one verified copy per kind even after a lost provider reply', async t => {
  const f = fixture(t, { loseReply: true });
  const saved = await f.submit();
  const tasks = [{ title: f.rows.tasks.title, assigned: Boolean(f.rows.tasks.assigneeId) }];
  const messages = f.messages.map(raw => ({
    id: randomUUID(), subject: /^Subject: (.+)$/m.exec(raw)[1], verified: true,
  }));
  const alert = messages.find(m => m.subject.includes('Website follow-up'));
  const evidence = { complete: true, qa: true, tasks, messages, events: f.logs };
  const audit = changes => checkDelivery({ ...evidence, ...changes });
  assert.deepEqual(audit({}), { ok: true, status: { sales: 'verified', kit: 'verified' } });
  assert.equal(audit({ messages: [...messages, alert] }).ok, true);
  assert.equal(audit({ messages: [...messages, { ...alert, id: randomUUID() }] }).status.sales, 'duplicate');
  assert.equal(audit({ messages: [alert] }).status.kit, 'unconfirmed');
  assert.equal(audit({ messages: [], events: f.logs.map(e => ({ ...e, status: 'accepted' })) }).ok, false);
  assert.equal(audit({ events: [...f.logs, ...f.logs] }).ok, false);
  assert.equal(audit({ events: [] }).ok, true, 'verified external workflow');
  for (const invalid of [
    { complete: false }, { tasks: [] }, { tasks: [...tasks, ...tasks] }, { qa: false },
    { tasks: [{ ...tasks[0], assigned: false }] }, { messages: [{ ...alert, verified: false }] },
    { messages: [{ ...alert, subject: alert.subject.replace(saved.json.receipt.slice(0, 13), 'other') }] },
    { events: [{ ...f.logs[0], ref: 'other' }] }, { messages: messages.map(m => ({ ...m, id: 'same' })) },
  ]) assert.throws(() => audit(invalid), /mismatched/);
  assert.doesNotMatch(JSON.stringify(audit({})), /@|inquiry_mail|follow-up|[a-f\d]{8}-/);
  assert.equal(f.tokens, 1);
  assert.equal(f.messages.length, 2);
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
  const live = analyticsSettings({
    VERCEL_ENV: 'production',
    PUBLIC_POSTHOG_PROJECT_TOKEN: 'phc_live',
  });
  const env = {
    VERCEL_ENV: 'preview',
    PUBLIC_POSTHOG_PROJECT_TOKEN: live.token,
  };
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

const analysis = {
  campaign: 'optometry-analysis', requestKey: randomUUID(),
  fields: { practice: 'Example Practice', website: 'https://example.org/', email: 'synthetic-abcdef12-optometry-analysis-390@example.org' },
};
const onboard = {
  campaign: 'practice-growth-onboard', requestKey: randomUUID(),
  fields: { practice: 'Example Practice', website: 'https://example.org/', email: 'synthetic-abcdef12-practice-growth-onboard-390@example.org',
    firstname: 'Fixture', lastname: 'Synthetic', package: 'Convert', number_of_locations: '2', city_state: 'Example, NY' },
};

for (const body of [analysis, onboard]) {
  test(body.campaign + ' saves a linked inquiry, keeps the reference and sends only one alert on a lost reply', async t => {
    const f = fixture(t, { email: body.fields.email, loseReply: true });
    const first = await f.submit(body);
    assert.equal(first.code, 200);
    assert.equal(first.json.requestKey, body.requestKey);
    assert.equal(first.json.status, 'saved');
    assert.ok(first.json.receipt);
    assert.deepEqual(await f.submitFresh(body), first);
    assert.deepEqual(f.writes, ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets']);
    assert.equal(f.rows.people.emails.primaryEmail, body.fields.email);
    if (body === analysis) assert.equal(f.rows.people.name, undefined);
    assert.equal(f.rows.taskTargets.targetPersonId, f.rows.people.id);
    assert.equal(f.rows.noteTargets.targetPersonId, f.rows.people.id);
    const content = f.rows.notes.bodyV2.blocknote;
    for (const [key, value] of Object.entries(body.fields)) assert.ok(content.includes(key + ' — ' + value), key);
    assert.equal(f.messages.length, 1);
    assert.deepEqual(f.logs, [{ event: 'inquiry_mail', ref: first.json.receipt.slice(0, 13), kind: 'sales', status: 'verify' }]);
    assert.ok(isLeadPage(body.campaign === 'optometry-analysis' ? '/optometry-analysis' : '/practice-growth/onboard/'));
  });
}

test('practice-only analysis assigns one task, without a fabricated person, calendar ticket or second notification', async t => {
  const f = fixture(t);
  const request = { ...analysis, fields: { ...analysis.fields, email: '' } };
  const saved = await f.submit(request);
  assert.equal(saved.code, 200);
  assert.equal(saved.json.status, 'saved');
  assert.equal(saved.json.ticket, undefined);
  assert.deepEqual(await f.submitFresh(request), saved);
  assert.deepEqual(f.writes, ['tasks']);
  assert.equal(f.rows.tasks.assigneeId, settings.TWENTY_FOLLOWUP_ASSIGNEE_ID);
  assert.ok(f.rows.tasks.title.endsWith(saved.json.receipt.slice(0, 13)));
  assert.match(f.rows.tasks.bodyV2.blocknote, /practice — Example Practice/);
  assert.doesNotMatch(f.rows.tasks.bodyV2.blocknote, /firstname — /);
  assert.equal(f.messages.length, 1);
  assert.ok(!f.messages[0].includes('Example Practice'));
});

test('growth routes reject invalid or non-fixture previews before any external call', async () => {
  let calls = 0;
  const stub = async () => { calls++; throw Error('unexpected'); };
  for (const [body, field, value] of [
    [analysis, 'website', 'not-a-url'], [analysis, 'website', 'https://example.org/other'],
    [analysis, 'practice', 'Some Practice'], [analysis, 'utm_content', 'custom'],
    [onboard, 'package', 'Other'], [onboard, 'email', ''], [onboard, 'number_of_locations', '01'],
    [onboard, 'city_state', ''], [onboard, 'message', 'free-form notes'], [onboard, 'email', 'synthetic@example.test'],
  ]) {
    const reply = await submitWith(stub)({ ...body, fields: { ...body.fields, [field]: value } });
    assert.equal(reply.code, 400, field);
  }
  for (const body of [analysis, onboard]) {
    const off = await submitWith(stub, { ...settings, CAMPAIGN_SINK: '' })(body);
    assert.equal(off.code, 503);
    assert.equal(off.json.reason, 'preview_offline');
    const bridge = await submitWith(stub, { ...settings, CAMPAIGN_SINK: 'bridge', CAMPAIGN_BRIDGE_URL: 'https://example.org/', CAMPAIGN_BRIDGE_TOKEN: 'test' })(body);
    assert.equal(bridge.code, 503);
  }
  assert.equal(calls, 0);
});
