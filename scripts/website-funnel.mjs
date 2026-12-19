// Offline reconciliation. Supply minimized rows via stdin inside the trusted reporting environment.
// Only aggregate counts leave the process. Nothing reads a public browser conversion as a contract.
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {CHANNELS} from '../src/utils/attribution.mjs';

function time(s){
  return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(s)?Date.parse(s):NaN;
}
// The sales fields are independent. A migrated deal can be marked both
// NEW_BUSINESS and EXISTING_CLIENT. None of these labels proves a signature.
function priorCustomer(r) {
  return r.existingClient || r.onboardingStatus === 'EXISTING_CLIENT' ||
    ['renewal', 'upsell', 'expansion', 'win_back'].includes(r.kind) ||
    ['UPSELL_EXPANSION', 'WIN_BACK'].includes(r.bcatOpportunityType) ||
    ['RENEWAL', 'UPSELL', 'EXPANSION'].includes(r.upsellOrNewDeal);
}
function excludesNewPractice(r) {
  return priorCustomer(r) || r.kind !== 'new' || r.bcatOpportunityType === 'ACQUISITION' ||
    r.bcatDiscoveryOutcome === 'CLOSED_LOST' || r.closedLostReason === 'DUPLICATE_TEST';
}
function isSetupFee(r) {
  return r.kind === 'setup' && r.recurring === false;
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
  const leads=new Map(),byContact=new Map(),events=new Map(),wins=new Map();
  for(const r of inquiries){
    if(!r.id||!Number.isFinite(time(r.createdAt))||r.test||!r.pointOfContactId)continue;
    if(leads.has(r.id))continue;
    const channel=CHANNELS.includes(r.channel)?r.channel:'unknown';
    leads.set(r.id,{...r,channel});
    const list = byContact.get(r.pointOfContactId) ?? [];
    list.push(leads.get(r.id));
    byContact.set(r.pointOfContactId, list);
    if(inYear(time(r.createdAt)))get(channel).inquiries++;
  }
  for(const m of meetings){
    if(!m.eventId||m.test)continue;
    const prior=events.get(m.eventId);
    const updated=time(m.updated);
    // A replay in a different order must not revive a cancelled appointment.
    // Google can return only a cancelled ID. Without a timestamp there is
    // no way to establish that a confirmation is newer than the deletion.
    if(prior?.status==='cancelled'&&!Number.isFinite(time(prior.updated)))continue;
    if(m.status==='cancelled'&&!Number.isFinite(updated)){events.set(m.eventId,m);continue}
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
    const start = time(m.start);
    const booked = m.bookedAt == null ? start : time(m.bookedAt);
    const validTime = Number.isFinite(booked) && booked <= start;
    let channel = validTime ? channelFor(m, booked) : 'unknown';
    // For a closed tab or another device require a privately verified
    // attendee, an original creation time and exactly one eligible inquiry.
    // A contradictory explicit reference is never replaced by a guess.
    if (m.inquiryId == null && m.matchVerified === true && m.bookedAt != null && validTime) {
      const matches = (byContact.get(m.pointOfContactId) || []).filter(r => time(r.createdAt) <= booked);
      if (matches.length === 1) channel = matches[0].channel;
    }
    const b=get(channel);b.confirmed++;
    if(m.held===true&&m.qualified===true)b.heldQualified++;
  }
  // Require signed evidence, even if the CRM already says CUSTOMER. All history prevents renewals
  // and earlier customers from counting toward the 42 new practices in this year.
  for (const r of contracts) {
    if (!r.companyId || r.test || r.stage !== 'CUSTOMER' || r.deletedAt) continue;
    const at = /(?:Z|[+-]\d\d:\d\d)$/i.test(r.signedAt) ? time(r.signedAt) : NaN;
    const signed = Number.isFinite(at) && typeof r.agreementId === 'string' && r.agreementId.trim();
    // An incomplete legacy customer record cannot earn a win. It still
    // prevents claiming a later sale as new if the ordering is uncertain.
    if (!signed && !priorCustomer(r)) continue;
    if (r.kind === 'setup' && r.recurring === false && !priorCustomer(r)) continue;
    const first = Number.isFinite(at) ? at : -Infinity;
    const prior = wins.get(r.companyId);
    if (!prior || first < prior.at) wins.set(r.companyId, { at: first, rows: [r] });
    else if (first === prior.at) prior.rows.push(r);
  }
  for (const { at, rows } of wins.values()) {
    // A setup fee can accompany the first contract. Ignore that fee when
    // checking the other rows at the same signature time, but never ignore
    // an equally dated renewal or an existing client.
    const substantive = rows.filter(r => !isSetupFee(r));
    if (!inYear(at) || !substantive.length || substantive.some(excludesNewPractice)) continue;
    const eligible = substantive.filter(r => r.opportunityId && r.recurring === true);
    if (!eligible.length) continue;
    const channels = new Set(eligible.map(r => channelFor(r, at)));
    const b = get(channels.size === 1 ? channels.values().next().value : 'unknown');
    const amount = eligible[0].annualCents;
    b.newPractices++;
    if (Number.isSafeInteger(amount) && amount > 0 && eligible.every(r => r.annualCents === amount))
      b.annualCents += amount;
    else b.unpriced++;
  }
  const organic=get('organic_search');
  return {year,byFirstTouch:bins,organicWins:organic.newPractices,remaining:Math.max(0,42-organic.newPractices)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(report(JSON.parse(readFileSync(0,'utf8'))),null,2))}
  catch{console.error('Invalid minimized reporting input.');process.exitCode=1}
}
