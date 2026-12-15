import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { contactHandler } from '../../api/forms/contact.mjs';
import { twentyTransport } from '../../src/utils/contact-intake.mjs';
import { withPreviewOrigin } from '../../src/utils/preview-origin.mjs';
import { isolatedRestRoles, restReader, twentyReader } from '../twenty-mcp.mjs';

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
    return Response.json(collection === 'people' ? fixture.people : list(collection, []));
  });
  return fixture;
}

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

test('connected readback enforces credential separation, pinned workspace and reserved filters', async (t) => {
  const fixture = readerFixture(t);
  const { calls, env } = fixture;
  for (const bad of [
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
