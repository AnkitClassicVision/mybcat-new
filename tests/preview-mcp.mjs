/* global window */
// Run manually. Read the protected URL from a private pipe, never a CLI argument.
// --probe uses TWENTY_REST_PROBE_BEARER for GETs only at the company REST API.
// --connected [--local-inbox] requires approved isolated destinations, TWENTY_QA_PREVIEW_ORIGIN,
// TWENTY_QA_REST_URL, TWENTY_QA_WORKSPACE_ID and a read-only TWENTY_QA_REST_BEARER.
// --isolated [--rest] [--local-inbox] runs the local handler and disposable services.
// Optional LOCAL_TWENTY_QA_REST_KEY and LOCAL_TWENTY_QA_REST_BEARER must be supplied together.
import { chromium } from 'playwright';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { createInterface } from 'node:readline';
import { inquiryPages } from '../src/utils/campaigns.mjs';
import { contactHandler } from '../api/forms/contact.mjs';
import { localWorkspace, useLocalGmail, verifyWorkflowMail } from './local-twenty.mjs';
import { isolatedRestRoles, McpCheckError, restReader, twentyReader } from './twenty-mcp.mjs';

const mode = process.argv[2];
const local = mode === '--isolated';
const probe = mode === '--probe';
const rest = !local || process.argv.includes('--rest');
const runId = randomUUID().slice(0, 8);
let stage = 'initialization';
function check(ok, message) {
  if (!ok) {
    stage = message;
    throw Error('check failed');
  }
}

async function loginUrl() {
  check(!process.stdin.isTTY, 'Supply protected URL on stdin');
  const input = createInterface({ input: process.stdin, terminal: false });
  const url = await new Promise((resolve) => {
    input.once('line', resolve);
    input.once('close', () => resolve(''));
  });
  input.close();
  const parsed = new URL(url.trim());
  check(
    /^https:\/\/mybcat-[a-z0-9]{9}-mybcat\.vercel\.app$/.test(parsed.origin) &&
      !parsed.username &&
      !parsed.password &&
      parsed.pathname === '/' &&
      parsed.searchParams.has('_vercel_share'),
    'Expected a protected MyBCAT preview',
  );
  return parsed;
}

async function connect(crm, localRoles) {
  stage = 'Twenty reader';
  if (!rest) return twentyReader('isolated');
  const { workspaceId, read } = await restReader(mode.slice(2));
  if (local) {
    // Keep the independent GraphQL readback from localWorkspace. Only the writer
    // uses this adapter, and its ephemeral credential can travel only to loopback.
    const { TWENTY_GRAPHQL_URL, TWENTY_API_KEY, ...settings } = crm.settings;
    const base = new URL(TWENTY_GRAPHQL_URL).origin;
    crm.settings = {
      ...settings,
      TWENTY_QA_REST_URL: base + '/rest',
      TWENTY_QA_WORKSPACE_ID: workspaceId,
      TWENTY_QA_REST_KEY: localRoles?.writer ?? TWENTY_API_KEY,
    };
    crm.transport = (url, init) => {
      check(url.origin === base && url.pathname.startsWith('/rest/'), 'Unexpected local destination');
      return fetch('http://127.0.0.1:4328' + url.pathname + url.search, { ...init, redirect: 'error' });
    };
    if (process.argv.includes('--local-inbox')) useLocalGmail(crm);
  }
  return read;
}

async function main() {
  check(['--probe', '--isolated', '--connected'].includes(mode), 'Choose --probe, --isolated or --connected');
  check(
    process.argv.slice(3).every((flag) => ['--rest', '--local-inbox'].includes(flag)),
    'Unexpected option',
  );
  const inbox = process.argv.includes('--local-inbox');
  const loopback = mode === '--connected' && process.env.TWENTY_QA_LOOPBACK_READER === '1' &&
    process.env.TWENTY_QA_REST_URL === 'http://127.0.0.1:4328/rest';
  check(!inbox || local || loopback, 'Inbox requires isolated Twenty on loopback');
  const consume = inbox && loopback ? verifyWorkflowMail : undefined;
  // Validate local credentials before asking the disposable workspace for its member.
  const localRoles = local ? isolatedRestRoles() : null;
  check(!localRoles || rest, 'Local REST keys require --rest');
  const link = await loginUrl();
  const origin = link.origin;
  const crm = local
    ? await localWorkspace({
        TWENTY_GRAPHQL_URL: 'https://crm.example.org/graphql',
        VERCEL_ENV: 'preview',
        CONTACT_TEST_ORIGIN: origin,
        CONTACT_ID_SECRET: randomUUID(),
        CONTACT_SINK: 'twenty',
        CAMPAIGN_SINK: 'twenty',
        MAIL_SINK: 'workflow',
      })
    : null;
  stage = 'Chromium setup';
  // Never pass the CRM credentials to Chromium or its subprocesses.
  const env = Object.fromEntries(
    ['PATH', 'HOME', 'LANG', 'TMPDIR', 'XDG_RUNTIME_DIR']
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  );
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, env });
  try {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.route('**/*', (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (
        url.origin !== origin ||
        url.pathname.startsWith('/_vercel') ||
        !['document', 'script', 'stylesheet', 'fetch', 'xhr'].includes(req.resourceType())
      )
        return route.abort();
      // Valid submissions must pass the narrower page.route handler below.
      const emptyProbe =
        req.method() === 'POST' &&
        req.postData() === '{}' &&
        ['/api/forms/contact', '/api/book/status'].includes(url.pathname);
      if (!['GET', 'HEAD'].includes(req.method()) && !emptyProbe) return route.abort();
      return route.continue();
    });
    stage = 'protected preview sign-in';
    const login = await ctx.newPage();
    const access = await login.goto(link.href, { waitUntil: 'domcontentloaded' });
    check(
      access?.status() === 200 && new URL(login.url()).origin === origin,
      'Preview authentication failed',
    );
    const [intake, booking] = await login.evaluate(async () =>
      Promise.all(
        ['/api/forms/contact', '/api/book/status'].map(async (path) => {
          const r = await fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
            redirect: 'error',
          });
          const data = await r.json();
          return { code: r.status, status: data.status, confirmed: data.confirmed };
        }),
      ),
    );
    console.log('Protected empty POSTs', intake.code, booking.code);
    check(booking.confirmed === false, 'Invalid calendar ticket accepted');
    if (probe) {
      // No valid form writes. An empty body cannot authorize a CRM mutation.
      check(
        intake.code === 400 && intake.status === 'invalid',
        'Preview rejected origin before form validation',
      );
      const read = await connect(null);
      check(
        (await read('synthetic-' + runId + '-contact-390@example.org', 'contact')) === null,
        'Probe identity already exists',
      );
      console.log('Twenty REST schema and reserved lookup passed. Preflight only. No submission attempted.');
      return;
    }
    if (!local) {
      check(intake.code === 400 && intake.status === 'invalid', 'Configured staging origin required');
      const missing = [
        'TWENTY_QA_PREVIEW_ORIGIN',
        'TWENTY_QA_REST_URL',
        'TWENTY_QA_WORKSPACE_ID',
        'TWENTY_QA_REST_BEARER',
      ].filter((name) => !process.env[name]?.trim());
      check(!missing.length, 'Missing approved QA settings ' + missing.join(', '));
      check(process.env.TWENTY_QA_PREVIEW_ORIGIN === origin, 'Configured isolated preview required');
    }
    const reader = await connect(crm, localRoles);
    console.log(
      local ? 'Preview UI, isolated writer and ' + (rest ? 'REST' : 'MCP') : 'Connected preview and QA REST',
      ...(localRoles ? ['with separate API keys'] : []),
      'run',
      runId,
    );
    // The sign-in hit the homepage. Start each synthetic visitor with only the access cookie.
    await login.close();
    await ctx.addInitScript((previewOrigin) => {
      // Playwright also runs this for the initial blank tab and child frames.
      if (window !== window.top || window.location.origin !== previewOrigin) return;
      window.localStorage.clear();
      window.sessionStorage.clear();
    }, origin);
    let next = 0;
    for (const width of [390, 1366]) {
      for (const campaign of [...Object.keys(inquiryPages), 'contact']) {
        if (Date.now() < next) await pause(next - Date.now());
        // REST has separate task and link reads, plus workspace checks on both attempts.
        next = Date.now() + (rest ? 30000 : 22500);
        stage = campaign + ' page';
        const page = await ctx.newPage();
        page.setDefaultTimeout(18000);
        await page.setViewportSize({ width, height: 850 });
        const email = 'synthetic-' + runId + '-' + campaign + '-' + width + '@example.org';
        const path = inquiryPages[campaign]?.path || '/contact/';
        if (!local || rest) {
          stage = campaign + ' pre-submit identity check';
          check((await reader(email, campaign)) === null, 'Test identity already exists');
        }
        let attempts = 0,
          key,
          receipt;
        let failure;
        await page.route(origin + '/api/forms/contact', async (route) => {
          try {
            const req = route.request(),
              body = req.postDataJSON();
            check(
              req.method() === 'POST' &&
                body.fields.email === email &&
                (body.campaign ?? 'contact') === campaign,
              'Unexpected request',
            );
            key ??= body.requestKey;
            check(key && body.requestKey === key && ++attempts <= 2, 'Unexpected replay');
            let result;
            if (local) {
              result = await contactHandler(crm.settings, crm.transport)(
                {
                  method: 'POST',
                  body,
                  headers: { host: link.host, origin, 'content-type': 'application/json' },
                },
                {
                  setHeader() {},
                  status(status) {
                    return { json: (json) => ({ status, json }) };
                  },
                },
              );
            } else {
              const saved = await route.fetch({ maxRedirects: 0, timeout: 11500 });
              result = { status: saved.status(), json: await saved.json() };
            }
            const answer = result.json;
            check(
              result.status === 200 &&
                answer.status === 'saved' &&
                answer.requestKey === key &&
                answer.receipt,
              'Unconfirmed receipt',
            );
            receipt ??= answer.receipt;
            check(receipt === answer.receipt, 'Changed receipt on replay');
            if (attempts === 1) return route.abort(); // Lose the first response only after a confirmed save.
            await route.fulfill(result);
          } catch (e) {
            failure = e;
            await route.abort();
          }
        });
        stage = campaign + ' page load';
        const response = await page.goto(origin + path + '?utm_source=partner&utm_medium=email', {
          waitUntil: 'domcontentloaded',
        });
        check(response?.ok() && new URL(page.url()).origin === origin, campaign + ' preview unavailable');
        stage = campaign + ' attribution setup';
        await page.waitForFunction(() => !!window.MyBCATLeadSource);
        await page.mouse.click(2, 2);
        await fillAndSubmit(
          page,
          campaign,
          email,
          async () => {
            if (failure) throw failure;
            check(attempts === 1, 'Expected a lost response');
            stage = campaign + ' first CRM read';
            const ids = await reader(email, campaign, receipt, consume);
            check(ids, 'No matching person');
            if (crm) {
              stage = campaign + ' GraphQL and inbox verification';
              await crm.readBack(email, campaign, receipt);
            }
            return ids;
          },
          async (ids) => {
            if (failure) throw failure;
            check(attempts === 2, 'Expected a single retry');
            stage = campaign + ' retry CRM read';
            const again = await reader(email, campaign, receipt, consume);
            check(again && ids.every((id, i) => id && id === again[i]), 'Changed CRM links');
            if (crm) {
              stage = campaign + ' GraphQL and inbox verification';
              await crm.readBack(email, campaign, receipt);
            }
          },
        );
        console.log(width, campaign, 'same receipt, person, note, task and one inquiry event');
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

async function fillAndSubmit(page, campaign, email, read, verify) {
  const roi = campaign === 'roi-calculator',
    kit = campaign.startsWith('idoc-');
  if (roi) {
    stage = 'ROI hydration';
    await page.locator('.calculate-btn').scrollIntoViewIfNeeded();
    await page.waitForSelector('astro-island:not([ssr]) .calculate-btn');
    await page.click('.calculate-btn');
    const estimate = await page.innerText('.results-section');
    check(
      ['$28,350', '$26,950', '$2,100'].every((value) => estimate.includes(value)),
      'Unexpected ROI estimate',
    );
  }
  stage = campaign + ' fields';
  const analysis = campaign === 'optometry-analysis';
  const onboard = campaign === 'practice-growth-onboard';
  const form = page.locator(analysis ? '[data-optometry-analysis-form]' : onboard ? '#onboard-form'
    : roi ? 'form:has(#workEmail)' : kit ? '#idoc-kit-form' : '#contact-form');
  // A 204 records the intended navigation without leaving the protected page,
  // contacting the public calendar, or losing the in-memory conversion count.
  let bookingLinks = 0;
  if (analysis) await page.route('**/book/discovery/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.search && url.pathname === '/book/discovery/') bookingLinks++;
    await route.fulfill({ status: 204 });
  });
  if (analysis || onboard) {
    await form.locator('[name=practice_name]').fill('Example Practice');
    await form.locator('[name=website]').fill('https://example.org/');
    await form.locator('[type=email]').fill(email);
    if (onboard) {
      await form.locator('[name=owner_name]').fill('Fixture Synthetic');
      await form.locator('[name=city_state]').fill('Example, NY');
      await form.locator('[name=package][value=Grow]').check();
    } else await form.locator('[name=mobilephone]').fill('2025550101');
  } else for (const [name, id, value] of [
    ['firstname', 'firstName', 'Fixture'],
    ['lastname', 'lastName', 'Synthetic'],
    ['email', 'workEmail', email],
    ['mobilephone', 'mobilePhone', '2025550101'],
  ])
    await form.locator(roi ? '#' + id : '[name=' + name + ']').fill(value);
  if (roi) await form.locator('#companyName').fill('Example Practice');
  const submit = () => form.locator('[type=submit]').evaluate((b) => b.click());
  const leads = () =>
    page.evaluate(
      () =>
        (window.dataLayer || []).filter((x) =>
          ['mybcat_contact_form_submitted', 'mybcat_roi_calculator_email_submitted'].includes(x.event),
        ).length,
    );
  stage = campaign + ' lost response';
  await submit();
  await form.getByText(/couldn’t confirm/).waitFor();
  check(
    bookingLinks === 0 && (await leads()) === 0 && !(await page.locator('iframe#meetings-iframe[src]').count()),
    'Premature conversion',
  );
  const ids = await read();
  stage = campaign + ' resubmission';
  if (analysis) {
    await Promise.all([page.waitForResponse('**/book/discovery/'), submit()]);
    check(bookingLinks === 1, 'Booking link count');
  } else {
    await submit();
    await page.locator(roi ? 'p[role=status]' : kit ? '#idoc-kit-thanks' : '#post-submit-state').waitFor();
  }
  check((await leads()) === 1, 'Missing or duplicate conversion');
  check(
    await page.evaluate(
      () =>
        !/Fixture|Synthetic|2025550101|@example|Example Practice|mybcat_booking_confirmed|discovery_call_scheduled/i.test(
          JSON.stringify(window.dataLayer),
        ),
    ),
    'Unexpected data layer values',
  );
  await verify(ids);
}

main().catch((error) => {
  const detail = error instanceof McpCheckError && error.message !== stage ? error.message : '';
  console.error('Stopped at', stage, detail);
  process.exitCode = 1;
});
