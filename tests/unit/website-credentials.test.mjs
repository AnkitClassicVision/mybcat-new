import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { credentialReport, inventory, prepareReader } from '../../scripts/website-credentials.mjs';

const origin = 'https://mybcat-123456789-mybcat.vercel.app';
const reader = 'mybcat/website/qa/twenty-reader';
const writer = 'mybcat/website/qa/twenty-writer';
const sales = 'mybcat/integrations/api-keys/twenty';
const versions = { previous: ['AWSPREVIOUS'], now: ['AWSCURRENT'] };

function pins() {
  return {
    TWENTY_QA_PREVIEW_ORIGIN: origin,
    TWENTY_QA_REST_URL: 'https://qa.example.mybcat.com/rest',
    TWENTY_QA_WORKSPACE_ID: randomUUID(),
  };
}

function record(env) {
  return {
    TWENTY_QA_REST_URL: env.TWENTY_QA_REST_URL,
    TWENTY_QA_WORKSPACE_ID: env.TWENTY_QA_WORKSPACE_ID,
    TWENTY_QA_REST_BEARER: randomUUID(),
  };
}

test('shared secrets and prefix matches cannot fill any website QA slot', () => {
  const marker = randomUUID();
  const report = credentialReport([
    { name: sales, versions, description: marker },
    { name: reader + '-other', versions },
    { name: writer + '/backup', versions },
  ]);
  assert.equal(report.sharedOnly[sales], 'current');
  assert.equal(Object.keys(report.qa).length, 5);
  assert.ok(Object.values(report.qa).every((s) => s === 'missing'));
  assert.doesNotMatch(JSON.stringify(report), new RegExp(marker + '|backup|AWSPREVIOUS'));
});

test('only exact active names with one current version count as present', () => {
  const active = { name: reader, versions };
  assert.equal(credentialReport([active]).qa[reader], 'current');
  for (const entries of [
    [active, active],
    [{ ...active, deleted: 'pending' }],
    [{ name: reader }],
    [{ name: reader, versions: { old: ['AWSPREVIOUS'] } }],
    [{ name: reader, versions: { a: ['AWSCURRENT'], b: ['AWSCURRENT'] } }],
  ]) {
    assert.equal(credentialReport(entries).qa[reader], 'unavailable');
  }
});

test('an unknown profile, account or AWS failure cannot report false matches or print provider output', async () => {
  let calls = 0;
  const fake = async (file, args) => {
    calls++;
    assert.equal(file, 'aws');
    assert.deepEqual(args.slice(0, 2), ['sts', 'get-caller-identity']);
    return { stdout: JSON.stringify('000000000000') };
  };
  await assert.rejects(inventory('other', fake), /Select a MyBCAT/);
  assert.equal(calls, 0);
  await assert.rejects(inventory('deploy-admin', fake), /unexpected account/);
  assert.equal(calls, 1);
  await assert.rejects(
    inventory('mybcat-service-secrets', () => {
      throw Error('private details');
    }),
    { message: 'AWS metadata unavailable or unexpected account' },
  );
});

test('the connected reader refreshes only the exact QA record under the restricted profile', async () => {
  const env = pins();
  const calls = [];
  const execute = async (file, names, options) => {
    const value = record(env);
    calls.push({ file, names, options, value });
    return { stdout: JSON.stringify(value) };
  };
  for (let i = 0; i < 2; i++) {
    const attempt = { ...env };
    assert.equal(await prepareReader(attempt, execute), undefined);
    const { file, names, options, value } = calls[i];
    assert.equal(file, join(homedir(), '.local/bin/secret-get'));
    assert.deepEqual(names, [reader]);
    assert.deepEqual(attempt, { ...env, ...value });
    assert.equal(options.env.AWS_PROFILE, 'mybcat-service-secrets');
    assert.equal(options.env.AWS_REGION, 'us-east-1');
    assert.equal(options.env.AWS_IGNORE_CONFIGURED_ENDPOINT_URLS, 'true');
    assert.equal(options.env.AWS_ENDPOINT_URL, undefined);
    assert.equal(options.env.AWS_ACCESS_KEY_ID, undefined);
    assert.equal(options.env.TWENTY_QA_REST_BEARER, undefined);
    assert.equal(options.shell, undefined);
  }
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].value.TWENTY_QA_REST_BEARER, calls[1].value.TWENTY_QA_REST_BEARER);
});

test('inactive pins, live targets and mixed local or operational roles stop before AWS access', async () => {
  let calls = 0;
  for (const change of [
    { TWENTY_QA_PREVIEW_ORIGIN: 'https://mybcat.com' },
    { TWENTY_QA_PREVIEW_ORIGIN: origin + '/?access=invalid' },
    { TWENTY_QA_REST_URL: undefined },
    { TWENTY_QA_REST_URL: 'https://crm.mybcat.com/rest' },
    { TWENTY_QA_REST_URL: 'https://crm.example.org/rest' },
    { TWENTY_QA_WORKSPACE_ID: 'invalid' },
    { TWENTY_QA_REST_BEARER: randomUUID() },
    { TWENTY_QA_REST_KEY: randomUUID() },
    { TWENTY_API_KEY: randomUUID() },
    { LOCAL_TWENTY_QA_TOKEN: randomUUID() },
    { TWENTY_REST_PROBE_AWS: '1' },
  ]) {
    const env = { ...pins(), ...change };
    await assert.rejects(
      prepareReader(env, () => {
        calls++;
      }),
      /Pin the protected|Remove other/,
    );
  }
  assert.equal(calls, 0);
});

test('a wrong destination, mixed secret, broken entry or service error never injects a bearer', async () => {
  const env = pins();
  const data = record(env);
  for (const stdout of [
    data.TWENTY_QA_REST_BEARER,
    JSON.stringify({ ...data, TWENTY_QA_WORKSPACE_ID: randomUUID() }),
    JSON.stringify({
      ...data,
      TWENTY_QA_REST_URL: 'https://another.mybcat.com/rest',
    }),
    JSON.stringify({ ...data, TWENTY_QA_REST_KEY: randomUUID() }),
    JSON.stringify({ ...data, TWENTY_QA_REST_BEARER: 'invalid\nheader' }),
    JSON.stringify({ ...data, TWENTY_QA_REST_BEARER: '' }),
    undefined,
  ]) {
    await assert.rejects(
      prepareReader(env, () => {
        if (stdout === undefined) throw Error(data.TWENTY_QA_REST_BEARER);
        return { stdout };
      }),
      { message: 'Dedicated AWS QA reader unavailable or mismatched' },
    );
    assert.ok(!Object.hasOwn(env, 'TWENTY_QA_REST_BEARER'));
  }
});
