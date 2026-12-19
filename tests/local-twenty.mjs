// Deliberately limited to a disposable, loopback-only Twenty instance.
// No application or deployment credentials are read by this runner.
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { noteMetadata } from '../scripts/website-funnel.mjs';
import { checkDelivery } from '../scripts/website-delivery.mjs';
import { twentyTransport } from '../src/utils/contact-intake.mjs';
import { inquiryPages as campaigns } from '../src/utils/campaigns.mjs';
import { inquiryMailer } from '../src/utils/inquiry-mail.mjs';

function only({ edges }) {
  assert.equal(edges.length, 1);
  return edges[0].node;
}

function mailpit(mode, input) {
  return execFileSync('python3', ['-I', '-B', 'tests/local-inbox.py', mode], {
    env: { PATH: process.env.PATH },
    input,
    timeout: 8000,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

// Only the isolated REST runner installs this transport. The application
// formats the real messages. No Gmail credentials or external calls are used.
export function useLocalGmail(crm) {
  assert.equal(crm.settings.TWENTY_QA_REST_URL, 'https://crm.example.org/rest');
  assert.equal(crm.settings.VERCEL_ENV, 'preview');
  const transport = crm.transport;
  const token = randomUUID();
  Object.assign(crm.settings, {
    MAIL_SINK: 'gmail',
    GMAIL_QA_FROM: 'qa-website@mybcat.com',
    GMAIL_QA_CLIENT_ID: 'local',
    GMAIL_QA_CLIENT_SECRET: randomUUID(),
    GMAIL_QA_REFRESH_TOKEN: randomUUID(),
  });
  crm.transport = async (url, init) => {
    if (typeof url !== 'string') return transport(url, init);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(init.body.get('grant_type'), 'refresh_token');
      assert.equal(init.body.get('refresh_token'), crm.settings.GMAIL_QA_REFRESH_TOKEN);
      return Response.json({ access_token: token, scope: 'https://www.googleapis.com/auth/gmail.send' });
    }
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(init.headers.Authorization, 'Bearer ' + token);
    mailpit('--receive', Buffer.from(JSON.parse(init.body).raw, 'base64url'));
    return Response.json({ id: randomUUID() });
  };
}

async function receivedFor(ref) {
  const response = await fetch('http://127.0.0.1:4329/api/v1/messages?limit=200', {
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  assert.ok(response.ok);
  const { messages, total } = await response.json();
  assert.equal(messages.length, total);
  return messages.filter((m) => m.Subject.endsWith(' [' + ref + ']'));
}

// A manual test consumer for workflow mode. The verified task supplies the
// reference. Inspect the actual inbox before replay, including after a lost
// provider acknowledgement. Never use operator mail credentials here.
export async function verifyWorkflowMail({ campaign, email, receipt, assigneeId, taskTitle }) {
  const ref = receipt.slice(0, 13);
  assert.match(ref, /^[a-f0-9]{8}-[a-f0-9]{4}$/);
  if (!(await receivedFor(ref)).length) {
    const crm = { settings: {
      VERCEL_ENV: 'preview', TWENTY_QA_REST_URL: 'https://crm.example.org/rest',
      TWENTY_QA_REST_KEY: randomUUID(), TWENTY_FOLLOWUP_ASSIGNEE_ID: assigneeId,
    } };
    useLocalGmail(crm);
    const send = async (url, init) => {
      const result = await crm.transport(url, init);
      if (campaign === 'idoc-qr' && url.endsWith('/messages/send')) throw Error('Simulated lost reply');
      return result;
    };
    await inquiryMailer(crm.settings, { campaign, email }, send, AbortSignal.timeout(10500))(receipt);
  }
  const messages = JSON.parse(mailpit('--verify', JSON.stringify({ campaign, ref })));
  const audit = checkDelivery({
    qa: true,
    complete: true,
    tasks: [{ title: taskTitle, assigned: Boolean(assigneeId) }],
    messages,
  });
  assert.ok(audit.ok);
}

export async function localWorkspace(env) {
  const token = process.env.LOCAL_TWENTY_QA_TOKEN;
  if (!token) throw Error('Provide an ephemeral LOCAL_TWENTY_QA_TOKEN');
  const transport = async (url, init) => {
    assert.equal(String(url), 'https://crm.example.org/graphql');
    const result = await fetch('http://127.0.0.1:4328/graphql', {
      ...init,
      redirect: 'error',
    });
    if (!result.ok || (await result.clone().json()).errors?.length)
      throw Error(
        'Local Twenty HTTP ' + result.status + ' rejected ' + JSON.parse(init.body).query.split(/[ (]/)[1],
      );
    return result;
  };
  const settings = { ...env, TWENTY_API_KEY: token };
  const query = twentyTransport(settings, undefined, transport);
  const member = only(
    (await query('query Member{workspaceMembers(first:2){edges{node{id}}}}', {})).workspaceMembers,
  );
  settings.TWENTY_FOLLOWUP_ASSIGNEE_ID = member.id;
  const run = randomUUID().slice(0, 8);
  const identity = (campaign, width) => 'synthetic-' + run + '-' + campaign + '-' + width + '@example.org';

  async function readBack(email, campaign, receipt) {
    const person = only(
      (
        await query(
          `query Person($email:String!){
      people(first:2,filter:{emails:{primaryEmail:{eq:$email}}}){edges{node{id emails{primaryEmail}}}}
    }`,
          { email },
        )
      ).people,
    );
    assert.equal(person.emails.primaryEmail, email);
    const { noteTargets, taskTargets } = await query(
      `query Links($id:UUID!){
      noteTargets(first:2,filter:{targetPersonId:{eq:$id}}){edges{node{id noteId targetPersonId}}}
      taskTargets(first:2,filter:{targetPersonId:{eq:$id}}){edges{node{id taskId targetPersonId}}}
    }`,
      { id: person.id },
    );
    const link = only(noteTargets);
    const target = only(taskTargets);
    assert.equal(target.targetPersonId, person.id);
    const { notes, tasks } = await query(
      `query Assigned($note:UUID!,$task:UUID!){
      notes(first:1,filter:{id:{eq:$note}}){edges{node{id title createdAt bodyV2{blocknote}}}}
      tasks(first:1,filter:{id:{eq:$task}}){edges{node{id title status assigneeId}}}
    }`,
      { note: link.noteId, task: target.taskId },
    );
    const note = only(notes);
    const task = only(tasks);
    assert.equal(task.assigneeId, member.id);
    assert.equal(task.status, 'TODO');
    assert.equal(noteMetadata(note)?.channel, 'email');
    const details = JSON.parse(note.bodyV2.blocknote).map((block) => block.content[0].text);
    assert.ok(details.includes('email — ' + email));
    const route = campaigns[campaign];
    if (route) {
      assert.ok(task.title.includes(campaign));
      for (const [key, value] of Object.entries({
        campaign,
        source: route.source,
        page: route.path,
        variant: route.variant,
        promo_code: route.promo,
      })) {
        if (value) assert.ok(details.includes(key + ' — ' + value), key);
      }
    }
    if (process.argv.includes('--local-inbox') && process.argv.includes('--rest')) {
      const ref = receipt.slice(0, 13);
      assert.ok(task.title.endsWith(' · ' + ref));
      mailpit('--verify', JSON.stringify({ campaign, ref }));
    } else if (process.argv.includes('--local-inbox')) {
      execFileSync('python3', ['tests/local-inbox.py'], {
        input: JSON.stringify({ campaign, email, noteId: note.id }),
        timeout: 20000,
      });
    }
    return { people: person, notes: note, noteTargets: link };
  }
  return { settings, transport, identity, readBack };
}
