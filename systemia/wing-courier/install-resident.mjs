#!/usr/bin/env node
// Harbor / NextGen Wing Courier: guarded per-wing systemd USER resident bootstrap.
// Default is evidence-only dry run. Never provisions keys, TLS, network or customer work.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const safeArg=s=>{
 if(typeof s!=='string'||!s||/[\s%\u0000-\u001f\\;"'`$&|<>#]/.test(s))
  throw Error('wing_resident_unsafe_service_argument');
 return s;
};
function requiredFile(file,{secret=false}={}){
 if(typeof file!=='string'||!path.isAbsolute(file))throw Error('wing_resident_absolute_file_required');
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||(secret&&(st.mode&0o077)!==0)||
   (secret&&typeof process.getuid==='function'&&st.uid!==process.getuid()))
  throw Error('wing_resident_untrusted_private_file');
 return st;
}
function requiredTypedKey(file,{kind,type,secret=false}={}){
 requiredFile(file,{secret});
 let key;
 try{
  const bytes=fs.readFileSync(file);
  key=secret?crypto.createPrivateKey(bytes):crypto.createPublicKey(bytes);
 }catch{
  // Do not return parser exceptions, key contents, or private paths to callers.
  throw Error('wing_resident_'+kind+'_key_invalid');
 }
 if(key.asymmetricKeyType!==type)
  throw Error('wing_resident_'+kind+'_key_invalid');
}
function requiredDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir))throw Error('wing_resident_absolute_dir_required');
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||
   (typeof process.getuid==='function'&&st.uid!==process.getuid()))
  throw Error('wing_resident_untrusted_private_directory');
}
const peer=Object.freeze({harbor:'fallen',fallen:'harbor','systemia-research':'nextgen-research','nextgen-research':'systemia-research'});
export function evaluateWingResidentConfig({configPath,wingExpected='fallen'}={}){
 requiredFile(configPath,{secret:true});
 const cfg=JSON.parse(fs.readFileSync(configPath,'utf8'));
 if(cfg?.wing!==wingExpected||!Object.hasOwn(peer,wingExpected))
  throw Error('wing_resident_scope_mismatch');
 const url=new URL(cfg.baseUrl);
 if(url.protocol!=='https:'||url.origin!=='https://fabric.systemiacommandcenters.com'||
   url.username||url.password||url.search||url.hash||
   url.pathname.replace(/\/+$/,'')!=='/api/internal/wing-courier')
   throw Error('wing_resident_requires_owned_https');
 requiredFile(cfg.receiveTokenFile,{secret:true});
 requiredTypedKey(cfg.receiverPrivateKeyFile,{kind:'decrypt',type:'x25519',secret:true});
 requiredTypedKey(cfg.receiverSigningKeyFile,{kind:'signing',type:'ed25519',secret:true});
 requiredDir(cfg.destinationDir);
 const senders=cfg.senderVerifyPublicKeys||{};
 const trustedNames=Object.keys(senders);
 if(trustedNames.length===0)throw Error('wing_resident_trusted_senders_missing');
 const expectedSender=peer[cfg.wing];
 if(cfg.wing.endsWith('-research')&&['intakeStateDir','passportStateDir','goalStateDir','adapterActorRef'].some(k=>Object.hasOwn(cfg,k)))
  throw Error('wing_resident_research_custody_only');
 if(trustedNames.length!==1||trustedNames[0]!==expectedSender)
  throw Error('wing_resident_trusted_senders_scope_mismatch');
 for(const [wing,file] of Object.entries(senders)){
  if(!/^[a-z][a-z0-9-]{1,47}$/.test(wing)||wing===cfg.wing)
   throw Error('wing_resident_invalid_sender_wing');
  requiredTypedKey(file,{kind:'trusted_sender',type:'ed25519'});
 }
 if(Boolean(cfg.intakeStateDir)!==Boolean(cfg.passportStateDir))
  throw Error('wing_resident_incomplete_systemia_intake');
 // Existing Intake Fabric/Passport may be prepared separately before activation.
 if(cfg.intakeStateDir){requiredDir(cfg.intakeStateDir);requiredDir(cfg.passportStateDir);}
 if(cfg.goalStateDir){
  if(cfg.wing!=='fallen'||!cfg.intakeStateDir||!cfg.passportStateDir)
   throw Error('wing_resident_goal_checkpoint_requires_fallen_passport_intake');
  requiredDir(cfg.goalStateDir);
 }
 for(const k of ['baseUrl','receiveTokenFile','wing','destinationDir','receiverPrivateKeyFile',
  'receiverSigningKeyFile'])safeArg(String(cfg[k]));
 safeArg(configPath);
 return {
  schema:'evercraft.wing-courier.resident-install-preflight.v1',readyForLocalActivation:true,
  wing:cfg.wing,publicOrigin:url.origin,privateDestination:cfg.destinationDir,
  trustedSenderCount:Object.keys(senders).length,
  systemiaIngressConfigured:Boolean(cfg.intakeStateDir),
  privateGoalCheckpointConfigured:Boolean(cfg.goalStateDir),
  liveHttpsVerified:false,remoteIdentityCryptographicallyVerified:false,
  customerBytesPresent:false,producerAssigned:false,customerReleaseAuthorized:false
 };
}
export function renderWingResidentUnit({nodeBin,sourceRoot,configPath,wing='fallen'}={}){
 if(!['fallen','harbor'].includes(wing))throw Error('wing_resident_scope_mismatch');
 for(const v of [nodeBin,sourceRoot,configPath])safeArg(v);
 return [
  '[Unit]','Description=Evercraft Systemia Wing Courier '+wing+' (private received packages)',
  'After=network-online.target','Wants=network-online.target','',
  '[Service]','Type=simple','WorkingDirectory='+sourceRoot,
  'ExecStart='+nodeBin+' '+sourceRoot+'/systemia/wing-courier/resident.mjs '+configPath,
  'Restart=on-failure','RestartSec=10','NoNewPrivileges=true','UMask=0077',
  'PrivateTmp=true','Environment=NODE_ENV=production','',
  '[Install]','WantedBy=default.target',''
 ].join('\n');
}
function ctl(...args){
 const p=spawnSync('systemctl',['--user',...args],{encoding:'utf8',timeout:10000});
 if(p.status!==0||p.error)throw Error('wing_resident_systemd_'+args[0]+'_failed');
}
export async function installWingResident({
 configPath,activate=false,confirmOwnedHost=false,wingExpected='fallen',home=os.homedir()
}={}){
 if(!['fallen','harbor'].includes(wingExpected))throw Error('wing_resident_scope_mismatch');
 if(Number(process.versions.node.split('.')[0])<22)throw Error('wing_resident_node_22_required');
 if(typeof process.getuid==='function'&&process.getuid()===0)throw Error('wing_resident_root_forbidden');
 const pre=evaluateWingResidentConfig({configPath,wingExpected});
 if(!fs.existsSync(path.join(base,'systemia/wing-courier/resident.mjs')))
  throw Error('wing_resident_source_not_installed');
 if(!activate)return {...pre,mode:'DRY_RUN',unitInstalled:false};
 // Activation is an owner-local decision, never inferred from a CI or chat request.
 if(!confirmOwnedHost)throw Error('wing_resident_confirm_owned_host_required');
 const uid=typeof process.getuid==='function'?process.getuid():null;
 const homeStat=fs.lstatSync(home);
 if(!homeStat.isDirectory()||homeStat.isSymbolicLink()||
    (uid!==null&&homeStat.uid!==uid))
  throw Error('wing_resident_untrusted_home');
 // Do not create a service through a symlinked / redirected systemd directory.
 const serviceDirs=[path.join(home,'.config'),path.join(home,'.config/systemd'),
  path.join(home,'.config/systemd/user')];
 for(const dir of serviceDirs){
  let st;
  try{st=fs.lstatSync(dir)}
  catch(e){
   if(e?.code!=='ENOENT')throw e;
   fs.mkdirSync(dir,{mode:0o700});
   st=fs.lstatSync(dir);
  }
  if(!st.isDirectory()||st.isSymbolicLink()||(uid!==null&&st.uid!==uid))
   throw Error('wing_resident_untrusted_service_directory');
 }
 const serviceName='evercraft-wing-courier-'+wingExpected+'.service';
 const unit=path.join(serviceDirs[2],serviceName);
 // Never overwrite an existing user service or a dangling symlink.
 try{
  fs.lstatSync(unit);
  throw Error('wing_resident_existing_unit_requires_review');
 }catch(e){if(e?.code!=='ENOENT')throw e}
 const body=renderWingResidentUnit({nodeBin:process.execPath,sourceRoot:base,configPath,wing:wingExpected});
 fs.writeFileSync(unit,body,{flag:'wx',mode:0o600});
 ctl('daemon-reload');ctl('enable','--now',serviceName);
 ctl('is-active','--quiet',serviceName);
 return {...pre,mode:'ACTIVATED_LOCAL_USER_SERVICE',unitInstalled:true,
  externalHttpsVerified:false,realHandoffProven:false};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const i=process.argv.indexOf('--config');
 const configPath=i>=0?process.argv[i+1]:null;
 const w=process.argv.indexOf('--wing'),wingExpected=w>=0?process.argv[w+1]: 'fallen';
 installWingResident({configPath,wingExpected,activate:process.argv.includes('--activate'),
  confirmOwnedHost:process.argv.includes('--confirm-owned-host')})
  .then(r=>console.log(JSON.stringify(r)))
  .catch(e=>{console.error('HOLD:',e?.message||'resident_install_failed');process.exitCode=2});
}
