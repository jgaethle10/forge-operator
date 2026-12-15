#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  emptyCfbClipResidentState,
  runCfbJournalPublishCycle,
} from './cfb-journal-resident.mjs';
import { EvercraftPassport } from '../passport/passport.mjs';
import {runGeneralJournalPublishCycle} from './general-journal-publish-cycle.mjs';
import { authorizeCfbJournalResidentFromReceipt } from './cfb-journal-publish-authorize.mjs';

function arg(name,fallback=null){
  const index=process.argv.indexOf(name);
  return index>=0&&process.argv[index+1]?process.argv[index+1]:fallback;
}
function has(name){ return process.argv.includes(name); }
function readJson(file,fallback){
  if(!fs.existsSync(file)) return fallback;
  try{return JSON.parse(fs.readFileSync(file,'utf8'));}
  catch{return fallback;}
}
function atomicJson(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o750});
  const temp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});
  fs.renameSync(temp,file);
}

const repoRoot=path.resolve(arg('--repo-root',process.env.SYSTEMIA_WORKSPACE_ROOT||'.'));
const journalRoot=path.resolve(arg('--journal-root',path.join(repoRoot,'public','journal')));
const credentialStateDir=path.resolve(arg('--credential-state-dir',process.env.EVERCRAFT_CREDENTIAL_STATE_DIR||path.join(process.env.EVERCRAFT_IDENTITY_STATE_DIR||repoRoot,'provider-credentials')));
const passportStateDir=path.resolve(arg('--passport-state-dir',process.env.EVERCRAFT_PASSPORT_STATE_DIR||path.join(repoRoot,'artifacts','passport')));
const subjectRef=String(arg('--subject-ref',process.env.SYSTEMIA_CFB_CLIP_SUBJECT_REF||'system:cfb-clip-publisher')).trim();
const authorityReceiptFile=path.resolve(arg(
  '--authority-receipt-file',
  process.env.SYSTEMIA_CFB_CLIP_AUTHORITY_RECEIPT_FILE||path.join(repoRoot,'systemia','clip','authority','cfb-power-rankings-autopublish.json')
));
const passport=new EvercraftPassport({stateDir:passportStateDir});

function installBoundedAuthority(){
  if(!fs.existsSync(authorityReceiptFile)){
    return {state:'missing',authority_receipt_file:authorityReceiptFile};
  }
  const receipt=JSON.parse(fs.readFileSync(authorityReceiptFile,'utf8'));
  const installed=authorizeCfbJournalResidentFromReceipt({passport,receipt});
  return {
    state:installed.state,
    grant_id:installed.grant_id,
    ends_at:installed.ends_at,
    authority_receipt_ref:installed.authority_receipt_ref,
    authority_receipt_file:authorityReceiptFile,
  };
}
const authorityInstall=installBoundedAuthority();
const stateDir=path.resolve(arg('--state-dir',process.env.SYSTEMIA_CFB_CLIP_STATE_DIR||'artifacts/cfb-clip-resident'));
const intervalMs=Math.max(30000,Number(arg('--interval-ms',process.env.SYSTEMIA_CFB_CLIP_INTERVAL_MS||300000)));
const once=has('--once');
const stateFile=path.join(stateDir,'state.json');
let state=readJson(stateFile,emptyCfbClipResidentState());
let running=true;
let cycleRunning=false;

async function cycle(){
  if(cycleRunning) return;
  cycleRunning=true;
  try{
    const priorCfbState=state;
    const result=await runCfbJournalPublishCycle({
      journalRoot,
      credentialStateDir,
      inputState:state,
      authorizeStory:({resource_ref,scope})=>passport.authorize({
        subject_ref:subjectRef,
        product:'evercraft-home',
        scope,
        resource_ref,
        at:new Date().toISOString(),
      }),
      now:()=>new Date().toISOString(),
      maxPublishesPerCycle:1,
    });
    state=result.state;
    atomicJson(stateFile,state);
    atomicJson(path.join(stateDir,'latest.json'),result.snapshot);
    // The CFB series grant never authorizes general editorial content.
    // Separate, default-off lane shares this existing resident cadence and
    // the Home publisher's durable per-story claim directory.
    let general={state:'disabled',attempts:0};
    if(process.env.SYSTEMIA_GENERAL_JOURNAL_AUTOPUBLISH_ENABLED==='true'){
      const generalSubject=String(process.env.SYSTEMIA_GENERAL_JOURNAL_SUBJECT_REF||'').trim();
      const cfbAttempt=result.snapshot.events.some(e=>['provider_published','attempt_failed'].includes(e.action)
        || (e.action==='manual_reconciliation_hold'&&e.state==='reconciliation_required'
          &&priorCfbState?.stories?.[e.story_id]?.state!=='reconciliation_required'));
      if(cfbAttempt)general={state:'held_cfb_cycle_priority',attempts:0};
      else if(!generalSubject||generalSubject===subjectRef)general={state:'held_separate_subject_required',attempts:0};
      else general=await runGeneralJournalPublishCycle({
        enabled:true,repoRoot,subjectRef:generalSubject,credentialStateDir,
        stateRoot:process.env.EVERCRAFT_CLIP_JOURNAL_STATE_DIR||'',
        expectedPageId:process.env.CLIP_FACEBOOK_JOURNAL_PAGE_ID||'',
        publisherEnabled:process.env.CLIP_FACEBOOK_JOURNAL_PUBLISH_ENABLED==='true',
        writePermissionVerified:process.env.CLIP_FACEBOOK_JOURNAL_WRITE_VERIFIED==='true',
        authorizeStory:request=>passport.authorize(request),
      });
      atomicJson(path.join(stateDir,'general-journal-latest.json'),general);
    }
    process.stdout.write(JSON.stringify({ok:true,authority_install:authorityInstall,...result.snapshot,general_journal:general})+'\n');
  }catch(error){
    process.stderr.write(JSON.stringify({
      ok:false,
      at:new Date().toISOString(),
      error:String(error?.stack||error?.message||error),
    })+'\n');
    if(once) process.exitCode=1;
  }finally{
    cycleRunning=false;
  }
}

await cycle();
if(!once){
  const timer=setInterval(()=>{if(running) cycle();},intervalMs);
  const stop=async()=>{
    if(!running) return;
    running=false;
    clearInterval(timer);
    while(cycleRunning) await new Promise(resolve=>setTimeout(resolve,25));
    process.exit(0);
  };
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
  await new Promise(()=>{});
}
