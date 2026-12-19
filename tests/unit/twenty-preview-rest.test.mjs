import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { contactHandler } from '../../api/forms/contact.mjs';
import { twentyTransport } from '../../src/utils/contact-intake.mjs';
import { qaBranch, withPreviewOrigin } from '../../src/utils/preview-origin.mjs';
import { isolatedRestRoles, restReader, twentyReader } from '../twenty-mcp.mjs';
import { openTwenty, runTwenty } from '../../scripts/twenty-crm.mjs';

const host = 'mybcat-123456789-mybcat.vercel.app';
const origin = 'https://' + host;
const base = 'https://crm.example.org/rest';
const project = 'prj_Example';
const sha = 'a'.repeat(40);
const workspace = randomUUID();
const email = 'synthetic-01234567-contact-390@example.org';
const body = {
  requestKey: randomUUID(),
  fields: { firstname: 'Fixture', email },
  source: { first_touch: { channel: 'email', landing_path: '/contact/', date: '2026-12-14' } },
};
const settings = {
  VERCEL_ENV: 'preview',
  VERCEL_URL: host,
  VERCEL_PROJECT_ID: project,
  VERCEL_GIT_COMMIT_SHA: sha,
  CONTACT_TEST_REVISION: project + ':' + sha,
  CONTACT_SINK: 'twenty',
  CONTACT_ID_SECRET: randomUUID(),
  TWENTY_QA_REST_URL: base,
  TWENTY_QA_REST_KEY: randomUUID(),
  TWENTY_QA_WORKSPACE_ID: workspace,
  TWENTY_FOLLOWUP_ASSIGNEE_ID: randomUUID(),
};
const objects = ['people', 'notes', 'noteTargets', 'tasks', 'taskTargets', 'opportunities'].map(
  (namePlural) => ({ namePlural, workspaceId: workspace, isActive: true }),
);
const list = (collection, rows) => ({
  data: { [collection]: rows },
  totalCount: rows.length,
  pageInfo: { hasNextPage: false },
});

function submit(fetcher, overrides = {}, address = email) {
  return contactHandler({ ...settings, ...overrides }, fetcher)(
    {
      method: 'POST',
      headers: { host, origin, 'content-type': 'application/json' },
      body: { ...body, fields: { ...body.fields, email: address } },
    },
    {
      setHeader() {},
      status(code) {
        return { json: (json) => ({ code, json }) };
      },
    },
  );
}
const unconfirmed = { code: 503, json: { status: 'unconfirmed' } };
const projectId = 'prj_R0iHVn4L3vU6hjlJE7Uvg3Inqkcs';
const pr = {
  VERCEL_PROJECT_ID: projectId,
  VERCEL_GIT_COMMIT_REF: qaBranch,
  CONTACT_TEST_REVISION: projectId + ':' + sha,
};

test('a disconnected preview validates a reserved sample without issuing a receipt or contacting anyone', async () => {
  let calls = 0;
  const deny = () => { calls++; throw Error('no destination'); };
  const offline = { ...pr, CONTACT_SINK: '' };
  assert.deepEqual(await submit(deny, offline), {
    code: 503, json: { status: 'unconfirmed', reason: 'preview_offline' },
  });
  assert.equal((await submit(deny, offline, 'other@example.org')).code, 400);
  assert.equal((await submit(deny, { ...offline, CONTACT_TEST_REVISION: '' })).code, 403);
  assert.deepEqual(await submit(deny, { ...offline, VERCEL_GIT_COMMIT_REF: 'another' }), unconfirmed);
  assert.equal(calls, 0);
});

test('only a short-lived grant for this PR, host and test workspace can use a temporary writer', async () => {
  const url = 'https://one-disposable-test-route.trycloudflare.com/rest';
  function grant(expiry) {
    const secret = randomBytes(32).toString('hex');
    const pin = createHash('sha256').update([url, workspace, expiry, secret].join('|')).digest('hex');
    return ['pr182', expiry, pin, secret].join('.');
  }
  const args = {
    ...settings, ...pr, CONTACT_TEST_ORIGIN: origin, MAIL_SINK: 'workflow',
    TWENTY_QA_REST_URL: url, TWENTY_QA_REST_KEY: grant(Date.now() + 60000),
  };
  let calls = 0;
  const reject = async () => { calls++; throw Error('Unexpected fetch'); };
  for (const change of [
    { VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'main' },
    { CONTACT_TEST_REVISION: 'stale' }, { CONTACT_TEST_ORIGIN: 'https://other.example.org' },
    { TWENTY_QA_REST_KEY: randomUUID() }, { TWENTY_QA_REST_KEY: grant(Date.now() - 1) },
    { TWENTY_QA_REST_KEY: grant(Date.now() + 4 * 3600000) }, { TWENTY_QA_WORKSPACE_ID: randomUUID() },
    { TWENTY_QA_REST_URL: url.replace('one-', 'two-') }, { TWENTY_QA_REST_URL: base },
    { TWENTY_QA_REST_URL: 'https://crm.mybcat.com/rest' }, { MAIL_SINK: 'gmail' },
    { TWENTY_FOLLOWUP_ASSIGNEE_ID: undefined },
  ]) {
    assert.throws(() => twentyTransport({ ...args, ...change }, null, reject), /configuration/);
  }
  const store = twentyTransport(args, null, reject);
  await assert.rejects(store.people('other@example.org'), /identity/);
  assert.equal((await submit(reject, args)).code, 400, 'Only the sample identity may be forwarded');
  assert.equal(calls, 0);
  await assert.rejects(store.people(email), /Unexpected fetch/);
  assert.equal(calls, 1);
});

test('the preview origin is pinned to a trusted project, revision and deployment host', () => {
  assert.equal(withPreviewOrigin(settings).CONTACT_TEST_ORIGIN, origin);
  for (const change of [
    { VERCEL_ENV: 'production' },
    { VERCEL_ENV: undefined },
    { CONTACT_TEST_REVISION: '' },
    { VERCEL_PROJECT_ID: 'prj_other' },
    { VERCEL_GIT_COMMIT_SHA: 'b'.repeat(40) },
    { VERCEL_GIT_COMMIT_SHA: 'aaa', CONTACT_TEST_REVISION: project + ':aaa' },
    { VERCEL_URL: host + '.example.org' },
    { VERCEL_URL: 'other-123456789-mybcat.vercel.app' },
    { VERCEL_URL: host + '/extra' },
    { VERCEL_URL: undefined },
  ])
    assert.equal(withPreviewOrigin({ ...settings, ...change }).CONTACT_TEST_ORIGIN, undefined);
  const explicit = 'https://preview.example.org';
  assert.equal(
    withPreviewOrigin({ ...settings, CONTACT_TEST_ORIGIN: explicit }).CONTACT_TEST_ORIGIN,
    explicit,
  );
});

test('REST accepts only explicit preview settings and reserved identities before any request', async () => {
  let requests = 0;
  const deny = () => {
    requests++;
    throw Error('unexpected request');
  };
  for (const change of [
    { VERCEL_ENV: 'production' },
    { VERCEL_ENV: 'development' },
    { VERCEL_ENV: undefined },
    { TWENTY_QA_REST_KEY: '' },
    { TWENTY_QA_WORKSPACE_ID: '' },
    { TWENTY_QA_WORKSPACE_ID: 'unknown' },
    { CONTACT_ID_SECRET: 'short' },
    { TWENTY_API_KEY: randomUUID() },
    { TWENTY_GRAPHQL_URL: 'https://crm.example.org/graphql' },
    ...[
      '',
      'http://crm.example.org/rest',
      'https://crm.mybcat.com/rest',
      'https://CRM.mybcat.com/rest',
      'https://crm.mybcat.com:443/rest',
      'https://crm.example.org/graphql',
      'https://user@crm.example.org/rest',
      base + '?x=1',
      base + '#fragment',
      'https://crm.example.org/../rest',
    ].map((TWENTY_QA_REST_URL) => ({ TWENTY_QA_REST_URL })),
  ])
    assert.deepEqual(await submit(deny, { CONTACT_TEST_ORIGIN: origin, ...change }), unconfirmed);
  for (const address of [
    'other@example.org',
    email.replace('390', '391'),
    email.replace('contact', 'a"b'),
    email.replace('example.org', 'sub.example.org'),
  ])
    assert.deepEqual(await submit(deny, {}, address), unconfirmed);
  await assert.rejects(twentyTransport(settings, null, deny).createPerson({}), /workspace/);
  assert.equal(requests, 0);
});

test('metadata must belong to one pinned workspace and include all enabled objects', async () => {
  for (const data of [
    [],
    objects.slice(0, 4),
    objects.map((o) => ({ ...o, workspaceId: randomUUID() })),
    objects.map((o, i) => (i ? o : { ...o, workspaceId: randomUUID() })),
    objects.map((o, i) => (i ? o : { ...o, isActive: false })),
  ]) {
    const calls = [];
    const response = await submit(async (url, init) => {
      calls.push([init.method, url.href]);
      return Response.json({ data });
    });
    assert.deepEqual(response, unconfirmed);
    assert.deepEqual(calls, [['GET', base + '/metadata/objects?limit=200']]);
  }
});

test('an incomplete, duplicate or mismatched person lookup cannot create anything', async () => {
  const person = { id: randomUUID(), emails: { primaryEmail: email } };
  const empty = list('people', []);
  for (const result of [
    { ...empty, totalCount: 1 },
    { ...empty, pageInfo: { hasNextPage: true } },
    { ...empty, pageInfo: undefined },
    { ...empty, errors: [{}] },
    list('people', [null]),
    list('people', [person, person]),
    list('people', [{ ...person, emails: { primaryEmail: 'other@example.org' } }]),
  ]) {
    const calls = [];
    assert.deepEqual(
      await submit(async (url, init) => {
        calls.push([init.method, url.pathname, url.searchParams.get('filter')]);
        return Response.json(calls.length === 1 ? { data: objects } : result);
      }),
      unconfirmed,
    );
    assert.deepEqual(calls, [
      ['GET', '/rest/metadata/objects', null],
      ['GET', '/rest/people', 'emails.primaryEmail[eq]:"' + email + '"'],
    ]);
  }
});

test('REST retries repair a lost task link and never repeat a completed write', async () => {
  const operations = {
    people: 'createPerson',
    notes: 'createNote',
    noteTargets: 'createNoteTarget',
    tasks: 'createTask',
    taskTargets: 'createTaskTarget',
  };
  const saved = {};
  const writes = [];
  let disconnect = true;
  const fetcher = async (url, init) => {
    assert.equal(url.origin, new URL(base).origin);
    assert.equal(init.headers.authorization, 'Bearer ' + settings.TWENTY_QA_REST_KEY);
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal);
    if (url.pathname === '/rest/metadata/objects') return Response.json({ data: { objects } });
    const collection = url.pathname.split('/').pop();
    assert.ok(Object.hasOwn(operations, collection));
    const current = saved[collection];
    if (init.method === 'GET') {
      assert.equal(url.searchParams.get('depth'), '0');
      assert.equal(url.searchParams.get('limit'), '2');
      const filter = url.searchParams.get('filter');
      if (collection === 'people') assert.equal(filter, 'emails.primaryEmail[eq]:"' + email + '"');
      else if (current) assert.equal(filter, 'id[eq]:"' + current.id + '"');
      return Response.json(list(collection, current ? [current] : []));
    }
    assert.equal(init.method, 'POST');
    if (collection === 'taskTargets' && disconnect) {
      disconnect = false;
      throw Error('interrupted link');
    }
    writes.push(collection);
    const record = JSON.parse(init.body);
    saved[collection] = record;
    return Response.json({ data: { [operations[collection]]: record } });
  };
  assert.deepEqual(await submit(fetcher), unconfirmed);
  assert.deepEqual(writes, ['people', 'notes', 'noteTargets', 'tasks']);
  const retry = await submit(fetcher);
  assert.equal(retry.code, 200);
  assert.equal(retry.json.requestKey, body.requestKey);
  assert.equal(retry.json.status, 'saved');
  assert.ok(retry.json.receipt && !JSON.stringify(retry).includes(email));
  assert.equal(saved.noteTargets.noteId, saved.notes.id);
  assert.equal(saved.noteTargets.targetPersonId, saved.people.id);
  assert.equal(saved.taskTargets.targetPersonId, saved.people.id);
  assert.equal(saved.taskTargets.taskId, saved.tasks.id);
  assert.equal(saved.tasks.assigneeId, settings.TWENTY_FOLLOWUP_ASSIGNEE_ID);
  assert.deepEqual(await submit(fetcher), retry);
  saved.taskTargets.targetPersonId = randomUUID();
  assert.deepEqual(await submit(fetcher), unconfirmed);
  assert.deepEqual(writes, Object.keys(operations));
});

// Use generated fixtures only. No unit test can fall through to a real CRM fetch.
function readerFixture(t) {
  const env = {
    TWENTY_QA_LOOPBACK_READER: '0',
    TWENTY_QA_PREVIEW_ORIGIN: origin,
    LOCAL_TWENTY_QA_TOKEN: randomUUID(),
    LOCAL_TWENTY_QA_REST_KEY: randomUUID(),
    LOCAL_TWENTY_QA_REST_BEARER: randomUUID(),
    TWENTY_API_KEY: randomUUID(),
    TWENTY_QA_REST_BEARER: randomUUID(),
    TWENTY_REST_PROBE_BEARER: randomUUID(),
    TWENTY_QA_REST_KEY: randomUUID(),
    TWENTY_REST_KEY: randomUUID(),
    TWENTY_WORKSPACE_ID: randomUUID(),
    TWENTY_QA_REST_URL: 'https://qa.mybcat.com/rest',
    TWENTY_QA_WORKSPACE_ID: workspace,
  };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
    process.env[key] = value;
  }
  const calls = [];
  const fixture = { calls, env, people: list('people', []) };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    const collection = url.pathname.split('/').pop();
    if (collection === 'objects') return Response.json({ data: objects });
    return Response.json(fixture[collection] ?? list(collection, []));
  });
  return fixture;
}

test('a workflow consumer needs a verified task, the exact receipt reference and zero deals', async (t) => {
  const fixture = readerFixture(t);
  const { read } = await restReader('connected');
  const person = randomUUID(), note = randomUUID(), task = randomUUID(), receipt = randomUUID();
  const assigneeId = randomUUID();
  fixture.people = list('people', [{ id: person, emails: { primaryEmail: email } }]);
  fixture.noteTargets = list('noteTargets', [{ id: randomUUID(), noteId: note, targetPersonId: person }]);
  fixture.taskTargets = list('taskTargets', [{ id: randomUUID(), taskId: task, targetPersonId: person }]);
  fixture.notes = list('notes', [{ id: note, title: 'Website inquiry · General inquiry',
    bodyV2: { markdown: email + ' "channel":"email"' } }]);
  const taskTitle = 'Website follow-up · General inquiry · ' + receipt.slice(0, 13);
  fixture.tasks = list('tasks', [{ id: task, assigneeId, status: 'TODO', title: taskTitle }]);
  const seen = [];
  const consume = (entry) => seen.push(entry);
  await assert.rejects(read(email, 'contact', randomUUID(), consume), /receipt/);
  fixture.tasks.data.tasks[0].title = taskTitle.replace('General inquiry', 'idoc-qr');
  await assert.rejects(read(email, 'contact', receipt, consume), /receipt/);
  fixture.tasks.data.tasks[0].title = taskTitle;
  fixture.opportunities = list('opportunities', [{ id: randomUUID() }]);
  await assert.rejects(read(email, 'contact', receipt, consume), /opportunity/);
  assert.equal(seen.length, 0);
  fixture.opportunities = list('opportunities', []);
  assert.deepEqual(await read(email, 'contact', receipt, consume), [person, note, task]);
  assert.deepEqual(seen, [{ campaign: 'contact', email, receipt, assigneeId, taskTitle }]);
});

test('a directly connected disposable reader is opt-in, loopback only and still pins the workspace', async (t) => {
  const { calls } = readerFixture(t);
  process.env.TWENTY_QA_REST_URL = 'http://127.0.0.1:4328/rest';
  await assert.rejects(restReader('connected'), /company QA REST URL/);
  process.env.TWENTY_QA_LOOPBACK_READER = '1';
  process.env.TWENTY_QA_PREVIEW_ORIGIN = 'https://mybcat.com';
  await assert.rejects(restReader('connected'), /company QA REST URL/);
  process.env.TWENTY_QA_PREVIEW_ORIGIN = origin;
  process.env.TWENTY_QA_REST_URL = 'http://127.0.0.1:4329/rest';
  await assert.rejects(restReader('connected'), /company QA REST URL/);
  assert.equal(calls.length, 0);
  process.env.TWENTY_QA_REST_URL = 'http://127.0.0.1:4328/rest';
  process.env.TWENTY_QA_WORKSPACE_ID = randomUUID();
  await assert.rejects(restReader('connected'), /workspace mismatch/);
  process.env.TWENTY_QA_WORKSPACE_ID = workspace;
  const { read } = await restReader('connected');
  assert.equal(await read(email, 'contact'), null);
  assert.ok(calls.every(({ url, init }) => url.origin === 'http://127.0.0.1:4328' && init.method === 'GET'));
});

test('isolated REST verifies distinct grants before any request and uses the reader only on loopback', async (t) => {
  const { calls, env } = readerFixture(t);
  const member = env.LOCAL_TWENTY_QA_TOKEN;
  const writer = env.LOCAL_TWENTY_QA_REST_KEY;
  const reader = env.LOCAL_TWENTY_QA_REST_BEARER;
  assert.deepEqual(isolatedRestRoles(), { reader, writer });
  for (const [name, values] of [
    ['LOCAL_TWENTY_QA_REST_KEY', [undefined, '', reader, member, env.TWENTY_REST_KEY]],
    ['LOCAL_TWENTY_QA_REST_BEARER', [undefined, ' ', writer, member, env.TWENTY_QA_REST_BEARER]],
    ['LOCAL_TWENTY_QA_TOKEN', [undefined, reader, writer, env.TWENTY_REST_PROBE_BEARER]],
  ]) {
    for (const value of values) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
      await assert.rejects(restReader('isolated'), /separate local REST/);
    }
    process.env[name] = env[name];
  }
  assert.equal(calls.length, 0);
  const { read } = await restReader('isolated');
  assert.equal(await read(email, 'contact'), null);
  assert.equal(calls.length, 2);
  for (const { url, init } of calls) {
    assert.equal(url.origin, 'http://127.0.0.1:4328');
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.authorization, 'Bearer ' + reader);
  }
  delete process.env.LOCAL_TWENTY_QA_REST_BEARER;
  delete process.env.LOCAL_TWENTY_QA_REST_KEY;
  assert.equal(isolatedRestRoles(), null);
  await restReader('isolated');
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer ' + member);
});

test('the operational probe only makes fixed-host GETs for metadata and reserved lookups', async (t) => {
  const { calls, env } = readerFixture(t);
  process.env.TWENTY_REST_PROBE_BEARER = env.LOCAL_TWENTY_QA_REST_KEY;
  await assert.rejects(restReader('probe'), /Separate QA reader/);
  assert.equal(calls.length, 0);
  process.env.TWENTY_REST_PROBE_BEARER = env.TWENTY_REST_PROBE_BEARER;
  const { read } = await restReader('probe');
  assert.equal(await read(email, 'contact'), null);
  assert.deepEqual(
    calls.map(({ url }) => url.pathname),
    [
      '/rest/metadata/objects',
      '/rest/noteTargets',
      '/rest/taskTargets',
      '/rest/notes',
      '/rest/tasks',
      '/rest/opportunities',
      '/rest/people',
    ],
  );
  for (const { url, init } of calls) {
    assert.equal(url.origin, 'https://crm.mybcat.com');
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.authorization, 'Bearer ' + env.TWENTY_REST_PROBE_BEARER);
  }
  await assert.rejects(twentyReader('internal'), /loopback/);
});

test('the AWS connector reloads the current key without trusting ambient overrides or a changed workspace', async (t) => {
  const { calls } = readerFixture(t);
  const keys = [randomUUID(), randomUUID()];
  let gets = 0;
  const run = async (program, args, options) => {
    assert.match(program, /\/\.local\/bin\/secret-get$/);
    assert.deepEqual(args, ['mybcat/integrations/api-keys/twenty']);
    assert.equal(options.env.AWS_PROFILE, 'mybcat-service-secrets');
    assert.equal(options.env.AWS_REGION, 'us-east-1');
    assert.equal(options.env.AWS_ENDPOINT_URL, undefined);
    assert.equal(options.env.TWENTY_API_KEY, undefined);
    assert.equal(options.env.AWS_IGNORE_CONFIGURED_ENDPOINT_URLS, 'true');
    assert.ok(options.timeout > 0);
    return { stdout: gets++ === 0 ? keys[0] + '\n' : JSON.stringify({ api_key: keys[1] }) };
  };
  for (const key of keys) {
    await assert.rejects(openTwenty({ run }), /^Error: Unexpected sales workspace$/);
    const { url, init } = calls.at(-1);
    assert.equal(url.href, 'https://crm.mybcat.com/rest/metadata/objects?limit=200');
    assert.equal(init.headers.authorization, 'Bearer ' + key);
    assert.equal(init.redirect, 'error');
  }
  assert.equal(gets, 2);
  assert.equal(calls.length, 2);
});

test('invalid credentials, provider replies and untrusted inputs stay out of diagnostics', async (t) => {
  const { env, calls } = readerFixture(t);
  const marker = randomUUID();
  for (const stdout of ['', '{}', '{' + marker, JSON.stringify({ token: {} }), marker + '\nother']) {
    await assert.rejects(openTwenty({ run: async () => ({ stdout }) }), {
      message: 'AWS credential unavailable or invalid',
    });
  }
  await assert.rejects(openTwenty({ run: async () => { throw Error(marker); } }),
    { message: 'AWS credential unavailable or invalid' });
  for (const args of [['get', '/people'], ['status', marker], ['check-run', '1234567?'], ['check-run', marker]]) {
    await assert.rejects(runTwenty(args, () => assert.fail('connected for invalid input')), /twenty-crm status/);
  }
  assert.equal(calls.length, 0);
  const bearer = env.TWENTY_REST_PROBE_BEARER;
  globalThis.fetch.mock.mockImplementation(async () => new Response(marker, { status: 403 }));
  await assert.rejects(openTwenty({ bearer }), { message: 'Twenty HTTP 403' });
  globalThis.fetch.mock.mockImplementation(async () => { throw Error(marker); });
  await assert.rejects(openTwenty({ bearer }), { message: 'Twenty unavailable or invalid reply' });
});

test('one transient read can recover, while schema drift keeps status from reporting success', async (t) => {
  const { env } = readerFixture(t);
  const bearer = env.TWENTY_REST_PROBE_BEARER;
  const marker = randomUUID();
  const liveShape = objects.map(object => ({ ...object, fields: [{ name: marker, type: 'TEXT' }] }));
  liveShape[0].duplicateCriteria = [['emailsPrimaryEmail']];
  let attempts = 0;
  globalThis.fetch.mock.mockImplementation(async () => {
    if (++attempts === 1) return new Response(marker, { status: 503 });
    return Response.json({ data: { objects: liveShape } });
  });
  const crm = await openTwenty({ bearer });
  assert.equal(attempts, 2);
  const report = await runTwenty(['schema'], () => crm);
  assert.equal(report.compatible, false);
  assert.equal(report.primaryEmailMatching, true);
  assert.deepEqual(report.fields.people.missing, ['id', 'name', 'emails']);
  assert.ok(!JSON.stringify(report).includes(marker));
  await assert.rejects(runTwenty(['status'], () => crm), /Unexpected website fields/);
  assert.equal(attempts, 2);
  globalThis.fetch.mock.mockImplementation(async () => {
    attempts++;
    return new Response(marker, { status: 503, headers: { 'Retry-After': '60' } });
  });
  await assert.rejects(openTwenty({ bearer }), { message: 'Twenty HTTP 503' });
  assert.equal(attempts, 3);
});

test('a batch audit checks all eighteen reserved identities, counts duplicates and returns no records', async (t) => {
  const fixture = readerFixture(t);
  const { calls, env } = fixture;
  const crm = await openTwenty({ bearer: env.TWENTY_REST_PROBE_BEARER });
  for (const input of ['abcdefg1', 'abcdef01"not-a-filter', '', undefined])
    await assert.rejects(crm.checkRun(input), /reserved/);
  await assert.rejects(crm.read('other@example.org', 'contact'), /reserved/);
  await assert.rejects(crm.read(email, 'idoc'), /reserved/);
  assert.equal(calls.length, 1);
  const seen = new Set();
  const marker = randomUUID();
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    assert.equal(url.origin, 'https://crm.mybcat.com');
    assert.equal(url.pathname, '/rest/people');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(url.searchParams.get('fields'), 'id');
    assert.equal(url.searchParams.get('depth'), '0');
    assert.equal(url.searchParams.get('limit'), '2');
    const filter = url.searchParams.get('filter');
    assert.match(filter, /^emails\.primaryEmail\[eq\]:"synthetic-01234567-[a-z-]+-(390|1366)@example\.org"$/);
    seen.add(filter);
    const rows = filter.includes(email) ? [{ id: randomUUID(), marker }, { id: randomUUID() }] : [];
    return Response.json(list('people', rows));
  });
  const summary = await runTwenty(['check-run', '01234567'], () => crm);
  assert.equal(seen.size, 18);
  assert.deepEqual(summary, { checked: 18, matches: 2 });
  await assert.rejects(crm.read(email, 'contact'), /Unexpected sales match/);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ ...list('people', []), totalCount: 1 }));
  await assert.rejects(crm.checkRun('01234567'), /Incomplete Twenty result/);
});

test('AWS opt-in cannot be combined with explicit probe, disposable, or connected credentials', async (t) => {
  const { calls } = readerFixture(t);
  const old = process.env.TWENTY_REST_PROBE_AWS;
  t.after(() => {
    if (old === undefined) delete process.env.TWENTY_REST_PROBE_AWS;
    else process.env.TWENTY_REST_PROBE_AWS = old;
  });
  process.env.TWENTY_REST_PROBE_AWS = '1';
  for (const mode of ['connected', 'isolated', 'probe'])
    await assert.rejects(restReader(mode), /standalone sales probe/);
  delete process.env.TWENTY_REST_PROBE_BEARER;
  process.env.TWENTY_REST_PROBE_AWS = 'true';
  await assert.rejects(restReader('probe'), /standalone sales probe/);
  assert.equal(calls.length, 0);
});

test('connected readback enforces credential separation, pinned workspace and reserved filters', async (t) => {
  const fixture = readerFixture(t);
  const { calls, env } = fixture;
  for (const bad of [
    'https://crm.mybcat.com/rest',
    'https://CRM.mybcat.com/rest',
    'https://crm.mybcat.com:443/rest',
    'http://qa.mybcat.com/rest',
    'https://qa.mybcat.com.evil.example/rest',
    'https://user@qa.mybcat.com/rest',
    env.TWENTY_QA_REST_URL + '?x',
    'https://qa.mybcat.com/graphql',
  ]) {
    process.env.TWENTY_QA_REST_URL = bad;
    await assert.rejects(restReader('connected'), /company QA REST URL/);
  }
  process.env.TWENTY_QA_REST_URL = env.TWENTY_QA_REST_URL;
  delete process.env.TWENTY_QA_REST_BEARER;
  await assert.rejects(restReader('connected'), /Dedicated REST reader/);
  process.env.TWENTY_QA_REST_BEARER = env.TWENTY_REST_PROBE_BEARER;
  await assert.rejects(restReader('connected'), /Separate QA reader/);
  for (const key of [
    env.TWENTY_REST_KEY,
    env.TWENTY_API_KEY,
    env.TWENTY_QA_REST_KEY,
    env.LOCAL_TWENTY_QA_TOKEN,
    env.LOCAL_TWENTY_QA_REST_KEY,
    env.LOCAL_TWENTY_QA_REST_BEARER,
  ]) {
    process.env.TWENTY_QA_REST_BEARER = key;
    await assert.rejects(restReader('connected'), /Separate QA reader/);
  }
  process.env.TWENTY_QA_REST_BEARER = env.TWENTY_QA_REST_BEARER;
  process.env.TWENTY_QA_WORKSPACE_ID = env.TWENTY_WORKSPACE_ID;
  await assert.rejects(restReader('connected'), /Separate QA workspace/);
  assert.equal(calls.length, 0);
  process.env.TWENTY_QA_REST_BEARER = env.TWENTY_QA_REST_BEARER;
  process.env.TWENTY_QA_WORKSPACE_ID = randomUUID();
  await assert.rejects(restReader('connected'), /workspace mismatch/);
  process.env.TWENTY_QA_WORKSPACE_ID = workspace;
  const { read } = await restReader('connected');
  for (const [address, campaign] of [
    [email, 'idoc'],
    ['other@example.org', 'contact'],
    [email.replace('contact', 'idoc-qr'), 'idoc'],
    [email, 'constructor'],
  ])
    await assert.rejects(read(address, campaign), /reserved/);
  assert.equal(calls.length, 2);
  assert.equal(await read(email, 'contact'), null);
  const person = { id: randomUUID(), emails: { primaryEmail: email } };
  for (const response of [
    list('people', [person, person]),
    { ...list('people', []), totalCount: 1 },
    { ...list('people', []), pageInfo: { hasNextPage: true } },
  ]) {
    fixture.people = response;
    await assert.rejects(read(email, 'contact'), /duplicate or incomplete/);
  }
  for (const { url, init } of calls) {
    assert.equal(url.origin, 'https://qa.mybcat.com');
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.authorization, 'Bearer ' + env.TWENTY_QA_REST_BEARER);
  }
});
