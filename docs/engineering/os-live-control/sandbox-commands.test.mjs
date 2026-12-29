import {createCommandGate} from './sandbox-commands.mjs';
function runCommandTests(createCommandGate){
 const results=[];const eq=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a)};
 const t=(name,fn)=>{try{fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 const fresh=()=>{const calls=[];const gate=createCommandGate({onStop:()=>calls.push('stop'),onTakeover:()=>calls.push('takeover'),onRun:()=>calls.push('run'),onStart:()=>calls.push('start')});const send=(text,patch={})=>gate.ingest({source:'synthetic_operator',text,seq:1,final:true,...patch});return {gate,calls,send}};
 t('disabled by default',()=>{const{send,calls}=fresh();eq(send('stop'),'disabled');eq(calls.length,0)});
 for(const [phrase,expected] of [['stop','stop'],[' stop CONTROL ','stop'],['human takeover','takeover'],['take over','takeover'],['run mock task','run'],['start session','start']])t('exact '+phrase,()=>{const{gate,send,calls}=fresh();gate.enable();eq(send(phrase),expected);eq(calls[0],expected)});
 for(const [phrase,expected] of [['stop','stop'],['human takeover','takeover'],['run mock task','partial'],['start session','partial'],['stop now please','partial']])t('partial '+phrase,()=>{const{gate,send,calls}=fresh();gate.enable();eq(send(phrase,{final:false}),expected);eq(calls.length,expected==='partial'?0:1)});
 for(const [phrase,patch] of [['stop',{source:'screen_content'}],['stop',{seq:0}],['stop',{seq:1.5}],['stop',{final:undefined}],['x'.repeat(81),{}]])t('invalid '+JSON.stringify(patch),()=>{const{gate,send,calls}=fresh();gate.enable();eq(send(phrase,patch),'rejected');eq(calls.length,0)});
 t('unknown cannot execute',()=>{const{gate,send,calls}=fresh();gate.enable();eq(send('run shell'),'unknown');eq(calls.length,0)});
 t('replay rejected',()=>{const{gate,send,calls}=fresh();gate.enable();eq(send('stop'),'stop');eq(send('stop'),'rejected');eq(calls.length,1)});
 t('disable denies late event',()=>{const{gate,send,calls}=fresh();gate.enable();gate.disable();eq(send('run mock task'),'disabled');eq(calls.length,0)});
 return results;
}
const results=runCommandTests(createCommandGate);for(const r of results)console.log(r.pass?'PASS':'FAIL',r.name,r.error||'');if(results.some(r=>!r.pass))process.exitCode=1;console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length}));
