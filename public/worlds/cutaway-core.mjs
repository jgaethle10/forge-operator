// Evercraft Worlds experimental geometry adapter. No render or engineering certification.
// Triangle positions are in world units; retain dot(unitNormal, p) >= offset.
// Section edges are uncapped and may require deduplication. No physical-force inference.
export function sectionTriangles(vertices, normal, offset) {
  if (!Array.isArray(vertices) || vertices.length % 9 || vertices.length > 900000 || !vertices.every(Number.isFinite)) throw Error("invalid triangle list");
  if (!Array.isArray(normal) || normal.length !== 3 || !normal.every(Number.isFinite) || !Number.isFinite(offset)) throw Error("invalid plane");
  const norm = Math.hypot(...normal);
  if (norm < 1e-12 || !Number.isFinite(norm)) throw Error("zero plane normal");
  const n = normal.map(v => v / norm);
  const distance = p => p.reduce((a,v,i)=>a+v*n[i],0)-offset;
  const triangles=[], segments=[];
  for(let k=0;k<vertices.length;k+=9){
    const pts=[vertices.slice(k,k+3),vertices.slice(k+3,k+6),vertices.slice(k+6,k+9)];
    const polygon=[], crossings=[];
    for(let j=0;j<3;j++){
      const a=pts[j],b=pts[(j+1)%3],da=distance(a),db=distance(b);
      if(da>=0)polygon.push(a);
      if((da>0&&db<0)||(da<0&&db>0)){
        const t=da/(da-db),p=a.map((v,i)=>v+t*(b[i]-v));
        polygon.push(p);crossings.push(p);
      }else if(da===0&&db!==0){crossings.push(a);}
      else if(da!==0&&db===0){crossings.push(b);}
    }
    for(let i=1;i+1<polygon.length;i++){
      const [a,b,c]=[polygon[0],polygon[i],polygon[i+1]];
      const u=b.map((v,j)=>v-a[j]),v=c.map((x,j)=>x-a[j]);
      const area=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);
      if(area>1e-12)triangles.push(...a,...b,...c);
    }
    const unique=crossings.filter((p,i)=>crossings.findIndex(q=>p.every((v,j)=>Math.abs(v-q[j])<1e-9))===i);
    if(unique.length===2)segments.push(...unique[0],...unique[1]);
  }
  return {triangles,sectionSegments:segments,sectionCapped:false};
}

// Authored component offsets and local annotation anchors, translation only.
export function assemblyFrame(parts, progress){
  if(!Array.isArray(parts)||parts.length>2000||!Number.isFinite(progress)||progress<0||progress>1)throw Error("invalid assembly frame");
  const ids=new Set();
  const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  return parts.map(p=>{
    if(!p||typeof p.id!=="string"||!p.id||ids.has(p.id)||!vector(p.origin)||!vector(p.explodeOffset)||!vector(p.anchor))throw Error("invalid component");
    ids.add(p.id);
    const t=progress*progress*(3-2*progress);
    const translation=p.origin.map((v,i)=>v+t*p.explodeOffset[i]);
    return {id:p.id,translation,worldAnchor:p.anchor.map((v,i)=>v+translation[i])};
  });
}
