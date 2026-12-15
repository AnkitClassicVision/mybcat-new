#!/usr/bin/env node
// Operator only. Do not import this module from a site page or Vercel function.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isQaRestUrl, isSalesWorkspace } from '../src/utils/contact-intake.mjs';

const run = promisify(execFile);
const qaReader = 'mybcat/website/qa/twenty-reader';
const qa = [
  qaReader,
  'mybcat/website/qa/twenty-writer',
  'mybcat/website/qa/inquiry-signing',
  'mybcat/website/qa/gmail-send',
  'mybcat/website/qa/calendar-read',
];
const shared = [
  'mybcat/integrations/api-keys/twenty',
  'mybcat/integrations/api-keys/posthog',
  'mybcat/google/oauth-analytics',
  'mybcat/google/oauth-gmail',
  'mybcat/google/oauth-calendar',
];
const accountPin = 'cfb5b559687309a36dde1d96de81e89034a8bb52546183dfe21f0a45bee23f59';
const region = 'us-east-1';
const readerProfile = 'mybcat-service-secrets';
const usage = 'node scripts/website-credentials.mjs status | --connected';

class CredentialError extends Error {}

function check(condition, message) {
  if (!condition) throw new CredentialError(message);
}

// Do not inherit alternate endpoints, ad hoc credentials or CLI debug settings.
function options(profile) {
  return {
    timeout: 30000,
    maxBuffer: 65536,
    env: {
      HOME: homedir(),
      PATH: '/usr/local/bin:/usr/bin:/bin',
      SECRET_CALLER: 'website-staging-qa',
      AWS_REGION: region,
      AWS_PROFILE: profile,
      AWS_EC2_METADATA_DISABLED: 'true',
      AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
      AWS_MAX_ATTEMPTS: '2',
      AWS_PAGER: '',
    },
  };
}

// ListSecrets matches prefixes. Only an exact, active name with a single
// current version belongs in the inventory. No value or raw AWS error is printed.
export async function inventory(profile, execute = run) {
  check([readerProfile, 'deploy-admin'].includes(profile), 'Select a MyBCAT AWS profile for metadata');
  const opts = options(profile);
  const unavailable = 'AWS metadata unavailable or unexpected account';
  async function aws(...args) {
    const { stdout } = await execute('aws', [...args, '--output', 'json'], opts);
    return JSON.parse(stdout);
  }
  try {
    const account = await aws('sts', 'get-caller-identity', '--query', 'Account');
    check(createHash('sha256').update(account).digest('hex') === accountPin, unavailable);
    const names = [...qa, ...shared];
    const entries = await aws(
      'secretsmanager',
      'list-secrets',
      '--include-planned-deletion',
      '--filters',
      'Key=name,Values=' + names.join(','),
      '--query',
      'SecretList[].{name:Name,versions:SecretVersionsToStages,deleted:DeletedDate}',
    );
    check(Array.isArray(entries), unavailable);
    return credentialReport(entries);
  } catch {
    throw new CredentialError(unavailable);
  }
}

export function credentialReport(entries) {
  function status(name) {
    const matches = entries.filter((entry) => entry.name === name);
    if (matches.length === 0) return 'missing';
    if (matches.length !== 1 || matches[0].deleted) return 'unavailable';
    const versions = Object.values(matches[0].versions ?? {});
    const current = versions.filter((stages) => Array.isArray(stages) && stages.includes('AWSCURRENT'));
    return current.length === 1 ? 'current' : 'unavailable';
  }
  const report = (list) => Object.fromEntries(list.map((name) => [name, status(name)]));
  return { region, qa: report(qa), sharedOnly: report(shared) };
}

// The operator independently pins the project URL and the expected CRM.
// A copied sales secret or a mismatched QA endpoint must stop before any POST.
export async function prepareReader(env, execute = run) {
  const { TWENTY_QA_REST_URL: url, TWENTY_QA_WORKSPACE_ID: workspace } = env;
  check(
    /^https:\/\/mybcat-[a-z0-9]{9}-mybcat\.vercel\.app$/.test(env.TWENTY_QA_PREVIEW_ORIGIN) &&
      isQaRestUrl(url) &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(workspace) &&
      !isSalesWorkspace(workspace),
    'Pin the protected preview and isolated QA REST URL and workspace first',
  );
  const allowed = ['TWENTY_QA_PREVIEW_ORIGIN', 'TWENTY_QA_REST_URL', 'TWENTY_QA_WORKSPACE_ID'];
  check(
    !Object.keys(env).some((key) => /^(LOCAL_)?TWENTY_/.test(key) && !allowed.includes(key)),
    'Remove other Twenty settings from the runner',
  );
  const unavailable = 'Dedicated AWS QA reader unavailable or mismatched';
  try {
    const { stdout } = await execute(
      join(homedir(), '.local/bin/secret-get'),
      [qaReader],
      options(readerProfile),
    );
    const record = JSON.parse(stdout);
    const token = record.TWENTY_QA_REST_BEARER;
    check(
      Object.keys(record).length === 3 &&
        record.TWENTY_QA_REST_URL === url &&
        record.TWENTY_QA_WORKSPACE_ID === workspace &&
        typeof token === 'string' &&
        /^[A-Za-z0-9._~+/-]+=*$/.test(token),
      unavailable,
    );
    env.TWENTY_QA_REST_BEARER = token;
  } catch {
    throw new CredentialError(unavailable);
  }
}

if (import.meta.main) {
  try {
    check(process.argv.length === 3, usage);
    if (process.argv[2] === 'status') {
      const report = await inventory(process.env.AWS_PROFILE);
      console.log(JSON.stringify(report, null, 2));
      if (Object.values(report.qa).some((value) => value !== 'current')) process.exitCode = 2;
    } else {
      check(process.argv[2] === '--connected', usage);
      check(!process.stdin.isTTY, 'Supply the temporary preview link via private stdin');
      await prepareReader(process.env);
      // Use the normal origin, workspace, reserved-identity and duplicate checks.
      // The runner explicitly strips credentials from the Chromium environment.
      await import('../tests/preview-mcp.mjs');
    }
  } catch (error) {
    console.error(error instanceof CredentialError ? error.message : 'Website credential check failed');
    process.exitCode = 1;
  }
}
