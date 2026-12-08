// Project authoritative Intake acceptance into the existing private goal store.
// No new ledger, scheduler, acceptance decision, lease or worker dispatch.
import fs from 'node:fs';
import path from 'node:path';
import {createGoalState,admitGoalPlan} from '../organism/goal-runtime.mjs';
import {createGoalStateFile,readGoalState} from '../organism/goal-store.mjs';
import {censusGoalBinding} from './research-census-resident.mjs';
const held=()=>({status:'held',execution_authorized:false});
export function censusPrivateGoalRoot(p){
 if(typeof p!=='string'||!path.isAbsolute(p)||fs.realpathSync(p)!==p)throw Error('private_goal_root');
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('private_goal_root');
 return p;
}
export function assertCensusPrivateGoalFile(p){
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>65536||fs.realpathSync(p)!==p)throw Error('unsafe_goal');
}
export function createCensusGoalCheckpoint({privateGoalDir,intakeApi,sourceSha,rootManifestHash}={}){
 const root=censusPrivateGoalRoot(privateGoalDir);
 if(typeof intakeApi?.acceptedPlan!=='function'||!/^[a-f0-9]{40}$/.test(sourceSha||'')||!/^sha256:[a-f0-9]{64}$/.test(rootManifestHash||''))throw Error('trusted_goal_configuration_required');
 return async function stage({request,actor,grantId}={}){
  try{
   censusPrivateGoalRoot(root);
   const b=censusGoalBinding({request,actor,grantId,sourceSha,rootManifestHash});
   const a=await intakeApi.acceptedPlan({request,actor,grantId});
   if(!a||a.mission_key!==b.leaseId||a.goal_key!==b.leaseId||a.execution_authorized!==false||
      !/^sha256:[a-f0-9]{64}$/.test(a.admission_receipt||'')||
      !Array.isArray(a.context_refs)||!b.contextRefs.every(r=>a.context_refs.includes(r))||
      a.plan?.length!==1||!Object.entries(b.plan).every(([k,v])=>a.plan[0]?.[k]===v))return held();
   const refs=[...b.contextRefs,a.admission_receipt];
   const file=path.join(root,b.leaseId+'.goal.json');
   const desired=admitGoalPlan({state:createGoalState({missionKey:b.leaseId,goalKey:b.leaseId,
     objective:'Inventory approved private research evidence candidates',
     successCondition:'Independent owned-node output and manifest readback verified',contextRefs:refs}),plan:[b.plan]});
   let created=false;
   try{await createGoalStateFile(file,desired);created=true;}
   catch{if(!fs.existsSync(file))return held();}
   assertCensusPrivateGoalFile(file);
   const prior=await readGoalState(file),t=prior.tasks?.[0];
   if(prior.goal_key!==b.leaseId||prior.mission_key!==b.leaseId||prior.tasks?.length!==1||
      !refs.every(r=>prior.context_refs?.includes(r))||
      t?.work_key!==b.workKey||t.work_type!==b.workType||t.provider_key!==b.plan.provider_key||
      t.dedupe_key!==b.leaseId||t.human_gate_required!==false)return held();
   return {status:created?'goal_staged':'goal_already_exists',goal_key:b.leaseId,goal_state:prior.status,
    execution_authorized:false};
  }catch{return held();}
 };
}
