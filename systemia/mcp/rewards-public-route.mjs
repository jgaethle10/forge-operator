import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const assets = new Map([
  ['/rewards/', ['index.html','text/html; charset=utf-8']],
  ['/rewards/index.html', ['index.html','text/html; charset=utf-8']],
  ['/rewards/app.mjs', ['app.mjs','text/javascript; charset=utf-8']],
  ['/rewards/model.mjs', ['model.mjs','text/javascript; charset=utf-8']],
]);
const headers = {
  'cache-control':'no-store','x-content-type-options':'nosniff',
  'x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer',
  'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'none'",
};
export function serveRewardsPreview(req,res,{repoRoot}) {
  const pathname=String(req.url||'/').split('?')[0];
  if(pathname!=='/rewards'&&!pathname.startsWith('/rewards/'))return false;
  if(req.method!=='GET'&&req.method!=='HEAD'){
    res.writeHead(405,{...headers,allow:'GET, HEAD'});res.end();return true;
  }
  if(pathname==='/rewards'){res.writeHead(308,{...headers,location:'/rewards/'});res.end();return true}
  const asset=assets.get(pathname);
  if(!asset){res.writeHead(404,headers);res.end();return true}
  let body;
  try{body=readFileSync(resolve(repoRoot,'public/rewards',asset[0]))}
  catch{res.writeHead(503,headers);res.end();return true}
  res.writeHead(200,{...headers,'content-type':asset[1],'content-length':body.length});
  res.end(req.method==='HEAD'?undefined:body);
  return true;
}
