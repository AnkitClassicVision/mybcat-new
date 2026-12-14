import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync as read} from 'node:fs';
import {parseInquiry,saveInquiry,twentyTransport} from '../../src/utils/contact-intake.mjs';
import {ticket,verify,appointment,confirmed} from '../../src/utils/calendar-confirmation.mjs';
import {contactHandler} from '../../api/forms/contact.mjs';
import {report,noteMetadata} from '../../scripts/website-funnel.mjs';
import {hub,episode,slug} from '../../src/data/podcast/show.mjs';
const key=randomUUID();
const input={requestKey:randomUUID(),fields:{firstname:'Test',email:'office@example.org'},interest:'training',
  source:{first_touch:{channel:'organic_search',landing_path:'/blog/recall/',date:'2026-01-01'}},episode:97};
const clean=parseInquiry(input);
function crm(){
  const state={person:null,note:null,target:null,fail:false,writes:0};
  const query=async(q,v)=>{
    const result=(name,node)=>({[name]:{edges:node?[{node}]:[]}});
    if(q.includes('FindContact'))return result('people',state.person);
    if(q.includes('InquiryNote'))return result('notes',state.note);
    if(q.includes('Receipt'))return result('noteTargets',state.target);
    if(q.includes('NewContact')){state.writes++;return {createPerson:state.person=v.data}}
    if(q.includes('mutation Inquiry')){state.writes++;return {createNote:state.note=v.data}}
    if(q.includes('mutation Link')){
      if(state.fail)throw Error('lost connection');
      state.writes++;return {createNoteTarget:state.target=v.data};
    }
    throw Error('unexpected operation');
  };
  return {state,query};
}
test('server validation, privacy and bounded campaign fields',()=>{
  assert.equal(parseInquiry({...input,fields:{firstname:'Test',email:'bad'}}),null);
  assert.equal(parseInquiry({...input,requestKey:'bad'}),null);
  assert.equal(parseInquiry({...input,fields:{...input.fields,message:'x'.repeat(2001)}}),null);
  assert.equal(parseInquiry({...input,interest:'__proto__',workflow:'private'}).interest,'general');
  assert.equal(clean.source.first_touch.channel,'organic_search');
  assert.equal(parseInquiry({...input,source:null}).source.first_touch,null);
});
test('partial write retries without a duplicate, with verified link and no PII in response',async()=>{
  const {query,state}=crm();state.fail=true;
  await assert.rejects(saveInquiry(clean,key,query));
  assert.equal(state.writes,2);state.fail=false;
  const receipt=await saveInquiry(clean,key,query);
  assert.equal(receipt.status,'saved');assert.equal(receipt.requestKey,input.requestKey);
  assert.equal(JSON.stringify(receipt).includes(input.fields.email),false);
  assert.deepEqual(await saveInquiry(clean,key,query),receipt);assert.equal(state.writes,3);
  assert.equal(noteMetadata(state.note).channel,'organic_search');
  state.target.targetPersonId=randomUUID();
  await assert.rejects(saveInquiry(clean,key,query));
});
test('reject an upstream GraphQL error even at HTTP 200',async()=>{
  const q=twentyTransport({TWENTY_GRAPHQL_URL:'https://crm.example.org/graphql',TWENTY_API_KEY:'fixture',CONTACT_ID_SECRET:key},null,
    async()=>({ok:true,json:async()=>({data:{},errors:[{}]})}));
  await assert.rejects(saveInquiry(clean,key,q));
});
test('origin, payload, missing config, real request shape and response',async()=>{
  const env={},headers={origin:'https://mybcat.com',host:'mybcat.com','content-type':'application/json'};
  const {query}=crm();
  const handler=contactHandler(env,async(url,init)=>{
    const o=JSON.parse(init.body);return {ok:true,json:async()=>({data:await query(o.query,o.variables)})};
  });
  const run=(req={})=>handler({method:'POST',headers,body:input,...req},
    {setHeader(){},status(code){return {json:body=>({code,body})}}});
  assert.equal((await run({method:'GET'})).code,405);
  assert.equal((await run({headers:{...headers,origin:'https://example.org'}})).code,403);
  assert.equal((await run({body:{}})).code,400);
  assert.equal((await run()).code,503);
  Object.assign(env,{CONTACT_SINK:'twenty',CONTACT_ID_SECRET:key,TWENTY_GRAPHQL_URL:'https://crm.example.org/graphql',TWENTY_API_KEY:'fixture'});
  const r=await run();assert.equal(r.code,200);assert.equal(r.body.status,'saved');assert.equal(r.body.ticket,undefined);
});
test('confirmation requires exact organizer, event, time, email and a valid fresh ticket',async()=>{
  const env={CONTACT_ID_SECRET:key,DISCOVERY_ORGANIZER:'host@example.org',DISCOVERY_TITLE:'Discovery',DISCOVERY_CALENDAR_ID:'sample'};
  const now=Date.now(),date=ms=>new Date(now+ms).toISOString();
  const value=ticket(input.fields.email,key,now-60000);
  const auth=verify(value,key,now);assert.ok(auth);assert.ok(!value.includes('@'));
  assert.equal(verify(value+'a',key,now),null);assert.equal(verify(value,key,now+900000),null);
  const e={id:'event',status:'confirmed',created:date(-5000),summary:'Discovery',organizer:{email:env.DISCOVERY_ORGANIZER},
    start:{dateTime:date(600000)},end:{dateTime:date(2400000)},attendees:[{email:input.fields.email}]};
  for(const change of [{status:'cancelled'},{created:date(-70000)},{summary:'Exam'},{organizer:{}},{attendees:[]},{attendees:[{email:'other@example.org'}]}]){
    assert.equal(appointment({...e,...change},env,auth,now),false);
  }
  const fetcher=async url=>({ok:true,json:async()=>typeof url==='string'?{access_token:'fixture'}:{items:[e]}});
  assert.match(await confirmed(auth,env,fetcher),/^[a-f0-9]{64}$/);
});
test('annual funnel rejects cancellations, duplicates, renewals, tests, mismatches and unsigned deals',()=>{
  const d='2026-07-12T12:00:00Z',r={inquiryId:'a',pointOfContactId:'p'},lead={id:'a',pointOfContactId:'p',channel:'organic_search',createdAt:'2026-01-10T12:00:00Z'};
  const win={...r,stage:'CUSTOMER',kind:'new',recurring:true,companyId:'co',opportunityId:'opp',signedAt:d,agreementId:'sig',annualCents:2400000};
  const meeting={...r,eventId:'m',start:d,updated:d,held:true,qualified:true,status:'confirmed'};
  const out=report({year:2026,inquiries:[lead,lead],meetings:[meeting,{...meeting,eventId:'other'},{...meeting,eventId:'other',status:'cancelled'}],
    contracts:[win,win,{...win,companyId:'b',kind:'renewal'},{...win,companyId:'c',test:true},{...win,companyId:'d',agreementId:null},
      {...win,companyId:'e',pointOfContactId:'other'}]});
  assert.equal(out.organicWins,1);assert.equal(out.remaining,41);assert.equal(out.byFirstTouch.unknown.newPractices,1);
  assert.deepEqual(out.byFirstTouch.organic_search,{inquiries:1,confirmed:1,heldQualified:1,newPractices:1,annualCents:2400000,unpriced:0});
});
test('publisher URLs, archive, unique pages, escaped text and no speculative audio downloads',()=>{
  const list=JSON.parse(read('src/data/podcast/catalog.json'));
  assert.equal(new Set(list.map(slug)).size,list.length);
  assert.ok(list.length>=122);assert.ok(list.filter(r=>r.transcript).length>=28);
  const archive=hub(list);
  for(const r of list){
    assert.match(r.audio,/^https:\/\/op3\.dev\/e\/media\.transistor\.fm\//);
    const page=episode(r,list);assert.ok(archive.body.includes(page.path));assert.ok(page.body.includes('preload="none"'));
    assert.equal(page.body.includes('/transcript.txt'),r.transcript);
  }
  assert.ok(!episode({...list[0],title:'<script>'},list).body.includes('<script>'));
});

test('optional follow-up repairs a partial assignment and leaves completed work alone', async () => {
  const { query, state } = crm();
  const assignee = randomUUID();
  let task, link;
  const withTasks = async (q, v) => {
    const edges = (node) => ({ edges: node ? [{ node }] : [] });
    if (q.includes('query FollowUp')) return { tasks: edges(task), taskTargets: edges(link) };
    if (q.includes('NewFollowUp')) {
      assert.equal(task, undefined);
      task = v.data;
      throw Error('lost after write');
    }
    if (q.includes('AssignPerson')) {
      assert.equal(link, undefined);
      link = v.data;
      return { createTaskTarget: link };
    }
    return query(q, v);
  };
  await assert.rejects(saveInquiry(clean, key, withTasks, 'invalid'));
  assert.equal(state.writes, 0);
  await assert.rejects(saveInquiry(clean, key, withTasks, assignee), /lost after write/);
  assert.equal(task.assigneeId, assignee);
  assert.ok(!task.title.includes(clean.contact.email));
  const saved = await saveInquiry(clean, key, withTasks, assignee);
  assert.equal(link.taskId, task.id);
  assert.equal(link.targetPersonId, state.person.id);
  task.status = 'DONE';
  task.assigneeId = randomUUID();
  assert.deepEqual(await saveInquiry(clean, key, withTasks, assignee), saved);
  assert.equal(task.status, 'DONE');
  assert.notEqual(task.assigneeId, assignee);
  assert.equal(state.writes, 3);
  link.targetPersonId = randomUUID();
  await assert.rejects(saveInquiry(clean, key, withTasks, assignee), /task link/);
});
