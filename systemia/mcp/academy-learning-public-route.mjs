// Explicit opt-in, read-only Academy preview on the existing Fabric runtime.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const base='public/apps/evercraft-academy/';
const files=new Map([
 ['/learn/',['learning.html','entrance']],
 ['/learn/library/',['library.html','library']],
 ['/learn/copilot/',['lessons/copilot-first-meeting.html','exact']],
 ['/learn/explorer/',['explorer.html','exact']],
 ['/learn/workplace/',['index.html','training']],
]);
const links=new Map([
 ['./learning.html','/learn/'],
 ['./library.html','/learn/library/'],
 ['./lessons/copilot-first-meeting.html','/learn/copilot/'],
 ['./explorer.html','/learn/explorer/'],
 ['./index.html','/learn/workplace/'],
 ['./start.html','/engineer/'],
 ['../../aiden-lab/index.html','/aiden-lab/'],
 ['../infinite-classroom/play/index.html','/aiden-lab/classroom/'],
 ['../infinite-classroom/','/aiden-lab/classroom/'],
]);
const held=new Set([
 '../../worlds/hidden-world/titan-i-1962.html',
 '../../worlds/hidden-world/titan-walk/index.html',
 '../../worlds/heritage/index.html',
]);
function project(html,kind){
 if(kind==='exact')return html;
 return html.replace(/<a\b([^>]*?)href="([^"]+)"([^>]*?)>([\s\S]*?)<\/a>/gi,(whole,before,href,after,label)=>{
  if(links.has(href))return '<a'+before+'href="'+links.get(href)+'"'+after+'>'+label+'</a>';
  if(kind==='library'&&held.has(href))return '<p class="muted">Hosted exhibit pending dependency review.</p>';
  if(href.startsWith('#'))return whole;
  throw Error('unreviewed_learning_navigation');
 });
}
function csp(html){
 const hashes=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");
 return ["default-src 'none'","script-src "+(hashes.length?hashes.join(' '):"'none'"),"style-src 'unsafe-inline'","img-src data:","connect-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'none'"].join('; ');
}
function reply(req,res,status,body,type='text/plain; charset=utf-8',extra={}){
 const data=Buffer.isBuffer(body)?body:Buffer.from(body);
 res.writeHead(status,{'content-type':type,'content-length':data.length,'cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer','x-frame-options':'DENY',...extra});
 return res.end(req.method==='HEAD'?undefined:data);
}
export function serveAcademyLearning(req,res,{repoRoot,enabled=false}={}){
 const url=new URL(String(req.url||'/'),'http://fabric.local');
 const p=url.pathname;
 if(p!=='/learn'&&!p.startsWith('/learn/'))return false;
 if(!enabled){reply(req,res,404,'Learning preview unavailable');return true}
 if(!['GET','HEAD'].includes(req.method)){reply(req,res,405,'Method not allowed');return true}
 if(p==='/learn'||files.has(p+'/')){res.writeHead(308,{location:p+'/','cache-control':'no-store'});res.end();return true}
 const entry=files.get(p);
 if(!entry){reply(req,res,404,'Learning page not found');return true}
 try{
  const publicRoot=fs.realpathSync(path.resolve(repoRoot,base));
  const target=path.resolve(publicRoot,entry[0]);
  const stat=fs.lstatSync(target);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>300000||!fs.realpathSync(target).startsWith(publicRoot+path.sep))throw Error('invalid_source');
  const raw=fs.readFileSync(target);
  const text=project(raw.toString('utf8'),entry[1]);
  const bytes=entry[1]==='exact'?raw:Buffer.from(text);
  reply(req,res,200,bytes,'text/html; charset=utf-8',{'content-security-policy':csp(text),'x-evercraft-static-program':'academy-learning-preview-v1'});
 }catch{reply(req,res,503,'Learning source unavailable')}
 return true;
}
