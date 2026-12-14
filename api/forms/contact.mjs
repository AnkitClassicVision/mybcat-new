import {configured,ticket} from '../../src/utils/calendar-confirmation.mjs';
import {parseInquiry,saveInquiry,twentyTransport} from '../../src/utils/contact-intake.mjs';

// This route has one writer. Never fan out to both the old bridge and the CRM.
export function contactHandler(env,fetcher=fetch){
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const fail=code=>res.status(code).json({status:code===400?'invalid':'unconfirmed'});
    if(req.method!=='POST'){res.setHeader('Allow','POST');return fail(405)}
    const origin=req.headers.origin;
    if(!['https://mybcat.com','https://www.mybcat.com',env.CONTACT_TEST_ORIGIN].filter(Boolean).includes(origin)||
        origin!=='https://'+req.headers.host)return fail(403);
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return fail(415);
    let input;
    try{
      const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);
      if(Buffer.byteLength(raw)>16384)return fail(413);
      input=parseInquiry(JSON.parse(raw));
    }catch{return fail(400)}
    if(!input)return fail(400);
    if(env.CONTACT_SINK!=='twenty'||(env.VERCEL_ENV==='preview'&&origin!==env.CONTACT_TEST_ORIGIN))return fail(503);
    try{
      const query=twentyTransport(env,AbortSignal.timeout(8500),fetcher);
      const result=await saveInquiry(input,env.CONTACT_ID_SECRET,query);
      if(configured(env)&&input.source.first_touch) result.ticket=ticket(input.contact.email,env.CONTACT_ID_SECRET);
      return res.status(200).json(result);
    }catch{return fail(503)}
  };
}
export default contactHandler(process.env);
