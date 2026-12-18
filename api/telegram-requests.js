'use strict';
// Authenticated Telegram receipts only. Clicks are never counted as joins.
const {authorized,parseBody,headers,day,validDate,timezone,storage} = require('../lib/tracking');
function makeHandler(db = storage, env = process.env, now = () => new Date()) {
  return async function(req,res) {
    headers(res);
    if (!['GET','POST'].includes(req.method)) {res.setHeader('Allow','GET, POST');return res.status(405).json({error:'method_not_allowed'});}
    const report = req.method === 'GET';
    if (!authorized(req,report ? env.TELEGRAM_REPORT_SECRET : env.TELEGRAM_WEBHOOK_SECRET,report ? 'authorization' : 'x-telegram-bot-api-secret-token')) return res.status(401).json({error:'unauthorized'});
    if (!/^-100\d+$/.test(env.TELEGRAM_CHANNEL_ID || '') || !/^\d+$/.test(env.TELEGRAM_BOT_ID || '') || !validDate(env.TELEGRAM_TRACKING_START)) return res.status(503).json({error:'tracking_not_configured'});
    if (report) {
      const date = req.query?.date;
      if (!validDate(date) || date < env.TELEGRAM_TRACKING_START || date > day(now())) return res.status(400).json({error:'invalid_or_untracked_period'});
      try {
        const by_source = await db.count('telegram-requests/'+env.TELEGRAM_BOT_ID+'/'+date+'/');
        return res.status(200).json({date,timezone,reviewed_at:now().toISOString(),tracking_start:env.TELEGRAM_TRACKING_START,verified_join_requests:Object.values(by_source).reduce((a,b)=>a+b,0),by_source,partial:date===env.TELEGRAM_TRACKING_START || date===day(now()),note:'Received Telegram request updates only. Not approved memberships, unique people, or Meta ad attribution.'});
      } catch {return res.status(503).json({error:'storage_unavailable_or_report_incomplete'});}
    }
    let body;
    try {body=parseBody(req);} catch {return res.status(400).json({error:'invalid_or_oversized_body'});}
    if (!body || !Number.isSafeInteger(body.update_id) || body.update_id < 0) return res.status(400).json({error:'invalid_update'});
    const row = body.chat_join_request;
    if (!row || String(row.chat?.id) !== env.TELEGRAM_CHANNEL_ID) return res.status(200).json({ignored:true});
    if (!Number.isSafeInteger(row.date) || row.date<=0 || row.date>now().getTime()/1000+300) return res.status(400).json({error:'invalid_timestamp'});
    const date=day(new Date(row.date*1000));
    if (date<env.TELEGRAM_TRACKING_START) return res.status(200).json({ignored:true});
    const invite=row.invite_link?.invite_link;
    const source=typeof invite==='string' && /^https:\/\/t\.me\/\+[A-Za-z0-9_-]+$/.test(invite) && env.TELEGRAM_TRACKED_INVITE_URL ? (invite===env.TELEGRAM_TRACKED_INVITE_URL?'tracked':'other'):'unavailable';
    // Source is NOT part of the primary key: redelivery cannot add a second receipt.
    const path='telegram-requests/'+env.TELEGRAM_BOT_ID+'/'+date+'/'+body.update_id+'.json';
    try {await db.put(path,{date,source,kind:'join_request'});return res.status(200).json({recorded:true});}
    catch {return res.status(503).json({error:'storage_unavailable'});}
  };
}
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;
