// Read-only integration checks. Never pass CRM results, headers or tokens to a logger.
import { openTwenty, TwentyError } from '../scripts/twenty-crm.mjs';
import { inquiryPages as campaigns } from '../src/utils/campaigns.mjs';
import { interests, isQaRestUrl, isSalesWorkspace } from '../src/utils/contact-intake.mjs';

const loopback = 'http://127.0.0.1:4328';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// Only fixed labels and status codes are safe to report. Never include provider text.
export class McpCheckError extends Error {}

function requireCheck(condition, label) {
  if (!condition) throw new McpCheckError(label);
}

function parseReply(body, id) {
  // Streamable HTTP permits one JSON response or a stream containing progress events.
  const frames = body.trimStart().startsWith('{')
    ? [body]
    : body.split(/\r?\n\r?\n/).map((block) =>
        block
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5))
          .join('\n'),
      );
  for (const frame of frames) {
    if (!frame.trim()) continue;
    const message = JSON.parse(frame);
    if (message.id !== id) continue;
    requireCheck(message.result && !message.error && !message.result.isError, 'MCP request rejected');
    return message.result;
  }
  throw Error('MCP reply missing');
}

export async function twentyReader(mode) {
  // Company API keys are for REST only. Keep MCP coverage on the disposable server.
  requireCheck(mode === 'isolated', 'MCP requires loopback');
  const token = process.env.LOCAL_TWENTY_QA_TOKEN;
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (token) headers.authorization = 'Bearer ' + token;
  let sequence = 0;
  async function request(method, params) {
    const notification = method === 'notifications/initialized';
    const id = notification ? undefined : ++sequence;
    const response = await fetch(loopback + '/mcp', {
      method: 'POST',
      headers,
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(15000),
    });
    requireCheck(response.ok, 'Twenty MCP ' + method + ' HTTP ' + response.status);
    if (method === 'initialize' && response.headers.has('mcp-session-id'))
      headers['mcp-session-id'] = response.headers.get('mcp-session-id');
    if (notification) {
      await response.body?.cancel();
      return;
    }
    return parseReply(await response.text(), id);
  }
  const hello = await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'mybcat-staging-verification', version: '1' },
  });
  requireCheck(
    hello.capabilities?.tools && typeof hello.protocolVersion === 'string',
    'MCP tools unavailable',
  );
  headers['mcp-protocol-version'] = hello.protocolVersion;
  await request('notifications/initialized', {});
  const catalog = await request('tools/list', {});
  requireCheck(
    catalog.tools?.some((tool) => tool.name === 'find_records'),
    'Twenty find_records unavailable',
  );
  async function find(objectName, filter, select) {
    const data = await request('tools/call', {
      name: 'find_records',
      arguments: { objectName, filter, select, limit: 2 },
    });
    const result =
      data.structuredContent ?? JSON.parse(data.content.find((part) => part.type === 'text').text);
    requireCheck(result.success && Array.isArray(result.result?.records), objectName + ' lookup failed');
    const { records, hasNextPage } = result.result;
    requireCheck(!hasNextPage && records.length <= 1, objectName + ' duplicate');
    return records[0];
  }
  return verifyRecords(find);
}

// The original disposable fixture uses the member token for all three checks.
// If either local API key is supplied, never fall back to that broader grant.
export function isolatedRestRoles(env = process.env) {
  const member = env.LOCAL_TWENTY_QA_TOKEN;
  const reader = env.LOCAL_TWENTY_QA_REST_BEARER;
  const writer = env.LOCAL_TWENTY_QA_REST_KEY;
  const split = reader !== undefined || writer !== undefined;
  const keys = split ? [member, reader, writer] : [member];
  const hosted = [
    env.TWENTY_REST_PROBE_BEARER,
    env.TWENTY_REST_KEY,
    env.TWENTY_QA_REST_KEY,
    env.TWENTY_QA_REST_BEARER,
    env.TWENTY_API_KEY,
  ];
  requireCheck(
    keys.every((key) => typeof key === 'string' && /^\S+$/.test(key) && !hosted.includes(key)) &&
      new Set(keys).size === keys.length,
    split
      ? 'Use a disposable member and separate local REST reader and writer keys'
      : 'Disposable member token required',
  );
  return split ? { reader, writer } : null;
}

// An operational credential can only run a read-only probe at the fixed company
// endpoint. Connected reads need their own QA credential and expected workspace.
export async function restReader(mode) {
  requireCheck(['isolated', 'probe', 'connected'].includes(mode), 'Unknown REST target');
  const local = mode === 'isolated';
  const aws = process.env.TWENTY_REST_PROBE_AWS;
  if (aws !== undefined)
    requireCheck(mode === 'probe' && aws === '1' && process.env.TWENTY_REST_PROBE_BEARER === undefined,
      'AWS is for a standalone sales probe only');
  if (mode === 'probe') {
    const bearer = process.env.TWENTY_REST_PROBE_BEARER;
    requireCheck(aws || bearer, 'REST probe credential required');
    if (!aws) requireCheck(![
      process.env.LOCAL_TWENTY_QA_TOKEN,
      process.env.LOCAL_TWENTY_QA_REST_KEY,
      process.env.LOCAL_TWENTY_QA_REST_BEARER,
      process.env.TWENTY_QA_REST_KEY,
      process.env.TWENTY_QA_REST_BEARER,
    ].includes(bearer), 'Separate QA reader required');
    try {
      const connection = await openTwenty({ bearer });
      await connection.probe();
      return { read: connection.read };
    } catch (error) {
      throw new McpCheckError(error instanceof TwentyError ? error.message : 'Sales probe failed');
    }
  }
  const base = local ? loopback + '/rest' : process.env.TWENTY_QA_REST_URL;
  const token = local
    ? isolatedRestRoles()?.reader ?? process.env.LOCAL_TWENTY_QA_TOKEN
    : process.env.TWENTY_QA_REST_BEARER;
  requireCheck(token, 'Dedicated REST reader required');
  if (!local)
    requireCheck(
      ![
        process.env.LOCAL_TWENTY_QA_TOKEN,
        process.env.LOCAL_TWENTY_QA_REST_KEY,
        process.env.LOCAL_TWENTY_QA_REST_BEARER,
      ].includes(token),
      'Separate QA reader required for hosted requests',
    );
  if (mode === 'connected') {
    // The hosted handler still performs every write. Read the same disposable
    // workspace directly so the temporary writer route cannot attest to itself.
    const direct = process.env.TWENTY_QA_LOOPBACK_READER === '1' &&
      base === loopback + '/rest' &&
      /^https:\/\/mybcat-[a-z0-9]{9}-mybcat\.vercel\.app$/.test(process.env.TWENTY_QA_PREVIEW_ORIGIN);
    requireCheck(direct || isQaRestUrl(base), 'Expected company QA REST URL');
    requireCheck(uuid.test(process.env.TWENTY_QA_WORKSPACE_ID), 'Expected QA workspace required');
    requireCheck(
      ![
        process.env.TWENTY_REST_PROBE_BEARER,
        process.env.TWENTY_REST_KEY,
        process.env.TWENTY_QA_REST_KEY,
        process.env.TWENTY_API_KEY,
      ].includes(token),
      'Separate QA reader required',
    );
    requireCheck(
      !isSalesWorkspace(process.env.TWENTY_QA_WORKSPACE_ID) &&
        process.env.TWENTY_QA_WORKSPACE_ID.toLowerCase() !== process.env.TWENTY_WORKSPACE_ID?.toLowerCase(),
      'Separate QA workspace required',
    );
  }
  async function get(path, params) {
    const url = new URL(base + '/' + path);
    url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, {
      method: 'GET',
      headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    requireCheck(response.ok, 'Twenty REST HTTP ' + response.status);
    const result = await response.json();
    requireCheck(result.data && !result.errors?.length, 'REST request rejected');
    return result;
  }
  const { data } = await get('metadata/objects', { limit: 200 });
  const objects = Array.isArray(data) ? data : data.objects;
  const workspaceId = objects?.[0]?.workspaceId;
  requireCheck(
    Array.isArray(objects) && uuid.test(workspaceId) && objects.every((o) => o.workspaceId === workspaceId),
    'Unverified REST workspace',
  );
  if (mode === 'connected')
    requireCheck(workspaceId === process.env.TWENTY_QA_WORKSPACE_ID, 'QA workspace mismatch');
  const collections = {
    person: 'people',
    noteTarget: 'noteTargets',
    taskTarget: 'taskTargets',
    note: 'notes',
    task: 'tasks',
    opportunity: 'opportunities',
  };
  for (const collection of Object.values(collections))
    requireCheck(
      objects.some((o) => o.namePlural === collection && o.isActive !== false),
      'Missing ' + collection,
    );
  async function find(objectName, filter) {
    const collection = collections[objectName];
    const field = objectName === 'person' ? 'emails.primaryEmail' : Object.keys(filter)[0];
    const value = objectName === 'person' ? filter.emails.primaryEmail.eq : filter[field].eq;
    requireCheck(objectName === 'person' || uuid.test(value), 'Invalid linked ID');
    const result = await get(collection, { depth: 0, limit: 2, filter: field + '[eq]:"' + value + '"' });
    const rows = result.data[collection];
    requireCheck(
      Array.isArray(rows) &&
        rows.length <= 1 &&
        result.totalCount === rows.length &&
        result.pageInfo?.hasNextPage === false,
      objectName + ' duplicate or incomplete result',
    );
    requireCheck(!rows.length || uuid.test(rows[0]?.id), 'Invalid record ID');
    return rows[0];
  }
  return { workspaceId, read: verifyRecords(find) };
}

// Both transports enforce the same assertions. No arbitrary CRM searches.
function verifyRecords(find) {
  return async (email, campaign, receipt, onVerifiedTask) => {
    requireCheck(
      (Object.hasOwn(campaigns, campaign) || campaign === 'contact') &&
        /^synthetic-[0-9a-f]{8}-([a-z-]+)-(390|1366)@example\.org$/.exec(email)?.[1] === campaign,
      'Expected reserved test identity',
    );
    const person = await find('person', { emails: { primaryEmail: { eq: email } } }, ['id', 'emails']);
    if (!person) return null;
    requireCheck(person.id && person.emails?.primaryEmail === email, 'Wrong person');
    const filter = { targetPersonId: { eq: person.id } };
    const noteLink = await find('noteTarget', filter, ['id', 'noteId', 'targetPersonId']);
    const taskLink = await find('taskTarget', filter, ['id', 'taskId', 'targetPersonId']);
    requireCheck(
      noteLink?.noteId &&
        taskLink?.taskId &&
        noteLink.targetPersonId === person.id &&
        taskLink.targetPersonId === person.id,
      'Missing linked record',
    );
    const note = await find('note', { id: { eq: noteLink.noteId } }, ['id', 'title', 'bodyV2']);
    const task = await find('task', { id: { eq: taskLink.taskId } }, ['id', 'title', 'status', 'assigneeId']);
    requireCheck(
      note?.id === noteLink.noteId &&
        note.title?.startsWith('Website inquiry') &&
        note.bodyV2?.markdown?.includes(email),
      'Unmatched inquiry',
    );
    requireCheck(
      task?.id === taskLink.taskId && task.assigneeId && task.status === 'TODO',
      'Missing assigned follow-up',
    );
    // Twenty exposes the note as Markdown through MCP, escaping underscores in field names.
    const body = note.bodyV2.markdown.replaceAll('\\_', '_');
    requireCheck(body.includes('"channel":"email"'), 'Missing email attribution');
    if (campaign !== 'contact') {
      const route = campaigns[campaign];
      const fields = {
        campaign,
        source: route.source,
        page: route.path,
        variant: route.variant,
        promo_code: route.promo,
      };
      if (campaign === 'optometry-analysis' || campaign === 'practice-growth-onboard')
        fields.practice = 'Example Practice';
      if (campaign === 'practice-growth-onboard')
        Object.assign(fields, { package: 'Grow', city_state: 'Example, NY', number_of_locations: '1' });
      if (campaign === 'roi-calculator')
        Object.assign(fields, {
          roi_calc_monthly_lost_revenue: '28350',
          roi_calc_monthly_recovery: '26950',
          roi_calc_monthly_conversion_gain: '2100',
        });
      for (const [key, value] of Object.entries(fields)) {
        if (value) requireCheck(body.includes(key + ' — ' + value), 'Incorrect inquiry details');
      }
      requireCheck(task.title.includes(campaign), 'Wrong follow-up campaign');
    }
    const deal = await find('opportunity', { pointOfContactId: { eq: person.id } }, ['id']);
    requireCheck(!deal, 'Unexpected opportunity');
    if (receipt !== undefined) {
      const labels = campaign === 'contact' ? Object.values(interests) : [campaign];
      requireCheck(uuid.test(receipt) &&
        labels.some((label) => task.title === 'Website follow-up · ' + label + ' · ' + receipt.slice(0, 13)),
        'Task does not match the form receipt');
      await onVerifiedTask?.({ campaign, email, receipt, assigneeId: task.assigneeId, taskTitle: task.title });
    }
    return [person.id, note.id, task.id];
  };
}
