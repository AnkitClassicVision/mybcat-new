// Read-only integration checks. Never pass CRM results, headers or tokens to a logger.
import { campaigns } from '../src/utils/campaigns.mjs';

const endpoints = {
  isolated: 'http://127.0.0.1:4328/mcp',
  internal: 'https://crm.mybcat.com/mcp',
};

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
  requireCheck(Object.hasOwn(endpoints, mode), 'Unknown target');
  const token = mode === 'isolated' ? process.env.LOCAL_TWENTY_QA_TOKEN : process.env.TWENTY_QA_MCP_BEARER;
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (token) headers.authorization = 'Bearer ' + token;
  let sequence = 0;
  async function request(method, params) {
    const notification = method === 'notifications/initialized';
    const id = notification ? undefined : ++sequence;
    const response = await fetch(endpoints[mode], {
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
  // No arbitrary email searches or general-purpose CRM operations.
  return async (email, campaign) => {
    requireCheck(
      (Object.hasOwn(campaigns, campaign) || campaign === 'contact') &&
        /^synthetic-[0-9a-f]{8}-[a-z-]+-(390|1366)@example\.org$/.test(email) &&
        email.includes('-' + campaign + '-'),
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
    return [person.id, note.id, task.id];
  };
}
