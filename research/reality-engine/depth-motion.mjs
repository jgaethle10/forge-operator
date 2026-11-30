// Deterministic CPU ray casting reference; no external dependencies.
export const W=256,H=144;
const boxes=[
 {id:2,min:[-2,0,12],max:[2,1.5,17],color:[180,55,44],moving:true},
 {id:3,min:[-10,0,20],max:[-5,7,30],color:[160,153,135]},
 {id:4,min:[5,0,26],max:[11,5,36],color:[130,145,155]},
 {id:5,min:[-9,0,43],max:[-4,9,51],color:[150,133,115]}
];
export function pose(f){return {camera:[Math.sin(f/90)*1.2,2.5, f*.025],offset:Math.sin(f/35)*2}}
export function intersect(o,d,min,max){
 let near=0,far=Infinity;
 for(let k=0;k<3;k++){
  if(Math.abs(d[k])<1e-12){if(o[k]<min[k]||o[k]>max[k])return Infinity;continue}
  let a=(min[k]-o[k])/d[k],b=(max[k]-o[k])/d[k];
  if(a>b)[a,b]=[b,a];near=Math.max(near,a);far=Math.min(far,b);
  if(near>far)return Infinity;
 }
 return far>0?(near>0?near:far):Infinity;
}
export function render(f,w=W,h=H){
 const {camera:o,offset}=pose(f),prev=pose(Math.max(0,f-1));
 const color=new Uint8ClampedArray(w*h*4),depth=new Float32Array(w*h),ids=new Uint8Array(w*h),motion=new Float32Array(w*h*2);
 const objects=boxes.map(b=>({...b,min:b.min.map((v,k)=>v+(k===0&&b.moving?offset:0)),max:b.max.map((v,k)=>v+(k===0&&b.moving?offset:0))}));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,d=[(x+.5-w/2)/h,(h*.43-y-.5)/h,1];
  let z=d[1]<0?-o[1]/d[1]:Infinity,id=Number.isFinite(z)?1:0,c=[125,178,218];
  for(const b of objects){const t=intersect(o,d,b.min,b.max);if(t<z){z=t;id=b.id;c=b.color}}
  if(id===1){const gx=o[0]+d[0]*z,gz=o[2]+z;c=Math.abs(gx)<3.6?(Math.abs(gx)<.07&&Math.floor(gz/3)%2===0?[240,225,170]:[65,68,71]):[68,114,62]}
  if(id){const fog=Math.min(.7,z/140);c=c.map((v,k)=>Math.round(v*(1-fog)+[125,178,218][k]*fog))}
  color.set([...c,255],i*4);depth[i]=z;ids[i]=id;
  if(id){const worldX=o[0]+d[0]*z-(id===2?offset-prev.offset:0),worldY=o[1]+d[1]*z,worldZ=o[2]+z,oldZ=worldZ-prev.camera[2];
   if(oldZ>0){motion[2*i]=(worldX-prev.camera[0])/oldZ*h+w/2-.5-x;motion[2*i+1]=h*.43-.5-(worldY-prev.camera[1])/oldZ*h-y}
  }
 }
 return {color,depth,ids,motion};
}
export function classify(current,previous,w=W,h=H){
 let candidate=0,rejected=0,exact=0;
 for(let i=0;i<w*h;i++){
  const x=Math.round(i%w+current.motion[2*i]),y=Math.round(Math.floor(i/w)+current.motion[2*i+1]);
  if(!current.ids[i]||x<0||x>=w||y<0||y>=h){rejected++;continue}
  const j=y*w+x;
  if(current.ids[i]!==previous.ids[j]||Math.abs(current.depth[i]-previous.depth[j])>.15){rejected++;continue}
  candidate++;
  if([0,1,2,3].every(k=>current.color[i*4+k]===previous.color[j*4+k]))exact++;
 }
 return {candidate,rejected,exact,total:w*h};
}
