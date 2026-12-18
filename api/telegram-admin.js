'use strict';
const {randomUUID}=require('node:crypto');
const {authorized,parseBody,headers,storage}=require('../lib/tracking');
const expectedBot='Sanchit_Algo_bot';
const webhookUrl='https://newsanchitcode.vercel.app/api/telegram-requests';
function makeHandler(env=process.env,fetcher=fetch,db=storage) {
  return async function(req,res) {
    headers(res);
    if (!['GET','POST'].includes(req.method)) return res.status(405).json({error:'method_not_allowed'});
    if (!authorized(req,env.TELEGRAM_SETUP_SECRET)) return res.status(401).json({error:'unauthorized'});
    if (!env.TELEGRAM_BOT_TOKEN) return res.status(503).json({error:'bot_token_not_configured'});
    const call=async(method,body={})=>{
      const response=await fetcher('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
      const data=await response.json();
      if (!response.ok || !data.ok) throw new Error('telegram_api_error_'+response.status);
      return data.result;
    };
    try {
      const me=await call('getMe');
      if (me.username!==expectedBot) return res.status(409).json({error:'unexpected_bot',username:me.username||null});
      const hook=await call('getWebhookInfo');
      if (req.method==='GET') {
        let origin=null;try {if(hook.url)origin=new URL(hook.url).origin;}catch{}
        const out={checked_at:new Date().toISOString(),bot:{id:me.id,username:me.username},webhook:{configured:Boolean(hook.url),origin,expected_endpoint:hook.url===webhookUrl,pending_update_count:hook.pending_update_count,allowed_updates:hook.allowed_updates||null,has_last_error:Boolean(hook.last_error_message),last_error_date:hook.last_error_date||null},configured_keys:['TELEGRAM_CHANNEL_ID','TELEGRAM_BOT_ID','TELEGRAM_WEBHOOK_SECRET','TELEGRAM_REPORT_SECRET','BLOB_STORE_ID','BLOB_READ_WRITE_TOKEN'].filter(k=>Boolean(env[k]))};
        if (!hook.url) {
          // No offset or allowed_updates: this does not acknowledge or change update subscriptions.
          const updates=await call('getUpdates',{timeout:0,limit:100});
          const candidates=new Map();
          for(const u of updates){const chat=u.chat_join_request?.chat||u.my_chat_member?.chat;if(chat&&['channel','supergroup'].includes(chat.type))candidates.set(String(chat.id),{id:chat.id,title:chat.title,type:chat.type});}
          out.channel_candidates=[...candidates.values()];
        }
        const channel=env.TELEGRAM_CHANNEL_ID||req.query?.channel_id;
        if(typeof channel==='string'&&/^-100\d+$/.test(channel)) {
          try {const chat=await call('getChat',{chat_id:channel});const member=await call('getChatMember',{chat_id:channel,user_id:me.id});out.channel={id:chat.id,title:chat.title,type:chat.type,bot_status:member.status,can_invite_users:Boolean(member.can_invite_users)};} catch {out.channel={id:channel,accessible:false};}
        }
        return res.status(200).json(out);
      }
      let body;try{body=parseBody(req);}catch{return res.status(400).json({error:'invalid_body'});}
      if(body.action==='storage_self_test') {
        const path='diagnostics/'+randomUUID()+'.json';
        const row={kind:'storage_test',created_at:new Date().toISOString()};
        await db.put(path,row);const read=await db.read(path);
        const {del}=await import('@vercel/blob');await del(path);
        return res.status(200).json({storage_verified:read.kind==='storage_test',test_data_removed:true});
      }
      if(body.action!=='connect_webhook')return res.status(400).json({error:'unsupported_action'});
      if(!env.TELEGRAM_CHANNEL_ID||String(me.id)!==env.TELEGRAM_BOT_ID||!env.TELEGRAM_TRACKING_START||!env.TELEGRAM_WEBHOOK_SECRET||env.TELEGRAM_WEBHOOK_SECRET.length<32)return res.status(503).json({error:'configuration_incomplete'});
      const member=await call('getChatMember',{chat_id:env.TELEGRAM_CHANNEL_ID,user_id:me.id});
      if(member.status!=='administrator'||!member.can_invite_users)return res.status(409).json({error:'invite_users_admin_permission_required'});
      if(hook.url&&hook.url!==webhookUrl)return res.status(409).json({error:'different_existing_webhook_preserved'});
      // Caller must explicitly POST. No mutation occurs from GET, builds or imports.
      await call('setWebhook',{url:webhookUrl,secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:['chat_join_request'],drop_pending_updates:false,max_connections:10});
      const after=await call('getWebhookInfo');
      return res.status(200).json({webhook_configured:after.url===webhookUrl,allowed_updates:after.allowed_updates,pending_update_count:after.pending_update_count,real_delivery_verified:false});
    } catch(error) {
      return res.status(502).json({error:'setup_check_failed',reason:/^telegram_api_error_\d+$/.test(error.message)?error.message:'upstream_or_storage_unavailable'});
    }
  };
}
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;
