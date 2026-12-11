// Bounded, local single-day development replay. No network or scheduler.
import {readFileSync,writeFileSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
function regions(){return [["north-atlantic",[20,35,-60,-30]],["south-atlantic",[-35,-20,-35,-10]],["north-pacific",[20,35,-170,-140]],["south-pacific",[-35,-20,-150,-120]]];}
function pilotReport(day,kind,hash,rows){
 if(!/^(2019|2020)-\d\d-01$/.test(day)||!Number.isFinite(Date.parse(day+"T00:00:00Z"))||new Date(day+"T00:00:00Z").toISOString().slice(0,10)!==day)throw Error("development first-of-month only");
 if(!["synthetic","provider_unverified"].includes(kind)||!/^[a-f0-9]{64}$/.test(hash))throw Error("invalid source identity");
 const expected=regions(),thresholds=[5e-7,1e-6,2e-6];
 if(rows.length!==expected.length||new Set(rows.map(r=>r.region)).size!==expected.length)throw Error("incomplete region manifest");
 const summaries=expected.map(([region,bounds])=>{
 const row=rows.find(r=>r.region===region);
 if(!row||JSON.stringify(row.bounds)!==JSON.stringify(bounds))throw Error("region mismatch");
 if(row.error)return {region,bounds,status:"held",reason:row.error};
 if(!Array.isArray(row.results)||row.results.length!==3)throw Error("threshold results missing");
 for(let i=0;i<3;i++){const r=row.results[i],p=r.provenance;
 if(r.schema!=="evercraft.vortex.region-summary.v1"||r.threshold!==thresholds[i]||!p||p.source_sha256!==hash||p.day!==day||p.source_kind!==kind||p.product!=="OSCAR_L4_OC_FINAL_V2.0"||JSON.stringify(p.bounds)!==JSON.stringify(bounds)||p.provider_identity_verified!==false||!Number.isFinite(r.coverage)||r.coverage<0||r.coverage>1||r.status!==(r.coverage>=.8?"usable_local_curl":"insufficient_coverage"))throw Error("invalid analysis receipt");
 if((r.coverage>=.8&&!Number.isFinite(r.meanCurl))||(r.coverage<.8&&r.meanCurl!==null))throw Error("invalid coverage claim");
 const sign=r.coverage<.8?"held":r.meanCurl>=r.threshold?"positive":r.meanCurl<=-r.threshold?"negative":"ambiguous";
 if(r.sign!==sign||typeof r.boundaryComplete!=="boolean"||(r.boundaryComplete?!Number.isFinite(r.boundaryCirculation):r.boundaryCirculation!==null))throw Error("invalid rotation claim");
 if(i&&(r.coverage!==row.results[0].coverage||r.meanCurl!==row.results[0].meanCurl||r.boundaryCirculation!==row.results[0].boundaryCirculation))throw Error("threshold changed physical measurement");}
 const main=row.results[1];return {region,bounds,status:main.status,coverage:main.coverage,meanCurl:main.meanCurl,boundaryCirculation:main.boundaryCirculation,sensitivity:row.results.map(r=>({threshold:r.threshold,sign:r.sign}))};
 });
 return {schema:"evercraft.vortex.oscar-day-pilot.v1",day,sourceKind:kind,sourceSha256:hash,providerIdentityVerified:false,scope:"development single-day modeled current diagnostics; not gyre classification or population inference",regions:summaries,usableRegions:summaries.filter(r=>r.status==="usable_local_curl").length,holdoutOpened:false};
}
function selfTest(){
 const hash="a".repeat(64),day="2020-01-01",kind="synthetic",ts=[5e-7,1e-6,2e-6],checks=[],clone=x=>JSON.parse(JSON.stringify(x));
 const rows=regions().map(([region,bounds])=>({region,bounds,results:ts.map(threshold=>({schema:"evercraft.vortex.region-summary.v1",threshold,coverage:1,status:"usable_local_curl",meanCurl:1.5e-6,sign:threshold<=1.5e-6?"positive":"ambiguous",boundaryComplete:true,boundaryCirculation:42,provenance:{source_sha256:hash,day,source_kind:kind,product:"OSCAR_L4_OC_FINAL_V2.0",bounds,provider_identity_verified:false}}))}));
 const check=(name,pass)=>checks.push({name,pass:!!pass});
 const r=pilotReport(day,kind,hash,rows);check("four fixed regions",r.usableRegions===4);check("threshold sensitivity",r.regions[0].sensitivity[2].sign==="ambiguous");check("no holdout opened",r.holdoutOpened===false);
 const held=clone(rows);held[0]={region:held[0].region,bounds:held[0].bounds,error:"intake failed"};check("failed region preserved",pilotReport(day,kind,hash,held).usableRegions===3);
 for(const [name,change] of [["holdout",(x)=>["2021-01-01",kind,hash,x]],["missing region",x=>[day,kind,hash,x.slice(1)]],["duplicate region",x=>[day,kind,hash,[x[0],x[0],x[2],x[3]]]],["wrong hash",x=>[day,kind,"b".repeat(64),x]],["wrong bounds",x=>{x[0].bounds[0]++;return [day,kind,hash,x]}],["forged sign",x=>{x[0].results[0].sign="negative";return [day,kind,hash,x]}],["false provider proof",x=>{x[0].results[0].provenance.provider_identity_verified=true;return [day,kind,hash,x]}],["threshold measurement drift",x=>{x[0].results[2].meanCurl=1.4e-6;return [day,kind,hash,x]}]]){let rejected=false;try{pilotReport(...change(clone(rows)))}catch{rejected=true}check(name,rejected);}
 return {passed:checks.filter(x=>x.pass).length,total:checks.length,checks};
}
const args=process.argv.slice(2);
if(args[0]==='--self-test'){const r=selfTest();console.log(JSON.stringify(r,null,2));if(r.passed!==r.total)process.exitCode=1;}
else{
 if(args.length!==3)throw Error('usage: node oscar-day-pilot.mjs FILE YYYY-MM-01 synthetic|provider_unverified');
 const [file,day,kind]=args,folder=dirname(fileURLToPath(import.meta.url));
 if(!statSync(file).isFile()||statSync(file).size>128*1024**2)throw Error('bounded local file required');
 const hash=createHash('sha256').update(readFileSync(file)).digest('hex');
 pilotReport(day,kind,hash,regions().map(([region,bounds])=>({region,bounds,error:'preflight'})));
 const temp=mkdtempSync(join(tmpdir(),'vortex-oscar-')),rows=[];
 function run(cmd,args){const r=spawnSync(cmd,args,{encoding:'utf8',timeout:120000,maxBuffer:32*1024**2});if(r.status!==0||r.error)throw Error('child process failed: '+cmd);return JSON.parse(r.stdout);}
 try{
 for(const [region,bounds] of regions()){
 try{const g=run(process.env.VORTEX_PYTHON||'python3',[join(folder,'oscar-final-intake.py'),'--input',file,'--day',day,'--bounds',...bounds.map(String),'--source-kind',kind]);
 const grid=join(temp,region+'.json');writeFileSync(grid,JSON.stringify(g),{mode:0o600,flag:'wx'});
 const results=[5e-7,1e-6,2e-6].map(t=>run(process.execPath,[join(folder,'regional-circulation.mjs'),grid,String(t)]));rows.push({region,bounds,results});
 }catch(e){rows.push({region,bounds,error:String(e.message).slice(0,160)});}
 }
 if(createHash('sha256').update(readFileSync(file)).digest('hex')!==hash)throw Error('source changed during replay');
 const report=pilotReport(day,kind,hash,rows);console.log(JSON.stringify(report,null,2));if(report.usableRegions!==4)process.exitCode=2;
 }finally{rmSync(temp,{recursive:true,force:true});}
}
