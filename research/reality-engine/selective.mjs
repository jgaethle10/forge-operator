// Conservative broad-phase acceleration for the existing CPU reference scene.
// Screen bounds enclose every projected box corner; pixels outside all bounds
// cannot hit any box. Ground and fog remain exact, not temporally approximated.
import {W,H,pose,intersect,render} from './depth-motion.mjs';
const boxes=[
 {id:2,min:[-2,0,12],max:[2,1.5,17],color:[180,55,44],moving:true},
 {id:3,min:[-10,0,20],max:[-5,7,30],color:[160,153,135]},
 {id:4,min:[5,0,26],max:[11,5,36],color:[130,145,155]},
 {id:5,min:[-9,0,43],max:[-4,9,51],color:[150,133,115]}
];
export function bounds(b,o,w,h){
 if(b.max[2]<=o[2])return null;
 if(b.min[2]<=o[2])return [0,0,w-1,h-1];
 let xs=[],ys=[];
 for(const x of [b.min[0],b.max[0]])for(const y of [b.min[1],b.max[1]])for(const z of [b.min[2],b.max[2]]){
 xs.push((x-o[0])/(z-o[2])*h+w/2-.5);
 ys.push(h*.43-.5-(y-o[1])/(z-o[2])*h);
 }
 return [Math.max(0,Math.floor(Math.min(...xs))-1),Math.max(0,Math.floor(Math.min(...ys))-1),Math.min(w-1,Math.ceil(Math.max(...xs))+1),Math.min(h-1,Math.ceil(Math.max(...ys))+1)];
}
export function selective(f,w=W,h=H){
 const {camera:o,offset}=pose(f),prev=pose(Math.max(0,f-1));
 const color=new Uint8ClampedArray(w*h*4),depth=new Float32Array(w*h),ids=new Uint8Array(w*h),motion=new Float32Array(w*h*2);
 const objects=boxes.map(b=>({...b,min:b.min.map((v,k)=>v+(k===0&&b.moving?offset:0)),max:b.max.map((v,k)=>v+(k===0&&b.moving?offset:0))})).map(b=>({...b,rect:bounds(b,o,w,h)}));
 let rays=0;
 for(let y=0;y<h;y++){
 const row=objects.filter(b=>b.rect&&y>=b.rect[1]&&y<=b.rect[3]);
 for(let x=0;x<w;x++){
 const i=y*w+x,d=[(x+.5-w/2)/h,(h*.43-y-.5)/h,1];
 let z=d[1]<0?-o[1]/d[1]:Infinity,id=Number.isFinite(z)?1:0,c=[125,178,218];
 for(const b of row){if(x<b.rect[0]||x>b.rect[2])continue;rays++;const t=intersect(o,d,b.min,b.max);if(t<z){z=t;id=b.id;c=b.color}}
 if(id===1){const gx=o[0]+d[0]*z,gz=o[2]+z;c=Math.abs(gx)<3.6?(Math.abs(gx)<.07&&Math.floor(gz/3)%2===0?[240,225,170]:[65,68,71]):[68,114,62]}
 if(id){const fog=Math.min(.7,z/140);c=c.map((v,k)=>Math.round(v*(1-fog)+[125,178,218][k]*fog))}
 color.set([...c,255],i*4);depth[i]=z;ids[i]=id;
 if(id){const worldX=o[0]+d[0]*z-(id===2?offset-prev.offset:0),worldY=o[1]+d[1]*z,worldZ=o[2]+z,oldZ=worldZ-prev.camera[2];
 if(oldZ>0){motion[2*i]=(worldX-prev.camera[0])/oldZ*h+w/2-.5-x;motion[2*i+1]=h*.43-.5-(worldY-prev.camera[1])/oldZ*h-y}}
 }}
 return {color,depth,ids,motion,rays,referenceRays:w*h*boxes.length};
}
export function compare(a,b){return ['color','depth','ids','motion'].every(k=>a[k].length===b[k].length&&a[k].every((v,i)=>Object.is(v,b[k][i])))}
export function benchmark(frames=[0,1,20,50,100,180,250,399],w=W,h=H){
 let fullMs=0,selectiveMs=0,rays=0,referenceRays=0,mismatches=0;
 for(const f of frames){let t=performance.now();const a=render(f,w,h);fullMs+=performance.now()-t;t=performance.now();const b=selective(f,w,h);selectiveMs+=performance.now()-t;rays+=b.rays;referenceRays+=b.referenceRays;if(!compare(a,b))mismatches++}
 return {frames:frames.length,width:w,height:h,fullMs,selectiveMs,rays,referenceRays,mismatches,method:'conservative screen-space broad phase; not temporal reconstruction'};
}
