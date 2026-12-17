// Telegram request receipts. Never uses a website click as a join.
const { timingSafeEqual } = require('node:crypto');
const tz = 'Asia/Kolkata';
const day = d => new Intl.DateTimeFormat('en-CA', {timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const equal = (a,b) => typeof a==='string' && typeof b==='string' && a.length===b.length && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
function makeHandler(storage, env=process.env) {
  return async function(req,res) {
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='POST' && req.method!=='GET') return res.status(405).json({error:'method_not_allowed'});
    const isReport = req.method==='GET';
    const secret = isReport ? env.TELEGRAM_REPORT_SECRET : env.TELEGRAM_WEBHOOK_SECRET;
    const presented = isReport ? req.headers.authorization : req.headers['x-telegram-bot-api-secret-token'];
    if(!secret || secret.length<32 || !env.TELEGRAM_CHANNEL_ID || !env.TELEGRAM_BOT_ID || !env.TELEGRAM_TRACKING_START) return res.status(503).json({error:'tracking_not_configured'});
    if(!equal(presented,isReport?'Bearer '+secret:secret)) return res.status(401).json({error:'unauthorized'});
    if(isReport) {
      const date = req.query?.date;
      if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<env.TELEGRAM_TRACKING_START||date>day(new Date())) return res.status(400).json({error:'invalid_or_untracked_period'});
      try {
        const rows = await storage.count('telegram-requests/'+env.TELEGRAM_BOT_ID+'/'+date+'/');
        return res.status(200).json({date,timezone:tz,tracking_start:env.TELEGRAM_TRACKING_START,verified_join_requests:rows.tracked+rows.other+rows.unavailable,by_source:rows,partial:date===env.TELEGRAM_TRACKING_START||date===day(new Date()),note:'Received request updates only; not approved joins, not unique people, not Meta ad attribution.'});
      } catch {return res.status(503).json({error:'storage_unavailable'});}
    }
    let body=req.body;
    if(typeof body==='string') {if(body.length>65536)return res.status(413).json({error:'too_large'});try{body=JSON.parse(body);}catch{return res.status(400).json({error:'invalid_json'});}}
    if(!body||!Number.isSafeInteger(body.update_id)||body.update_id<0)return res.status(400).json({error:'invalid_update'});
    const r=body.chat_join_request;
    if(!r||String(r.chat?.id)!==env.TELEGRAM_CHANNEL_ID) return res.status(200).json({ignored:true});
    if(!Number.isSafeInteger(r.date)||r.date<=0||r.date>Date.now()/1000+300)return res.status(400).json({error:'invalid_timestamp'});
    const date=day(new Date(r.date*1000));
    if(date<env.TELEGRAM_TRACKING_START)return res.status(200).json({ignored:true});
    const invite=r.invite_link?.invite_link;
    // Telegram masks links made by another administrator. Never infer a source from a masked ID.
    const source=typeof invite==='string' && /^https:\/\/t\.me\/\+[A-Za-z0-9_-]+$/.test(invite) && env.TELEGRAM_TRACKED_INVITE_URL ? (invite===env.TELEGRAM_TRACKED_INVITE_URL ? 'tracked':'other'):'unavailable';
    const path='telegram-requests/'+env.TELEGRAM_BOT_ID+'/'+date+'/'+source+'/'+body.update_id+'.json';
    try {
      await storage.put(path, JSON.stringify({date,source,kind:'join_request'}));
      return res.status(200).json({recorded:true});
    }catch{return res.status(503).json({error:'storage_unavailable'});}
  };
}
const storage = {
  async put(path,body) {
    const {put}=await import('@vercel/blob');
    await put(path,body,{access:'private',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'});
  },
  async count(prefix) {
    const {list}=await import('@vercel/blob');
    const result={tracked:0,other:0,unavailable:0};
    let cursor;
    do {
      const page=await list({prefix,cursor,limit:1000});
      for(const item of page.blobs) {
        const source=item.pathname.slice(prefix.length).split('/')[0];
        if(Object.hasOwn(result,source))result[source]++;
      }
      if(page.hasMore&&!page.cursor)throw new Error('incomplete_list');
      cursor=page.hasMore?page.cursor:undefined;
    }while(cursor);
    return result;
  }
};
module.exports=makeHandler(storage);
module.exports.makeHandler=makeHandler;
