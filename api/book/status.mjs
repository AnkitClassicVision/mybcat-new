import {configured,verify,confirmed} from '../../src/utils/calendar-confirmation.mjs';
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  const no=code=>res.status(code).json({confirmed:false});
  const origin=req.headers.origin;
  if(req.method!=='POST'||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')||
     !['https://mybcat.com','https://www.mybcat.com',process.env.CONTACT_TEST_ORIGIN].filter(Boolean).includes(origin)||
     origin!=='https://'+req.headers.host||!configured(process.env)||(process.env.CONTACT_SINK!=='twenty'&&!['bridge','twenty'].includes(process.env.CAMPAIGN_SINK))||
     (process.env.VERCEL_ENV==='preview'&&origin!==process.env.CONTACT_TEST_ORIGIN))return no(403);
  try{
    const auth=verify(req.body?.ticket,process.env.CONTACT_ID_SECRET);
    if(!auth)return no(403);
    const receipt=await confirmed(auth,process.env);
    if(!receipt)return no(200);
    return res.status(200).json({confirmed:true,receipt});
  }catch{return no(503)}
}
