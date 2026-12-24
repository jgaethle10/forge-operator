// Deterministic cinematic motion cues. Not a hydraulic or contact solver.
export function motionCue(loop,time){
 if(!Number.isFinite(time))throw Error('invalid cue time');
 const t=Math.min(loop.duration,Math.max(0,time));
 const load=loop.frames.find(f=>f.state==='loading')?.time;
 const haul=loop.frames.find(f=>f.state==='haul')?.time;
 const dump=loop.frames.find(f=>f.state==='dump')?.time;
 const returned=loop.frames.find(f=>f.state==='return')?.time;
 if(![load,haul,dump,returned].every(Number.isFinite)||!(load<haul&&haul<dump&&dump<returned))throw Error('missing motion phases');
 const smooth=x=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u)};
 let boom=0,stick=0,bucket=0,slew=0,bed=0,transfer=null,transferProgress=0;
 if(t>=load&&t<haul){
   const p=(t-load)/(haul-load),u=(p*2)%1;
   const lift=smooth(u/.24)*(1-smooth((u-.78)/.22));
   const swing=smooth((u-.22)/.24)*(1-smooth((u-.75)/.25));
   boom=9*lift;stick=-7*lift;bucket=10*smooth(u/.22)*(1-smooth((u-.50)/.18));slew=12*swing;
   if(u>=.48&&u<.70){transfer='load';transferProgress=(u-.48)/.22;}
 }
 // Lift at dump pad, lower before driving away. Transfer is illustrative within controller dump window.
 if(t>=dump&&t<returned){
   const u=(t-dump)/(returned-dump);
   bed=30*smooth(u/.30)*(1-smooth((u-.72)/.28));
   if(u>=.30&&u<.72){transfer='dump';transferProgress=(u-.30)/.42;}
 }
 return {boom,stick,bucket,slew,bed,transfer,transferProgress};
}
// Select an axis sign by whether a positive rotation raises a reference lever.
// Inputs are normalized scene-space candidate axis and vector from pivot to reference.
export function liftSign(axis,lever){
 if(![axis,lever].every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)))throw Error('invalid axis/lever');
 const n=Math.hypot(...axis),l=Math.hypot(...lever);
 if(n<1e-8||l<1e-8)return null;
 const vertical=(axis[2]*lever[0]-axis[0]*lever[2])/(n*l);
 return Math.abs(vertical)<.08?null:Math.sign(vertical);
}
