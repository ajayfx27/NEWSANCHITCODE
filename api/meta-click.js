// Records a real, consented website CTA click, NOT a Telegram join or Lead.
const PIXEL = '3116457702079422';
const cookiePattern = /^fb\.\d+\.\d{10,15}\.[A-Za-z0-9_-]{1,300}$/;
const eventPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if (req.method !== 'POST') {res.setHeader('Allow','POST');return res.status(405).json({error:'method_not_allowed'});}
  const allowed = new Set(['https://newsanchitcode.vercel.app']);
  for (const host of [process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL]) if(host)allowed.add('https://'+host);
  const origin=req.headers.origin;
  // Reject cross-origin and non-browser requests; this is not a replacement for rate limiting.
  if(!allowed.has(origin)||req.headers['sec-fetch-site']!=='same-origin')return res.status(403).json({error:'origin_rejected'});
  if(!String(req.headers['content-type']||'').startsWith('application/json'))return res.status(415).json({error:'content_type'});
  let body=req.body;
  if(typeof body==='string'){if(body.length>2048)return res.status(413).end();try{body=JSON.parse(body);}catch{return res.status(400).end();}}
  if(!body||typeof body!=='object'||JSON.stringify(body).length>2048||typeof body.eventId!=='string'||!eventPattern.test(body.eventId))return res.status(400).json({error:'invalid_event'});
  const token=process.env.META_CAPI_ACCESS_TOKEN;
  if(!token)return res.status(503).json({error:'capi_not_configured'});
  const ua=req.headers['user-agent'];
  if(typeof ua!=='string'||!ua||ua.length>1024)return res.status(400).json({error:'missing_user_agent'});
  const user_data={client_user_agent:ua};
  for(const key of ['fbp','fbc'])if(typeof body[key]==='string'&&cookiePattern.test(body[key]))user_data[key]=body[key];
  if(!user_data.fbp&&!user_data.fbc)return res.status(422).json({error:'matching_id_unavailable'});
  const event={event_name:'TelegramClick',event_time:Math.floor(Date.now()/1000),event_id:body.eventId,action_source:'website',event_source_url:origin+'/',user_data};
  const payload={data:[event]};
  if(process.env.VERCEL_ENV!=='production'&&process.env.META_TEST_EVENT_CODE)payload.test_event_code=process.env.META_TEST_EVENT_CODE;
  const version=process.env.META_GRAPH_API_VERSION||'v25.0';
  if(!/^v\d+\.\d+$/.test(version))return res.status(503).json({error:'invalid_api_version'});
  try{
    const response=await fetch('https://graph.facebook.com/'+version+'/'+PIXEL+'/events',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(7000)});
    const result=await response.json();
    if(!response.ok||result.events_received!==1){
      const info=process.env.VERCEL_ENV!=='production' ? {meta_status:response.status,meta_code:typeof result.error?.code==='number'?result.error.code:null,meta_subcode:typeof result.error?.error_subcode==='number'?result.error.error_subcode:null,events_received:typeof result.events_received==='number'?result.events_received:null} : {};
      return res.status(502).json({error:'meta_event_not_accepted',...info});
    }
    return res.status(200).json({received:true});
  }catch{return res.status(502).json({error:'meta_unreachable'});}
};
