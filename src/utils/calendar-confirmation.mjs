import {Buffer} from 'node:buffer';
import {URL,URLSearchParams} from 'node:url';
import {createHmac,timingSafeEqual} from 'node:crypto';
const sign=(key,text)=>createHmac('sha256',key).update(text).digest('hex');
const address=(key,email)=>sign(key,'attendee:'+email.trim().toLowerCase());
const ttl=15*60*1000;
export const configured=env=>!!(env.DISCOVERY_CALENDAR_ID&&env.DISCOVERY_ORGANIZER&&env.DISCOVERY_TITLE&&
 env.CALENDAR_CLIENT_ID&&env.CALENDAR_CLIENT_SECRET&&env.CALENDAR_REFRESH_TOKEN&&env.CONTACT_ID_SECRET?.length>=32);

// The browser receives an expiring ticket, never a person's email or CRM ID.
export function ticket(email,key,now=Date.now()){
  const body=now+'.'+sign(key,'match:'+now+':'+address(key,email));
  return body+'.'+sign(key,'ticket:'+body);
}
export function verify(value,key,now=Date.now()){
  if(typeof value!=='string'||!/^\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(value))return null;
  const [stamp,match,signature]=value.split('.');
  const expected=sign(key,'ticket:'+stamp+'.'+match);
  if(!timingSafeEqual(Buffer.from(signature),Buffer.from(expected))||+stamp>now||now-(+stamp)>ttl)return null;
  return {issued:+stamp,match};
}
export function appointment(event,env,auth,now=Date.now()){
  const created=Date.parse(event.created),start=Date.parse(event.start?.dateTime);
  if(!event.id||event.status!=='confirmed'||event.organizer?.email?.toLowerCase()!==env.DISCOVERY_ORGANIZER.toLowerCase()||
    !(created>=auth.issued&&created<=now&&start>now)||event.attendeesOmitted||
    !(event.summary===env.DISCOVERY_TITLE||event.summary?.startsWith(env.DISCOVERY_TITLE+' ('))||
    Date.parse(event.end?.dateTime)-start!==1800000)return false;
  const key=env.CONTACT_ID_SECRET;
  return event.attendees?.some(a=>!a.organizer&&!a.resource&&!a.self&&a.email&&a.responseStatus!=='declined'&&
    sign(key,'match:'+auth.issued+':'+address(key,a.email))===auth.match)===true;
}
export async function confirmed(auth,env,fetcher=globalThis.fetch){
  const signal=globalThis.AbortSignal.timeout(7000);
  const token=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal,
    body:new URLSearchParams({client_id:env.CALENDAR_CLIENT_ID,client_secret:env.CALENDAR_CLIENT_SECRET,
      refresh_token:env.CALENDAR_REFRESH_TOKEN,grant_type:'refresh_token'})});
  if(!token.ok)throw Error('calendar');
  const access=(await token.json()).access_token;
  if(!access)throw Error('calendar');
  const url=new URL('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(env.DISCOVERY_CALENDAR_ID)+'/events');
  url.search=new URLSearchParams({updatedMin:new Date(auth.issued).toISOString(),timeMin:new Date().toISOString(),
    fields:'items(id,status,created,summary,organizer(email),attendeesOmitted,attendees(email,organizer,resource,self,responseStatus),start(dateTime),end(dateTime)),nextPageToken',
    showDeleted:'false',maxResults:'100',q:env.DISCOVERY_TITLE}).toString();
  for(let i=0;i<3;i++){
    const response=await fetcher(url,{headers:{Authorization:'Bearer '+access},signal,redirect:'error',cache:'no-store'});
    if(!response.ok)throw Error('calendar');
    const data=await response.json();
    const event=data.items?.find(item=>appointment(item,env,auth));
    if(event)return sign(env.CONTACT_ID_SECRET,'event:'+event.id);
    if(!data.nextPageToken)break;
    url.searchParams.set('pageToken',data.nextPageToken);
  }
  return null;
}
