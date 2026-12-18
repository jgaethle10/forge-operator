// Execute bounded offer formation from explicit owner-private evidence.
// Writes an immutable private draft packet, not a send, contract or payment.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {prepareDemandOffers} from './demand-offer-preparation.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
function privateDir(p){
 if(!path.isAbsolute(p)||path.normalize(p)!==p||fs.realpathSync(p)!==p)throw Error('offer_private_directory');
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('offer_private_directory');
}
function readPrivate(file){
 privateDir(path.dirname(file));
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>1000000)throw Error('offer_private_file');return fs.readFileSync(fd);}
 finally{fs.closeSync(fd);}
}
export function executeOfferPreparation({input,outputDirectory,portfolio,painIndex,now=new Date()}={}){
 if(!Number.isFinite(+now))throw Error('offer_clock');
 privateDir(outputDirectory);
 const bytes=readPrivate(input),data=JSON.parse(bytes);
 if(data?.schema!=='evercraft.systemia.offer-preparation-input.v1'||data.external_effects_authorized!==false||!Array.isArray(data.signals)||data.signals.length>100||!Number.isFinite(Date.parse(data.observed_at))||Date.parse(data.observed_at)>+now||+now-Date.parse(data.observed_at)>86400000)throw Error('offer_input_hold');
 const result=prepareDemandOffers(data.signals,{portfolio,painIndex,now});
 // Bind the exact bytes and regenerated result, not merely a buyer name.
 const input_sha256=digest(bytes);
 const packet={schema:'evercraft.systemia.private-offer-packet.v1',input_sha256,reviewer_assertions_unverified:true,send_authority:false,checkout_authority:false,payment_verified:false,result};
 const body=Buffer.from(JSON.stringify(packet)+'\n');
 const key=digest(body),target=path.join(outputDirectory,'offer-'+key+'.json');
 let reused=false;
 try{
  const fd=fs.openSync(target,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
  try{fs.writeFileSync(fd,body);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  const d=fs.openSync(outputDirectory,'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}
 }catch(e){
  if(e.code!=='EEXIST'||!readPrivate(target).equals(body))throw e;
  reused=true;
 }
 return {schema:'evercraft.systemia.offer-preparation-execution.v1',packet_sha256:key,counts:result.counts,reused,private_packet_saved:true,send_authority:false,payment_verified:false};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const [input,outputDirectory]=process.argv.slice(2);
  if(process.argv.length!==4)throw Error('offer_usage');
  const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
  const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
  console.log(JSON.stringify(executeOfferPreparation({input,outputDirectory,portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json')})));
 }catch{console.error('OFFER_PREPARATION_HELD');process.exitCode=1;}
}
