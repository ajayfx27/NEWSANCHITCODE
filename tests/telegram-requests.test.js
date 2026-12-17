const test=require('node:test'), assert=require('node:assert/strict');
const {makeHandler}=require('../api/telegram-requests');
const secret='a'.repeat(32), report='b'.repeat(32);
const env={TELEGRAM_WEBHOOK_SECRET:secret,TELEGRAM_REPORT_SECRET:report,TELEGRAM_CHANNEL_ID:'-100123',TELEGRAM_BOT_ID:'123',TELEGRAM_TRACKING_START:'2026-01-01',TELEGRAM_TRACKED_INVITE_URL:'https://t.me/+fixture'};
const records=new Map();
const storage={put:async(k,v)=>records.set(k,v),count:async(p)=>{const x={tracked:0,other:0,unavailable:0}; for(const k of records.keys())if(k.startsWith(p))x[k.slice(p.length).split('/')[0]]++;return x;}};
const handler=makeHandler(storage,env);
const request=(id,link,chat=-100123)=>({update_id:id,chat_join_request:{chat:{id:chat},date:Math.floor(new Date('2026-01-02T10:00:00Z').getTime()/1000),invite_link:{invite_link:link},from:{id:42,first_name:'Fixture'}}});
async function run(method,body,headers,query){const out={};const res={setHeader(){},status(code){out.status=code;return this},json(value){out.body=value;return this}};await handler({method,headers,body,query},res);return out;}
test('auth, deduplication, source isolation, no personal data, reporting',async()=>{
 const good={'x-telegram-bot-api-secret-token':secret};
 assert.equal((await run('POST',request(1,'https://t.me/+fixture'),{})).status,401);
 assert.equal((await run('POST',request(1,'https://t.me/+fixture'),good)).status,200);
 await run('POST',request(1,'https://t.me/+fixture'),good);
 await run('POST',request(2,'https://t.me/+...'),good);
 await run('POST',request(3,'https://t.me/+other'),good);
 await run('POST',request(4,'https://t.me/+fixture',-100456),good);
 assert.equal(records.size,3);
 assert.ok([...records.values()].every(v=>!v.includes('Fixture')&&!v.includes('https://')));
 assert.equal((await run('GET',null,{}, {date:'2026-01-02'})).status,401);
 const r=await run('GET',null,{authorization:'Bearer '+report},{date:'2026-01-02'});
 assert.equal(r.status,200);assert.equal(r.body.verified_join_requests,3);assert.deepEqual(r.body.by_source,{tracked:1,other:1,unavailable:1});
});
