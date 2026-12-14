// Deliberately limited to a disposable, loopback-only Twenty instance.
// No application or deployment credentials are read by this runner.
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { noteMetadata } from '../scripts/website-funnel.mjs';
import { twentyTransport } from '../src/utils/contact-intake.mjs';
import { campaigns } from '../src/utils/campaigns.mjs';

function only({ edges }) {
  assert.equal(edges.length, 1);
  return edges[0].node;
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

  async function readBack(email, campaign) {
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
    if (process.argv.includes('--local-inbox')) {
      execFileSync('python3', ['tests/local-inbox.py'], {
        input: JSON.stringify({ campaign, email, noteId: note.id }),
        timeout: 20000,
      });
    }
    return { people: person, notes: note, noteTargets: link };
  }
  return { settings, transport, identity, readBack };
}
