import os from 'node:os';
import path from 'node:path';

// Pure startup binding. The label establishes configuration congruence only,
// not filesystem durability, archive custody, or exclusive writer authority.
export function resolveFaieStateBinding({stateDir,configuredDir,externalRuntime=false,tmpDir=os.tmpdir()}={}){
 const configured=typeof configuredDir==='string'&&configuredDir.length>0?configuredDir:null;
 const selected=stateDir===undefined?(configured||path.join(tmpDir,'evercraft-fabric-faIE')):stateDir;
 const matches=typeof selected==='string'&&typeof configured==='string'&&path.isAbsolute(selected)&&path.isAbsolute(configured)&&
   path.resolve(selected)===path.resolve(configured)&&path.resolve(selected)!==path.parse(selected).root;
 const persistence=externalRuntime?'external_runtime_binding_unverified':
   matches?'configured_persistent_or_operator_managed':
   stateDir===undefined&&!configured?'private_tmp_rebuildable':'explicit_state_binding_unverified';
 return Object.freeze({stateDir:selected,persistence});
}
