// Synthetic transcript-command fixture only. No microphone, speech recognition, network, or production authority.
export function createCommandGate({onStop,onTakeover,onRun,onStart}) {
 let last=0, enabled=false;
 const phrases=new Map([['stop','stop'],['stop control','stop'],['human takeover','takeover'],['take over','takeover'],['run mock task','run'],['start session','start']]);
 return Object.freeze({
  enable(){enabled=true;last=0;},disable(){enabled=false;},
  ingest(event){
   if(!enabled)return 'disabled';
   if(!event||event.source!=='synthetic_operator'||typeof event.text!=='string'||event.text.length>80||typeof event.final!=='boolean'||!Number.isSafeInteger(event.seq)||event.seq<=last)return 'rejected';
   last=event.seq;
   const command=phrases.get(event.text.trim().toLowerCase().replace(/\s+/g,' '));
   // Only an exact stop/takeover phrase may act before transcript finalization.
   if(!event.final&&command!=='stop'&&command!=='takeover')return 'partial';
   if(!command)return 'unknown';
   const fn={stop:onStop,takeover:onTakeover,run:onRun,start:onStart}[command];
   if(typeof fn!=='function')return 'unavailable';
   fn();return command;
  }
 });
}
