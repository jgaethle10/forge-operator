// Read-only source proofs for the exact shipped simulator. No browser/customer data.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
export function proveDecisionLab(html){
 const js=html.split('<script>')[1]?.split('</script>')[0];
 assert.ok(js);new Function(js);
 const cut=(a,b)=>{const i=js.indexOf(a),j=js.indexOf(b,i+1);assert.ok(i>=0&&j>i);return js.slice(i,j)};
 const source=cut('const remoteOpsHumanUrl=()=>null;','function financeModels()')+
 cut('const worldFields=','function worlds()')+
 cut('const livingGroups=','function livingModels()')+
 cut('const quickGoals=','function ideaEntry()')+
 cut('const helperSpecs=','function helperStatus(');
 const api=new Function(source+'\nreturn {calculateFinance,financeSeed,projectWorld,worldSample,simulateLiving,livingSample,estimateQuick,quickSample,suggestGoal,helperAmount};')();
 const checks=[];
 const check=(name,actual,expected)=>{assert.deepEqual(actual,expected,name);checks.push(name)};
 check('finance_month12',api.calculateFinance(api.financeSeed).rows[12].proposal,29200);
 check('stress_month4',api.projectWorld(api.worldSample).rows[4].proposal,6150);
 check('workforce_constraint',api.simulateLiving({...api.livingSample,staff:1}).rows[1].served,210);
 check('quick_month12',api.estimateQuick(api.quickSample).rows[12].proposal,38500);
 check('intent_route',api.suggestGoal('I want to start a landscaping company'),['start']);
 check('estimate_builder',api.helperAmount('nextRevenue',[5,60,20]),6000);
 return {status:'passed',checks,source_sha256:createHash('sha256').update(html).digest('hex')};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 console.log(JSON.stringify(proveDecisionLab(fs.readFileSync(new URL('./index.html',import.meta.url),'utf8'))));
}
