import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {resolve,relative,isAbsolute,join,dirname,basename,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {catalogPath,validate} from './academy-project-lessons.mjs';
const digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
export function prepare(c){
 validate(c);
 return c.lessons.map(l=>{
  // The existing native Bella entrypoint accepts at most 12 nonempty lines and 2500 characters.
  const script=l.narration.trim();
  if(!script||script.length>2500||script.split(/\r?\n/).filter(s=>s.trim()).length>12)throw Error('Native audition script length '+l.id);
  return {id:l.id,script,brief:{schema:'evercraft.academy.fallen-candidate.v1',lessonId:l.id,catalogVersion:c.version,lessonSha256:digest(JSON.stringify(l)),scriptSha256:digest(script),title:l.title,source:l.source,shotPlan:l.shotPlan,transcript:script,voiceCandidate:'af_bella',status:'AWAITING_PRIVATE_SYSTEMIA_ADMISSION_AND_CONTENT_REVIEW',renderAuthorized:false,publishAuthorized:false,requiredEvidence:['authorized content and footage rights','actual native voice audition with script digest and owner listening review','approved picture, timed captions and transcript','rendered master and independent audiovisual review','exact media SHA-256 and lesson-version binding','separate publication approval'],audition:{entrypoint:'systemia/media-studio/voice-foundry/bella_native_audition.py',scriptFile:'narration.txt',outputDirectory:'private-auditions',offlineOnly:true,noSubstitute:true}}};
 });
}
export function writePacket(c,out){
 const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
 const requested=resolve(out);
 const dest=join(realpathSync(dirname(requested)),basename(requested));
 const rel=relative(root,dest);
 if(rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel)))throw Error('Choose a new owner-private output directory outside the repository');
 const packets=prepare(c);
 mkdirSync(dest,{mode:0o700}); // no overwrite, no recursive creation
 for(const p of packets){const dir=join(dest,p.id);mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,'narration.txt'),p.script+'\n',{mode:0o600,flag:'wx'});writeFileSync(join(dir,'brief.json'),JSON.stringify(p.brief,null,2)+'\n',{mode:0o600,flag:'wx'});}
 writeFileSync(join(dest,'index.json'),JSON.stringify({schema:'evercraft.academy.fallen-candidate-index.v1',catalogVersion:c.version,status:'PREPRODUCTION_ONLY',count:packets.length,items:packets.map(p=>({id:p.id,lessonSha256:p.brief.lessonSha256,scriptSha256:p.brief.scriptSha256})),executionAuthorized:false},null,2)+'\n',{mode:0o600,flag:'wx'});
 return packets.length;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3)throw Error('Usage: node scripts/academy-fallen-handoff.mjs NEW_PRIVATE_DIRECTORY');
 const c=JSON.parse(readFileSync(new URL('../'+catalogPath,import.meta.url),'utf8'));
 console.log(JSON.stringify({status:'PREPRODUCTION_ONLY',count:writePacket(c,process.argv[2]),rendered:0,published:0}));
}
