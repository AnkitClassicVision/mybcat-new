// Offline reconciliation. Supply minimized rows via stdin inside the trusted reporting environment.
// Only aggregate counts leave the process. Nothing reads a public browser conversion as a contract.
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {CHANNELS} from '../src/utils/attribution.mjs';

function time(s){
  return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(s)?Date.parse(s):NaN;
}
export function noteMetadata(note){
  const blocks=JSON.parse(note.bodyV2.blocknote);
  const text=blocks.at(-1)?.content?.[0]?.text;
  if(!note.title?.startsWith('Website inquiry · ')||!text?.startsWith('MyBCAT source '))return null;
  const meta=JSON.parse(text.slice('MyBCAT source '.length));
  if(meta.version!==1)return null;
  return {id:note.id,createdAt:note.createdAt,channel:meta.source?.first_touch?.channel||'unknown',
    episode:meta.episode};
}
export function report({year,inquiries=[],meetings=[],contracts=[]}){
  if(!Number.isInteger(year)||year<2000||year>2100)throw Error('year required');
  const inYear=t=>Number.isFinite(t)&&Number(new Intl.DateTimeFormat('en-US',
    {year:'numeric',timeZone:'America/New_York'}).format(t))===year;
  const bins={},newBucket=()=>({inquiries:0,confirmed:0,heldQualified:0,newPractices:0,annualCents:0,unpriced:0});
  const get=channel=>bins[channel]??=newBucket();
  const leads=new Map(),events=new Map(),wins=new Map();
  for(const r of inquiries){
    if(!r.id||!Number.isFinite(time(r.createdAt))||r.test||!r.pointOfContactId)continue;
    if(leads.has(r.id))continue;
    const channel=CHANNELS.includes(r.channel)?r.channel:'unknown';
    leads.set(r.id,{...r,channel});
    if(inYear(time(r.createdAt)))get(channel).inquiries++;
  }
  for(const m of meetings){
    if(!m.eventId||m.test)continue;
    const prior=events.get(m.eventId);
    const updated=time(m.updated);
    // A replay in a different order must not revive a cancelled appointment.
    // A tombstone may contain no start time. Keep it to suppress older rows.
    if(!prior||updated>time(prior.updated)||
       (updated===time(prior.updated)&&m.status==='cancelled')||
       (!Number.isFinite(time(prior.updated))&&Number.isFinite(updated)))events.set(m.eventId,m);
  }
  const channelFor=(r,at)=>{
    const lead=leads.get(r.inquiryId);
    return lead&&lead.pointOfContactId===r.pointOfContactId&&time(lead.createdAt)<=at?lead.channel:'unknown';
  };
  for(const m of events.values()){
    if(m.status!=='confirmed'||!inYear(time(m.start)))continue;
    const b=get(channelFor(m,time(m.start)));b.confirmed++;
    if(m.held===true&&m.qualified===true)b.heldQualified++;
  }
  // Require signed evidence, even if the CRM already says CUSTOMER. All history prevents renewals
  // and earlier customers from counting toward the 42 new practices in this year.
  for(const r of contracts){
    if(!r.companyId||!r.opportunityId||r.test||r.stage!=='CUSTOMER'||r.deletedAt||
       r.existingClient||r.kind!=='new'||!r.recurring||!r.agreementId||!Number.isFinite(time(r.signedAt)))continue;
    const prior=wins.get(r.companyId);
    if(!prior||time(r.signedAt)<time(prior.signedAt))wins.set(r.companyId,r);
  }
  for(const r of wins.values()){
    if(!inYear(time(r.signedAt)))continue;
    const b=get(channelFor(r,time(r.signedAt)));
    b.newPractices++;
    if(Number.isSafeInteger(r.annualCents)&&r.annualCents>0)b.annualCents+=r.annualCents;
    else b.unpriced++;
  }
  const organic=get('organic_search');
  return {year,byFirstTouch:bins,organicWins:organic.newPractices,remaining:Math.max(0,42-organic.newPractices)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(report(JSON.parse(readFileSync(0,'utf8'))),null,2))}
  catch{console.error('Invalid minimized reporting input.');process.exitCode=1}
}
