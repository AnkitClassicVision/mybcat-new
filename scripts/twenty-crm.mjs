#!/usr/bin/env node
// Operator tool. Keep the AWS client and its credential out of the website.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { inquiryPages } from '../src/utils/campaigns.mjs';
import { isSalesWorkspace, salesRestUrl } from '../src/utils/contact-intake.mjs';

const required = {
  people: { name: 'FULL_NAME', emails: 'EMAILS' },
  notes: { title: 'TEXT', bodyV2: 'RICH_TEXT' },
  noteTargets: { note: 'RELATION', targetPerson: 'MORPH_RELATION' },
  tasks: { title: 'TEXT', status: 'SELECT', assignee: 'RELATION' },
  taskTargets: { task: 'RELATION', targetPerson: 'MORPH_RELATION' },
  opportunities: { pointOfContact: 'RELATION' },
};
const objects = Object.keys(required);
const forms = [...Object.keys(inquiryPages), 'contact'];
const absentFields = {
  noteTargets: 'targetPersonId',
  taskTargets: 'targetPersonId',
  notes: 'id',
  tasks: 'id',
  opportunities: 'pointOfContactId',
};
const secret = 'mybcat/integrations/api-keys/twenty';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export class TwentyError extends Error {}

function check(value, reason) {
  if (!value) throw new TwentyError(reason);
}

// Fetch the current key on every connection. No shell, shared cache, inherited
// AWS endpoint overrides, environment export, or error containing provider text.
async function readCredential(run = promisify(execFile)) {
  try {
    const home = homedir();
    const { stdout } = await run(join(home, '.local/bin/secret-get'), [secret], {
      timeout: 30000,
      maxBuffer: 65536,
      env: {
        HOME: home,
        PATH: '/usr/local/bin:/usr/bin:/bin',
        SECRET_CALLER: 'mybcat-website-twenty',
        AWS_REGION: 'us-east-1',
        AWS_PROFILE: 'mybcat-service-secrets',
        AWS_EC2_METADATA_DISABLED: 'true',
        AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
        AWS_MAX_ATTEMPTS: '2',
        AWS_PAGER: '',
      },
    });
    const raw = stdout.trim();
    const data = raw.startsWith('{') ? JSON.parse(raw) : null;
    const key = data ? data.api_key || data.token || data.TWENTY_API_KEY : raw;
    check(typeof key === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(key), 'invalid credential');
    return key;
  } catch {
    throw new TwentyError('AWS credential unavailable or invalid');
  }
}

// A connection exposes counts and schema checks only. No arbitrary paths,
// filter text, record bodies, or write verbs cross this interface.
export async function openTwenty({ bearer, run } = {}) {
  const useAws = bearer === undefined;
  const key = useAws ? await readCredential(run) : bearer;
  check(typeof key === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(key), 'Invalid probe credential');
  const headers = { authorization: 'Bearer ' + key, accept: 'application/json' };
  async function get(path, params) {
    const url = new URL(salesRestUrl + '/' + path);
    url.search = new URLSearchParams(params).toString();
    const options = { method: 'GET', headers, redirect: 'error', cache: 'no-store' };
    try {
      const request = () => fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
      let response = await request();
      // A transient proxy failure is safe to retry once on this GET-only path.
      if ([502, 503, 504].includes(response.status) && !response.headers.has('retry-after')) {
        await response.body?.cancel();
        await delay(300);
        response = await request();
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new TwentyError('Twenty HTTP ' + Number(response.status));
      }
      const result = await response.json();
      check(result?.data && !result.errors?.length, 'Twenty rejected the read');
      return result;
    } catch (error) {
      if (error instanceof TwentyError) throw error;
      throw new TwentyError('Twenty unavailable or invalid reply');
    }
  }
  const { data } = await get('metadata/objects', { limit: 200 });
  const rows = Array.isArray(data) ? data : data.objects;
  const workspace = rows?.[0]?.workspaceId;
  check(
    Array.isArray(rows) && uuid.test(workspace) && rows.every((o) => o?.workspaceId === workspace),
    'Unverified REST workspace',
  );
  // A manually supplied legacy probe still operates only on reserved identities.
  if (useAws) check(isSalesWorkspace(workspace), 'Unexpected sales workspace');
  const schema = {};
  for (const name of objects) {
    const matches = rows.filter((o) => o.namePlural === name && o.isActive !== false);
    check(matches.length === 1, 'Missing or ambiguous ' + name);
    const fields = matches[0].fields;
    const expected = { id: 'UUID', ...required[name] };
    const missing = Object.keys(expected).filter(
      (field) =>
        !Array.isArray(fields) ||
        !fields.some((f) => f?.name === field && f.type === expected[field] && f.isActive !== false),
    );
    // Schema output contains only the known website fields, never custom names or values.
    schema[name] = { expected, missing };
  }
  const person = rows.find((o) => o.namePlural === 'people' && o.isActive !== false);
  const primaryEmail =
    Array.isArray(person.duplicateCriteria) &&
    person.duplicateCriteria.some((c) => Array.isArray(c) && c.length === 1 && c[0] === 'emailsPrimaryEmail');

  async function count(collection, field, value) {
    const result = await get(collection, {
      depth: 0,
      limit: 2,
      fields: 'id',
      filter: field + '[eq]:"' + value + '"',
    });
    const items = result.data[collection];
    check(
      Array.isArray(items) &&
        items.length <= 2 &&
        items.every((row) => uuid.test(row?.id)) &&
        Number.isSafeInteger(result.totalCount) &&
        result.totalCount >= 0 &&
        items.length === Math.min(result.totalCount, 2) &&
        result.pageInfo?.hasNextPage === result.totalCount > 2,
      'Incomplete Twenty result',
    );
    return result.totalCount;
  }
  async function lookUp(batch, form, width) {
    check(
      typeof batch === 'string' &&
        /^[0-9a-f]{8}$/.test(batch) &&
        forms.includes(form) &&
        [390, 1366].includes(width),
      'Expected reserved test identity',
    );
    return count(
      'people',
      'emails.primaryEmail',
      'synthetic-' + batch + '-' + form + '-' + width + '@example.org',
    );
  }
  async function probe() {
    const missing = randomUUID();
    for (const [object, field] of Object.entries(absentFields)) {
      check((await count(object, field, missing)) === 0, 'Unexpected probe match');
    }
  }
  async function read(email, form) {
    const match =
      typeof email === 'string' && /^synthetic-([0-9a-f]{8})-([a-z-]+)-(390|1366)@example\.org$/.exec(email);
    check(match && match[2] === form, 'Expected reserved test identity');
    check((await lookUp(match[1], form, Number(match[3]))) === 0, 'Unexpected sales match');
    return null;
  }
  async function checkRun(batch) {
    let checked = 0;
    let matches = 0;
    for (const width of [390, 1366]) {
      for (const form of forms) {
        matches += await lookUp(batch, form, width);
        checked++;
      }
    }
    return { checked, matches };
  }
  return { schema, primaryEmail, probe, read, checkRun };
}

const usage = 'twenty-crm status | schema | check-run <8 hex digits>';
export async function runTwenty(args, connect = openTwenty) {
  const [command, batch] = args;
  if (args.length === 0 || (args.length === 1 && ['--help', '-h'].includes(command))) return { usage };
  check(
    (args.length === 1 && ['status', 'schema'].includes(command)) ||
      (args.length === 2 && command === 'check-run' && /^[0-9a-f]{8}$/.test(batch)),
    usage,
  );
  const crm = await connect();
  if (command === 'check-run') return crm.checkRun(batch);
  const columns = Object.values(crm.schema);
  const compatible = columns.every((column) => column.missing.length === 0) && crm.primaryEmail;
  if (command === 'schema') return { compatible, fields: crm.schema, primaryEmailMatching: crm.primaryEmail };
  check(crm.primaryEmail, 'Primary email matching unavailable');
  check(compatible, 'Unexpected website fields. Run twenty-crm schema');
  await crm.probe();
  const batchId = randomUUID().slice(0, 8);
  await crm.read('synthetic-' + batchId + '-contact-390@example.org', 'contact');
  return {
    connected: true,
    access: 'GET only',
    workspace: 'sales',
    collections: objects.length,
    fields: columns.reduce((total, column) => total + Object.keys(column.expected).length, 0),
    primaryEmailMatching: true,
    reservedMatches: 0,
  };
}

if (import.meta.main) {
  try {
    const result = await runTwenty(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if (result.matches || result.compatible === false) process.exitCode = 2;
  } catch (error) {
    console.error(error instanceof TwentyError ? error.message : 'Twenty check failed');
    process.exitCode = 1;
  }
}
