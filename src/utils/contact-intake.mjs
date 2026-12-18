import {URL} from 'node:url';
import {createHash, createHmac} from 'node:crypto';
import {normalizeTouch} from './attribution.mjs';
import {isInquiryPreview, sampleAddress, withPreviewOrigin} from './preview-origin.mjs';

export const interests = {
  general:'General inquiry',operations:'Managed operations',shared:'Shared operations',
  training:'AI training',implementation:'AI implementation',consulting:'AI consulting',
  review:'Call review',ai:'AI receptionist',live:'Phone coverage',hybrid:'Hybrid coverage',
  recall:'Recall',optical:'Optical'
};
const workflows=['coverage','calls','recall','optical','benefits','billing','inventory','manager','other'];
const limits={firstname:70,lastname:70,email:254,mobilephone:32,website:200,practice:120,
  number_of_locations:32,message:2000,frequency:32,teamSize:4};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseInquiry(raw, growthForm){
  if(!raw || typeof raw.requestKey!=='string'||!uuid.test(raw.requestKey)||raw.fax) return null;
  const contact={};
  const allowed = growthForm ? { ...limits, practice: 200, website: 300, firstname: 200, lastname: 200, city_state: 200 } : limits;
  for(const [key,limit] of Object.entries(allowed)){
    const v=raw.fields?.[key]??'';
    if(typeof v!=='string'||v.length>limit||[...v].some(c=>(c.charCodeAt(0)<32&&!'\n\r\t'.includes(c))||c.charCodeAt(0)===127))return null;
    if(v.trim())contact[key]=v.trim();
  }
  if(growthForm!=='optometry-analysis'&&(!contact.firstname||!contact.email))return null;
  if(contact.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email))return null;
  if(contact.mobilephone&&!/^\d{10,15}$/.test(contact.mobilephone.replace(/\D/g,'')))return null;
  if(contact.email)contact.email=contact.email.toLowerCase();
  const interest=typeof raw.interest==='string'&&Object.hasOwn(interests,raw.interest)?raw.interest:'general';
  const workflow=workflows.includes(raw.workflow)?raw.workflow:null;
  const source={first_touch:normalizeTouch(raw.source?.first_touch),last_touch:normalizeTouch(raw.source?.last_touch)};
  const episode=Number.isInteger(raw.episode)&&raw.episode>=0&&raw.episode<=99999?raw.episode:null;
  return {requestKey:raw.requestKey,contact,interest,workflow,source,episode};
}

// Opaque stable UUIDs make replays converge, including a retry after a timeout mid-write.
function id(secret,value){
  const h=createHmac('sha256',secret).update(value).digest('hex');
  return [h.slice(0,8),h.slice(8,12),'4'+h.slice(13,16),'8'+h.slice(17,20),h.slice(20,32)].join('-');
}
export function twentyTransport(env,signal,fetcher=globalThis.fetch){
  const qa = env.TWENTY_QA_REST_URL || env.TWENTY_QA_REST_KEY || env.TWENTY_QA_WORKSPACE_ID;
  const live = env.TWENTY_REST_URL || env.TWENTY_REST_KEY || env.TWENTY_WORKSPACE_ID;
  if (qa && live) throw Error('configuration');
  if (qa || live) return restStore(env, signal, fetcher, Boolean(qa));
  const url=new URL(env.TWENTY_GRAPHQL_URL);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/graphql'||
     !env.TWENTY_API_KEY||!env.CONTACT_ID_SECRET||env.CONTACT_ID_SECRET.length<32)throw Error('configuration');
  const headers={'content-type':'application/json',authorization:'Bearer '+env.TWENTY_API_KEY};
  if(env.TWENTY_CF_CLIENT_ID&&env.TWENTY_CF_CLIENT_SECRET){
    headers['CF-Access-Client-Id']=env.TWENTY_CF_CLIENT_ID;
    headers['CF-Access-Client-Secret']=env.TWENTY_CF_CLIENT_SECRET;
  }
  return async(query,variables)=>{
    const response=await fetcher(url,{method:'POST',headers,signal,redirect:'error',cache:'no-store',body:JSON.stringify({query,variables})});
    if(!response.ok)throw Error('receiver');
    const result=await response.json();
    if(result.errors?.length||!result.data)throw Error('receiver');
    return result.data;
  };
}
const personQuery='query FindContact($email:String!){people(first:2,filter:{emails:{primaryEmail:{eq:$email}}}){edges{node{id emails{primaryEmail}}}}}';
const lookup='query Receipt($id:UUID!){noteTargets(first:1,filter:{id:{eq:$id}}){edges{node{id noteId targetPersonId createdAt}}}}';
const notes='query InquiryNote($id:UUID!){notes(first:1,filter:{id:{eq:$id}}){edges{node{id}}}}';
// Keep the existing GraphQL transport (also used by the independent local checks).
// Both stores implement the same operations and use the same replay keys below.
function graphStore(query) {
  const first = (result) => result.edges[0]?.node;
  return {
    people: async (email) => (await query(personQuery, { email })).people.edges.map(({ node }) => node),
    createPerson: async (data) =>
      (await query('mutation NewContact($data:PersonCreateInput!){createPerson(data:$data){id}}', { data })).createPerson,
    noteTarget: async (id) => first((await query(lookup, { id })).noteTargets),
    note: async (id) => first((await query(notes, { id })).notes),
    createNote: async (data) =>
      (await query('mutation Inquiry($data:NoteCreateInput!){createNote(data:$data){id}}', { data })).createNote,
    linkNote: async (data) =>
      (await query('mutation Link($data:NoteTargetCreateInput!){createNoteTarget(data:$data){id}}', { data })).createNoteTarget,
    async followUp(task, link) {
      const result = await query(`query FollowUp($task:UUID!,$link:UUID!){
        tasks(first:1,filter:{id:{eq:$task}}){edges{node{id}}}
        taskTargets(first:1,filter:{id:{eq:$link}}){edges{node{id taskId targetPersonId}}}
      }`, { task, link });
      return { task: first(result.tasks), link: first(result.taskTargets) };
    },
    createTask: async (data) =>
      (await query('mutation NewFollowUp($data:TaskCreateInput!){createTask(data:$data){id assigneeId}}', { data })).createTask,
    linkTask: async (data) =>
      (await query('mutation AssignPerson($data:TaskTargetCreateInput!){createTaskTarget(data:$data){id}}', { data })).createTaskTarget,
  };
}

// Pin the sales workspace independently of deployment variables. A DNS alias
// or a copied workspace setting must not turn the sales account into QA.
export const salesRestUrl = 'https://crm.mybcat.com/rest';
export function isSalesWorkspace(value) {
  return typeof value === 'string' && uuid.test(value) &&
    createHash('sha256').update(value.toLowerCase()).digest('hex') ===
      'd7e5babdf65b5b985dfcad1de7e4a2dc538ddbae0db134a48dc9f31ffe3f73fe';
}

export function isQaRestUrl(base) {
  return typeof base === 'string' && base !== salesRestUrl &&
    /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.mybcat\.com\/rest$/.test(base);
}

// A short-lived proxy can run on the test operator's machine. Its grant is
// bound to one host and workspace. Never send a Twenty API key to that host.
function temporaryWriter(env) {
  const { TWENTY_QA_REST_URL: base, TWENTY_QA_WORKSPACE_ID: workspace, TWENTY_QA_REST_KEY: key } = env;
  if (!isInquiryPreview(env) || !uuid.test(workspace) || isSalesWorkspace(workspace) ||
      env.MAIL_SINK !== 'workflow' || !uuid.test(env.TWENTY_FOLLOWUP_ASSIGNEE_ID) ||
      !/^https:\/\/[a-z0-9-]{4,63}\.trycloudflare\.com\/rest$/.test(base)) return false;
  const { CONTACT_TEST_ORIGIN: pinned } = withPreviewOrigin(
    { ...env, CONTACT_TEST_ORIGIN: undefined }, env.CONTACT_TEST_ORIGIN,
  );
  if (!pinned || pinned !== env.CONTACT_TEST_ORIGIN) return false;
  const grant = /^pr182\.([0-9]{13})\.([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(key);
  if (!grant) return false;
  const remaining = Number(grant[1]) - Date.now();
  return remaining > 0 && remaining <= 3 * 3600000 &&
    createHash('sha256').update([base, workspace, grant[1], grant[3]].join('|')).digest('hex') === grant[2];
}

// Separate credentials for each deployment. All reads and writes stay on the
// verified endpoint, including retries after an uncertain upstream result.
function restStore(env, signal, fetcher, qa) {
  const base = qa ? env.TWENTY_QA_REST_URL : env.TWENTY_REST_URL;
  const workspace = qa ? env.TWENTY_QA_WORKSPACE_ID : env.TWENTY_WORKSPACE_ID;
  const key = qa ? env.TWENTY_QA_REST_KEY : env.TWENTY_REST_KEY;
  const temporary = typeof key === 'string' && key.startsWith('pr182.');
  const allowed = temporary ? qa && temporaryWriter(env) :
    qa ? (base === 'https://crm.example.org/rest' || isQaRestUrl(base)) && !isSalesWorkspace(workspace) :
    base === salesRestUrl;
  if (!allowed || env.VERCEL_ENV !== (qa ? 'preview' : 'production') ||
      env.TWENTY_GRAPHQL_URL || env.TWENTY_API_KEY ||
      !uuid.test(workspace) || !key || !(env.CONTACT_ID_SECRET?.length >= 32))
    throw Error('configuration');
  const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
  let verified = false;
  async function request(path, data, creating = false) {
    if (!verified && path !== 'metadata/objects?limit=200') throw Error('workspace');
    const response = await fetcher(new URL(base + '/' + path), {
      method: data ? 'POST' : 'GET', headers, signal, redirect: 'error', cache: 'no-store',
      body: data ? JSON.stringify(data) : undefined,
    });
    // Twenty can report a duplicate insert as 400 or 409. Neither proves a save.
    if (creating && (response.status === 400 || response.status === 409)) return null;
    if (!response.ok) throw Error('receiver');
    const result = await response.json();
    if (!result.data || result.errors?.length) throw Error('receiver');
    return result;
  }
  async function find(collection, field, value) {
    const filter = encodeURIComponent(field + '[eq]:"' + value + '"');
    const result = await request(collection + '?depth=0&limit=2&filter=' + filter);
    const rows = result.data[collection];
    if (!Array.isArray(rows) || result.totalCount !== rows.length || result.pageInfo?.hasNextPage !== false ||
        rows.length > 1 || (rows.length && !uuid.test(rows[0]?.id))) throw Error('ambiguous');
    return rows;
  }
  const one = async (collection, id) => (await find(collection, 'id', id))[0];
  const create = (collection, operation) => async (data) => {
    const result = await request(collection, data, true);
    if (result) return result.data[operation];
    // Reconcile only the exact deterministic insert. Reuse the body-only
    // email lookup and the normal receipt, assignment and link checks below.
    const email = data.emails?.primaryEmail;
    const row = collection === 'people' ? (await store.people(email))[0] : await one(collection, data.id);
    if (row?.id !== data.id || (email && row.emails?.primaryEmail?.toLowerCase() !== email))
      throw Error('conflict');
    return { id: row.id, assigneeId: row.assigneeId, existing: true };
  };
  const store = {
    async verifyWorkspace() {
      const { data } = await request('metadata/objects?limit=200');
      const objects = Array.isArray(data) ? data : data.objects;
      const required = ['people', 'notes', 'noteTargets'];
      if (env.TWENTY_FOLLOWUP_ASSIGNEE_ID) required.push('tasks', 'taskTargets');
      if (!Array.isArray(objects) || !objects.every((o) => o.workspaceId === workspace) ||
          !required.every((name) => objects.some((o) => o.namePlural === name && o.isActive !== false)))
        throw Error('workspace');
      const person = objects.find((o) => o.namePlural === 'people');
      // Twenty's duplicates endpoint takes the match in a JSON body. Do not create
      // a contact if primary-email matching is disabled or the result is partial.
      const matchEmail = person.duplicateCriteria?.some((c) =>
        Array.isArray(c) && c.length === 1 && c[0] === 'emailsPrimaryEmail');
      if (!qa && !matchEmail) throw Error('workspace');
      verified = true;
      return matchEmail;
    },
    async people(email) {
      // Never put visitor data or user-controlled filter syntax in a REST query string.
      if (qa && !sampleAddress.test(email)) throw Error('identity');
      const matchEmail = await store.verifyWorkspace();
      if (!matchEmail) return find('people', 'emails.primaryEmail', email); // Reserved QA fixtures only.
      const duplicates = await request('people/duplicates?depth=0&fields=id,emails', {
        data: [{ emails: { primaryEmail: email } }],
      });
      if (!Array.isArray(duplicates.data) || duplicates.data.length !== 1) throw Error('ambiguous');
      const [result] = duplicates.data;
      const rows = result?.personDuplicates;
      if (!Array.isArray(rows) || rows.length > 1 ||
          result.totalCount !== rows.length || result.pageInfo?.hasNextPage !== false)
        throw Error('ambiguous');
      return rows;
    },
    createPerson: create('people', 'createPerson'),
    noteTarget: (id) => one('noteTargets', id),
    note: (id) => one('notes', id),
    createNote: create('notes', 'createNote'),
    linkNote: create('noteTargets', 'createNoteTarget'),
    async followUp(taskId, linkId) {
      const [task, link] = await Promise.all([one('tasks', taskId), one('taskTargets', linkId)]);
      return { task, link };
    },
    createTask: create('tasks', 'createTask'),
    task: (id) => one('tasks', id),
    linkTask: create('taskTargets', 'createTaskTarget'),
  };
  return store;
}

export async function saveInquiry(input,secret,transport,assigneeId,options={}){
  if((assigneeId && !uuid.test(assigneeId)) || (options.notify && !assigneeId))throw Error('configuration');
  const store = typeof transport === 'function' ? graphStore(transport) : transport;
  const {contact,requestKey,interest,workflow,source,episode}=input;
  const token=requestKey+JSON.stringify({contact,interest,workflow});
  const noteId=id(secret,'note:'+token),targetId=id(secret,'target:'+token);
  const publicId=id(secret,'public:'+targetId);
  const body = () => {
    const meta=JSON.stringify({version:1,interest,workflow,source,episode});
    const lines=[...Object.entries(contact).map(([k,v])=>k+' — '+v),'MyBCAT source '+meta];
    const blocknote=JSON.stringify(lines.map((text,i)=>({id:id(secret,noteId+':'+i),type:'paragraph',
      props:{},content:[{type:'text',text,styles:{}}],children:[]})));
    return { blocknote };
  };
  // The analysis form accepts a practice and website alone. Assign a standalone
  // task rather than inventing an email address or matching a person by name.
  if (contact.campaign === 'optometry-analysis' && !contact.email) {
    if (!assigneeId || !store.verifyWorkspace) throw Error('configuration');
    await store.verifyWorkspace();
    const taskId = id(secret, 'practice-plan:' + noteId);
    const title = 'Website follow-up · optometry-analysis · ' + publicId.slice(0, 13);
    const prior = await store.task(taskId);
    if (prior && prior.id !== taskId) throw Error('task');
    if (!prior) {
      const task = await store.createTask({ id: taskId, title, assigneeId, bodyV2: body() });
      const saved = await store.task(taskId);
      if (task.id !== taskId || saved?.id !== taskId || saved.assigneeId !== assigneeId || saved.title !== title)
        throw Error('assignment');
      if (!task.existing && saved.status === 'TODO' && options.notify) await options.notify(publicId);
    }
    return { status: 'saved', requestKey, receipt: publicId };
  }
  const contacts=await store.people(contact.email);
  if(contacts.length>1)throw Error('ambiguous');
  let person=contacts[0];
  if(person){
    if(person.emails?.primaryEmail?.toLowerCase()!==contact.email||!uuid.test(person.id))throw Error('identity');
  }else{
    const personId=id(secret,'person:'+contact.email);
    person=await store.createPerson({
      id: personId,
      ...(contact.firstname && { name: { firstName: contact.firstname, lastName: contact.lastname || '' } }),
      emails: { primaryEmail: contact.email },
    });
    if(person?.id!==personId)throw Error('person');
  }
  const receipt=async()=>{
    const edge=await store.noteTarget(targetId);
    if(!edge)return false;
    if(edge.id!==targetId||edge.noteId!==noteId||edge.targetPersonId!==person.id)throw Error('mismatch');
    options.linked?.(edge.createdAt);
    return true;
  };
  if(!await receipt()){
    const existing=await store.note(noteId);
    if(!existing){
      // Only plain text blocks. Form content cannot insert links, mentions or tracking markup.
      const result=await store.createNote({id:noteId,title:'Website inquiry · '+interests[interest],bodyV2:body()});
      if(result?.id!==noteId)throw Error('note');
    }else if(existing.id!==noteId)throw Error('note');
    const result=await store.linkNote({id:targetId,noteId,targetPersonId:person.id});
    if(result?.id!==targetId||!await receipt())throw Error('receipt');
  }
  if (assigneeId) {
    const label = contact.campaign || interests[interest];
    const assigned = await ensureFollowUp({
      secret, noteId, personId: person.id, assigneeId,
      label: label + ' · ' + publicId.slice(0, 13),
    }, store);
    // The unique task link is the durable send claim. A retry or concurrent
    // loser must never re-send, including after an ambiguous provider response.
    if (assigned && options.notify) await options.notify(publicId);
  }
  return {status:'saved',requestKey,receipt:publicId};
}

// Optional for workspaces that do not already route new notes to sales.
// Keep task IDs tied to the inquiry so retries repair an incomplete link and
// never overwrite an agent's edits, reassignment or completion.
async function ensureFollowUp({ secret, noteId, personId, assigneeId, label }, store) {
  const taskId = id(secret, 'follow-up:' + noteId);
  const linkId = id(secret, 'follow-up-link:' + noteId);
  const read = () => store.followUp(taskId, linkId);
  function linked({ task, link }) {
    if (task && task.id !== taskId) throw Error('task');
    if (!link) return false;
    if (!task || link.id !== linkId || link.taskId !== taskId || link.targetPersonId !== personId)
      throw Error('task link');
    return true;
  }
  const existing = await read();
  if (linked(existing)) return false;
  if (!existing.task) {
    const task = await store.createTask({ id: taskId, title: 'Website follow-up · ' + label, assigneeId });
    if (task?.id !== taskId || task.assigneeId !== assigneeId)
      throw Error('assignment');
  }
  const link = await store.linkTask({ id: linkId, taskId, targetPersonId: personId });
  if (link?.id !== linkId) throw Error('follow-up');
  const saved = await read();
  if (!linked(saved)) throw Error('follow-up');
  return !link.existing && saved.task.assigneeId === assigneeId && saved.task.status === 'TODO';
}
