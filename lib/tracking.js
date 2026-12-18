'use strict';
const { timingSafeEqual } = require('node:crypto');
const timezone = 'Asia/Kolkata';
const day = d => new Intl.DateTimeFormat('en-CA', {timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const equal = (a,b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
function authorized(req, secret, header = 'authorization') {
  return typeof secret === 'string' && secret.length >= 32 && equal(req.headers[header],header === 'authorization' ? 'Bearer '+secret : secret);
}
function parseBody(req) {
  if (Number(req.headers['content-length'] || 0) > 65536) throw new Error('too_large');
  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  if (!raw || Buffer.byteLength(raw) > 65536) throw new Error('invalid_body');
  return JSON.parse(raw);
}
function headers(res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('X-Content-Type-Options','nosniff');
}
const storage = {
  async put(path, body) {
    const {put} = await import('@vercel/blob');
    return put(path,JSON.stringify(body),{access:'private',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json'});
  },
  async read(path) {
    const {get} = await import('@vercel/blob');
    const item = await get(path,{access:'private',useCache:false});
    if (!item || item.statusCode !== 200) throw new Error('missing_receipt');
    return JSON.parse(await new Response(item.stream).text());
  },
  async count(prefix) {
    const {list} = await import('@vercel/blob');
    const counts = {tracked:0,other:0,unavailable:0};
    let cursor, scanned = 0;
    do {
      const page = await list({prefix,cursor,limit:1000});
      for (const item of page.blobs) {
        if (++scanned > 5000) throw new Error('report_limit');
        const row = await this.read(item.pathname);
        if (row.kind !== 'join_request' || !Object.hasOwn(counts,row.source)) throw new Error('invalid_receipt');
        counts[row.source]++;
      }
      if (page.hasMore && !page.cursor) throw new Error('incomplete_list');
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return counts;
  }
};
module.exports = {authorized,parseBody,headers,day,validDate,timezone,storage};
