import React, { useEffect, useMemo, useRef, useState } from 'react';
import './world-forge.css';
import { quaternionToEulerDegrees, worldForgeWorldPosition, worldWorldForgeMatrix } from '../systemia/media-studio/world-forge-transform.js';

type Vec3={x:number;y:number;z:number};
type Quaternion={x:number;y:number;z:number;w:number};
type Transform={position:Vec3;rotationDeg:Vec3;rotationQuaternion?:Quaternion;scale:Vec3};
type ForgeNode={
  id:string;
  name:string;
  kind:string;
  parentId?:string;
  transform:Transform;
  materialIds?:string[];
  visible?:boolean;
  locked?:boolean;
  geometry?:{
    kind:string;
    primitive?:string;
    assetId?:string;
    mesh?:{
      vertices:Vec3[];
      faces:number[][];
    };
  };
  camera?:{
    projection:string;
    focalLengthMm?:number;
    sensorWidthMm?:number;
    lookAt?:Vec3;
    near?:number;
    far?:number;
  };
  light?:{type:string;intensity:number;color:[number,number,number]};
};
type ForgeAsset={id:string;kind:string;metadata?:Record<string,unknown>};
type ForgeMaterial={id:string;name:string;baseColor:[number,number,number,number];metallic?:number;roughness?:number;emissive?:[number,number,number];alphaMode?:'OPAQUE'|'MASK'|'BLEND';alphaCutoff?:number;doubleSided?:boolean;metadata?:Record<string,unknown>};
type ForgeProject={
  schema:string;
  id:string;
  title:string;
  version:number;
  nodes:ForgeNode[];
  assets:ForgeAsset[];
  materials:ForgeMaterial[];
};
type ForgeOperation=
  |{type:'set_transform';nodeId:string;transform:Partial<Transform>}
  |{type:'set_visibility';nodeId:string;visible:boolean}
  |{type:'set_camera';nodeId:string;camera:Partial<NonNullable<ForgeNode['camera']>>}
  |{type:'add_node';node:ForgeNode}
  |{type:'remove_node';nodeId:string;allowDestructive?:boolean};

type MutationReceipt={
  versionBefore:number;
  versionAfter:number;
  digestBefore:string;
  digestAfter:string;
  inverseOperations:ForgeOperation[];
  rejectedOperations:Array<{index:number;reason:string}>;
};

type MutationResponse={
  success:boolean;
  result?:{
    status:'completed'|'blocked';
    project:ForgeProject;
    receipt:MutationReceipt;
    validation:{digest:string;warnings:string[]};
  };
  error?:string;
};

const AXIS_STEP=.25;
const WORLD_FORGE_STORAGE_KEY='evercraft.fallen.world-forge.active-project.v1';

function rad(value:number){return value*Math.PI/180;}
function mat4Multiply(a:Float32Array,b:Float32Array){
  const out=new Float32Array(16);
  for(let c=0;c<4;c+=1){
    for(let r=0;r<4;r+=1){
      out[c*4+r]=
        a[0*4+r]*b[c*4+0]+
        a[1*4+r]*b[c*4+1]+
        a[2*4+r]*b[c*4+2]+
        a[3*4+r]*b[c*4+3];
    }
  }
  return out;
}
function mat4Perspective(fovRad:number,aspect:number,near:number,far:number){
  const f=1/Math.tan(fovRad/2);
  const nf=1/(near-far);
  const out=new Float32Array(16);
  out[0]=f/aspect;
  out[5]=f;
  out[10]=(far+near)*nf;
  out[11]=-1;
  out[14]=2*far*near*nf;
  return out;
}
function normalize(v:number[]){
  const len=Math.hypot(v[0],v[1],v[2])||1;
  return [v[0]/len,v[1]/len,v[2]/len];
}
function cross(a:number[],b:number[]){
  return [
    a[1]*b[2]-a[2]*b[1],
    a[2]*b[0]-a[0]*b[2],
    a[0]*b[1]-a[1]*b[0],
  ];
}
function dot(a:number[],b:number[]){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function mat4LookAt(eye:number[],center:number[],up:number[]){
  const z=normalize([eye[0]-center[0],eye[1]-center[1],eye[2]-center[2]]);
  const x=normalize(cross(up,z));
  const y=cross(z,x);
  return new Float32Array([
    x[0],y[0],z[0],0,
    x[1],y[1],z[1],0,
    x[2],y[2],z[2],0,
    -dot(x,eye),-dot(y,eye),-dot(z,eye),1,
  ]);
}

const CUBE_LINES=new Float32Array([
  -1,-1,-1, 1,-1,-1, 1,-1,-1, 1,1,-1, 1,1,-1, -1,1,-1, -1,1,-1, -1,-1,-1,
  -1,-1,1, 1,-1,1, 1,-1,1, 1,1,1, 1,1,1, -1,1,1, -1,1,1, -1,-1,1,
  -1,-1,-1, -1,-1,1, 1,-1,-1, 1,-1,1, 1,1,-1, 1,1,1, -1,1,-1, -1,1,1,
].map(value=>value*.5));

function assetEditableMesh(project:ForgeProject,assetId:string){
  const asset=project.assets.find(item=>item.id===assetId);
  const geometry=asset?.metadata?.worldEngineGeometry as Record<string,unknown>|undefined;
  const positions=geometry?.positions;
  if(!Array.isArray(positions)||positions.length<9||positions.length%3!==0) return null;
  const vertices:Vec3[]=[];
  for(let index=0;index<positions.length;index+=3){
    const x=positions[index],y=positions[index+1],z=positions[index+2];
    if(![x,y,z].every(value=>typeof value==='number'&&Number.isFinite(value))) return null;
    vertices.push({x:Number(x),y:Number(y),z:Number(z)});
  }
  const rawIndices=geometry.indices;
  const indices=Array.isArray(rawIndices)?rawIndices.map(Number):Array.from({length:vertices.length},(_,index)=>index);
  if(indices.length<3||indices.length%3!==0||indices.some(index=>!Number.isInteger(index)||index<0||index>=vertices.length)) return null;
  const faces:number[][]=[];
  for(let index=0;index<indices.length;index+=3) faces.push([indices[index],indices[index+1],indices[index+2]]);
  return {vertices,faces};
}

function editableMeshLines(node:ForgeNode,project:ForgeProject){
  const mesh=node.geometry?.kind==='editable_mesh'
    ? node.geometry.mesh
    : node.geometry?.kind==='asset'&&node.geometry.assetId
      ? assetEditableMesh(project,node.geometry.assetId)
      : undefined;
  if(!mesh) return CUBE_LINES;
  const values:number[]=[];
  const seen=new Set<string>();
  for(const face of mesh.faces){
    for(let i=0;i<face.length;i+=1){
      const a=face[i];
      const b=face[(i+1)%face.length];
      const key=a<b?`${a}:${b}`:`${b}:${a}`;
      if(seen.has(key)) continue;
      seen.add(key);
      const va=mesh.vertices[a];
      const vb=mesh.vertices[b];
      if(!va||!vb) continue;
      values.push(va.x,va.y,va.z,vb.x,vb.y,vb.z);
    }
  }
  return new Float32Array(values);
}

function nodeDepth(project:ForgeProject,node:ForgeNode){
  const byId=new Map(project.nodes.map(item=>[item.id,item]));
  let depth=0;
  let parent=node.parentId?byId.get(node.parentId):undefined;
  const seen=new Set<string>([node.id]);
  while(parent){
    if(seen.has(parent.id)) break;
    seen.add(parent.id);
    depth++;
    parent=parent.parentId?byId.get(parent.parentId):undefined;
  }
  return depth;
}

function buildGrid(){
  const values:number[]=[];
  for(let i=-10;i<=10;i+=1){
    values.push(-10,i,0,10,i,0);
    values.push(i,-10,0,i,10,0);
  }
  return new Float32Array(values);
}
const GRID_LINES=buildGrid();

function compileShader(gl:WebGL2RenderingContext,type:number,source:string){
  const shader=gl.createShader(type);
  if(!shader) throw new Error('Could not create WebGL shader.');
  gl.shaderSource(shader,source);
  gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
    throw new Error(gl.getShaderInfoLog(shader)||'WebGL shader compile failed.');
  }
  return shader;
}
function createProgram(gl:WebGL2RenderingContext){
  const vertex=compileShader(gl,gl.VERTEX_SHADER,`#version 300 es
    in vec3 aPosition;
    uniform mat4 uMvp;
    void main(){ gl_Position=uMvp*vec4(aPosition,1.0); }
  `);
  const fragment=compileShader(gl,gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    uniform vec4 uColor;
    out vec4 outColor;
    void main(){ outColor=uColor; }
  `);
  const program=gl.createProgram();
  if(!program) throw new Error('Could not create WebGL program.');
  gl.attachShader(program,vertex);
  gl.attachShader(program,fragment);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    throw new Error(gl.getProgramInfoLog(program)||'WebGL program link failed.');
  }
  return program;
}

function WorldViewport({
  project,
  selectedId,
  onSelect,
}:{
  project:ForgeProject;
  selectedId:string;
  onSelect:(nodeId:string)=>void;
}){
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const [orbit,setOrbit]=useState({yaw:-38,pitch:28,distance:12});
  const dragRef=useRef<{x:number;y:number;moved:boolean}|null>(null);

  const meshNodes=useMemo(
    ()=>project.nodes.filter(node=>node.kind==='mesh'&&node.visible!==false),
    [project],
  );

  useEffect(()=>{
    const canvas=canvasRef.current;
    if(!canvas) return;
    const gl=canvas.getContext('webgl2',{antialias:true});
    if(!gl) return;

    const program=createProgram(gl);
    const pos=gl.getAttribLocation(program,'aPosition');
    const uMvp=gl.getUniformLocation(program,'uMvp');
    const uColor=gl.getUniformLocation(program,'uColor');
    const buffer=gl.createBuffer();

    function resize(){
      const dpr=Math.min(2,window.devicePixelRatio||1);
      const width=Math.max(1,Math.round(canvas.clientWidth*dpr));
      const height=Math.max(1,Math.round(canvas.clientHeight*dpr));
      if(canvas.width!==width||canvas.height!==height){
        canvas.width=width;
        canvas.height=height;
      }
      gl!.viewport(0,0,width,height);
    }

    function drawVertices(vertices:Float32Array,mvp:Float32Array,color:[number,number,number,number]){
      gl!.bindBuffer(gl!.ARRAY_BUFFER,buffer);
      gl!.bufferData(gl!.ARRAY_BUFFER,vertices,gl!.STATIC_DRAW);
      gl!.enableVertexAttribArray(pos);
      gl!.vertexAttribPointer(pos,3,gl!.FLOAT,false,0,0);
      gl!.uniformMatrix4fv(uMvp,false,mvp);
      gl!.uniform4fv(uColor,color);
      gl!.drawArrays(gl!.LINES,0,vertices.length/3);
    }

    function render(){
      resize();
      gl!.enable(gl!.DEPTH_TEST);
      gl!.clearColor(.018,.021,.026,1);
      gl!.clear(gl!.COLOR_BUFFER_BIT|gl!.DEPTH_BUFFER_BIT);
      gl!.useProgram(program);

      const yaw=rad(orbit.yaw);
      const pitch=rad(orbit.pitch);
      const cp=Math.cos(pitch);
      const eye=[
        Math.sin(yaw)*cp*orbit.distance,
        -Math.cos(yaw)*cp*orbit.distance,
        Math.sin(pitch)*orbit.distance+1.25,
      ];
      const projection=mat4Perspective(rad(52),canvas.width/canvas.height,.05,200);
      const view=mat4LookAt(eye,[0,0,1],[0,0,1]);
      const vp=mat4Multiply(projection,view);

      drawVertices(GRID_LINES,vp,[.13,.16,.19,1]);

      for(const node of meshNodes){
        const mvp=mat4Multiply(vp,worldWorldForgeMatrix(project.nodes,node.id));
        const selected=node.id===selectedId;
        const locked=node.locked===true;
        const color:[number,number,number,number]=selected
          ? [.31,.75,1,1]
          : locked
            ? [.36,.39,.43,1]
            : [.72,.63,.39,1];
        drawVertices(editableMeshLines(node,project),mvp,color);
      }
    }

    render();
    return ()=>{
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  },[project,meshNodes,orbit,selectedId]);

  function approximatePick(clientX:number,clientY:number){
    const canvas=canvasRef.current;
    if(!canvas) return;
    const rect=canvas.getBoundingClientRect();
    const x=(clientX-rect.left)/rect.width*2-1;
    const y=1-(clientY-rect.top)/rect.height*2;
    const yaw=rad(orbit.yaw);
    const pitch=rad(orbit.pitch);
    const cp=Math.cos(pitch);
    const eye=[
      Math.sin(yaw)*cp*orbit.distance,
      -Math.cos(yaw)*cp*orbit.distance,
      Math.sin(pitch)*orbit.distance+1.25,
    ];
    const projection=mat4Perspective(rad(52),rect.width/rect.height,.05,200);
    const view=mat4LookAt(eye,[0,0,1],[0,0,1]);
    const vp=mat4Multiply(projection,view);

    let best:{id:string;distance:number}|null=null;
    for(const node of meshNodes){
      const p=worldForgeWorldPosition(project.nodes,node.id);
      const px=vp[0]*p.x+vp[4]*p.y+vp[8]*p.z+vp[12];
      const py=vp[1]*p.x+vp[5]*p.y+vp[9]*p.z+vp[13];
      const pw=vp[3]*p.x+vp[7]*p.y+vp[11]*p.z+vp[15];
      if(pw<=0) continue;
      const nx=px/pw;
      const ny=py/pw;
      const distance=Math.hypot(nx-x,ny-y);
      if(distance<.16&&(!best||distance<best.distance)) best={id:node.id,distance};
    }
    if(best) onSelect(best.id);
  }

  return <div className="wf-viewport-wrap">
    <canvas
      ref={canvasRef}
      className="wf-viewport"
      onPointerDown={(event)=>{
        dragRef.current={x:event.clientX,y:event.clientY,moved:false};
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event)=>{
        const drag=dragRef.current;
        if(!drag) return;
        const dx=event.clientX-drag.x;
        const dy=event.clientY-drag.y;
        if(Math.abs(dx)+Math.abs(dy)>3) drag.moved=true;
        drag.x=event.clientX;
        drag.y=event.clientY;
        if(drag.moved){
          setOrbit(current=>({
            ...current,
            yaw:current.yaw-dx*.32,
            pitch:Math.max(-75,Math.min(78,current.pitch+dy*.28)),
          }));
        }
      }}
      onPointerUp={(event)=>{
        const drag=dragRef.current;
        dragRef.current=null;
        if(drag&&!drag.moved) approximatePick(event.clientX,event.clientY);
      }}
      onWheel={(event)=>{
        event.preventDefault();
        setOrbit(current=>({
          ...current,
          distance:Math.max(3,Math.min(40,current.distance+event.deltaY*.012)),
        }));
      }}
    />
    <div className="wf-view-badge">WEBGL2 VIEWPORT</div>
    <div className="wf-view-help">Drag to orbit · wheel to zoom · click object to select</div>
  </div>;
}

function NumberField({
  label,value,onCommit,step=.1,
}:{label:string;value:number;onCommit:(value:number)=>void;step?:number}){
  const [draft,setDraft]=useState(String(Number(value.toFixed(3))));
  useEffect(()=>setDraft(String(Number(value.toFixed(3)))),[value]);
  return <label className="wf-number">
    <span>{label}</span>
    <input
      type="number"
      step={step}
      value={draft}
      onChange={event=>setDraft(event.target.value)}
      onBlur={()=>{
        const next=Number(draft);
        if(Number.isFinite(next)&&next!==value) onCommit(next);
        else setDraft(String(Number(value.toFixed(3))));
      }}
      onKeyDown={event=>{
        if(event.key==='Enter') event.currentTarget.blur();
      }}
    />
  </label>;
}

export default function WorldForgeEditor(){
  const [project,setProject]=useState<ForgeProject|null>(null);
  const [digest,setDigest]=useState('');
  const [selectedId,setSelectedId]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [receipts,setReceipts]=useState<MutationReceipt[]>([]);
  const [undoStack,setUndoStack]=useState<ForgeOperation[][]>([]);
  const [command,setCommand]=useState('');
  const [commandNote,setCommandNote]=useState('');
  const [shotDigest,setShotDigest]=useState('');
  const [nativePreview,setNativePreview]=useState<{svg:string;sha:string;renderer:string;solid:boolean}|null>(null);
  const [meshFaceIndex,setMeshFaceIndex]=useState(1);
  const [meshAmount,setMeshAmount]=useState(.25);
  const [snapshotState,setSnapshotState]=useState<'loading'|'saved'|'dirty'>('loading');
  const importInputRef=useRef<HTMLInputElement>(null);
  const gltfInputRef=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    let active=true;

    async function validateCandidate(candidate:ForgeProject){
      const response=await fetch('/api/fallen/world-forge/validate',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({project:candidate}),
      });
      const payload=await response.json();
      if(!response.ok||!payload.validation||payload.validation.status!=='accepted'){
        throw new Error(payload.validation?.errors?.join(', ')||payload.error||'World Forge project validation failed.');
      }
      return payload.validation.digest as string;
    }

    async function boot(){
      const response=await fetch('/api/fallen/world-forge/starter');
      const payload=await response.json();
      if(!response.ok||!payload.success) throw new Error(payload.error||'Could not load World Forge.');

      let nextProject=payload.project as ForgeProject;
      let nextDigest=payload.validation.digest as string;

      try{
        const stored=window.localStorage.getItem(WORLD_FORGE_STORAGE_KEY);
        if(stored){
          const candidate=JSON.parse(stored) as ForgeProject;
          nextDigest=await validateCandidate(candidate);
          nextProject=candidate;
        }
      }catch{
        window.localStorage.removeItem(WORLD_FORGE_STORAGE_KEY);
      }

      if(!active) return;
      setProject(nextProject);
      setDigest(nextDigest);
      setSnapshotState('saved');
      const first=nextProject.nodes.find((node:ForgeNode)=>node.kind==='mesh'&&!node.locked);
      setSelectedId(first?.id||nextProject.nodes[0]?.id||'');
    }

    void boot().catch(err=>active&&setError(err instanceof Error?err.message:String(err)));
    return ()=>{active=false;};
  },[]);

  useEffect(()=>{
    if(!project) return;
    setSnapshotState('dirty');
    const timer=window.setTimeout(()=>{
      try{
        const serialized=JSON.stringify(project);
        if(serialized.length>4_000_000){
          setSnapshotState('dirty');
          setCommandNote('Large imported scene is in memory. Export the project to preserve it outside the browser snapshot limit.');
          return;
        }
        window.localStorage.setItem(WORLD_FORGE_STORAGE_KEY,serialized);
        setSnapshotState('saved');
      }catch{
        setSnapshotState('dirty');
        setCommandNote('Browser snapshot storage is full. Export the project to preserve this scene.');
      }
    },250);
    return ()=>window.clearTimeout(timer);
  },[project]);

  const selected=project?.nodes.find(node=>node.id===selectedId)||null;

  function selectDefaultNode(nextProject:ForgeProject){
    const first=nextProject.nodes.find(node=>node.kind==='mesh'&&!node.locked);
    setSelectedId(first?.id||nextProject.nodes[0]?.id||'');
  }

  async function validateAndAdoptProject(candidate:ForgeProject,sourceLabel:string){
    setBusy(true);
    setError('');
    try{
      const response=await fetch('/api/fallen/world-forge/validate',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({project:candidate}),
      });
      const payload=await response.json();
      if(!response.ok||!payload.validation||payload.validation.status!=='accepted'){
        throw new Error(payload.validation?.errors?.join(', ')||payload.error||'World Forge project validation failed.');
      }
      setProject(candidate);
      setDigest(payload.validation.digest);
      setReceipts([]);
      setUndoStack([]);
      setNativePreview(null);
      setShotDigest('');
      selectDefaultNode(candidate);
      setCommandNote(`${sourceLabel} loaded at v${candidate.version}. Scene validation accepted.`);
      try{
        const serialized=JSON.stringify(candidate);
        if(serialized.length<=4_000_000){
          window.localStorage.setItem(WORLD_FORGE_STORAGE_KEY,serialized);
          setSnapshotState('saved');
        }else{
          setSnapshotState('dirty');
          setCommandNote('Imported scene exceeds the browser snapshot limit. Export the project to preserve it.');
        }
      }catch{
        setSnapshotState('dirty');
        setCommandNote('Browser snapshot storage is full. Export the project to preserve this scene.');
      }
    }catch(err){
      setError(err instanceof Error?err.message:String(err));
    }finally{
      setBusy(false);
    }
  }

  function exportProject(){
    if(!project) return;
    const blob=new Blob([JSON.stringify(project,null,2)+'\n'],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const anchor=document.createElement('a');
    anchor.href=url;
    anchor.download=`${project.id}-v${project.version}.world-forge.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setCommandNote(`Exported ${project.title} v${project.version} with digest ${digest.slice(0,12)}.`);
  }

  async function importProject(file:File){
    try{
      const parsed=JSON.parse(await file.text()) as ForgeProject;
      await validateAndAdoptProject(parsed,file.name);
    }catch(err){
      setError(err instanceof Error?err.message:'World Forge project import failed.');
    }
  }

  async function importGltfFile(file:File){
    if(file.size>4*1024*1024){
      setError('glTF/GLB import is limited to 4 MB in the browser intake. Use the local Media Studio pipeline for larger source files.');
      return;
    }
    setBusy(true);
    setError('');
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      let binary='';
      for(let offset=0;offset<bytes.length;offset+=0x8000){
        binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(bytes.length,offset+0x8000)));
      }
      const sourceBase64=btoa(binary);
      const response=await fetch('/api/fallen/world-forge/import-gltf',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          sourceBase64,
          sourceRef:`browser-upload:${file.name}`,
          rightsState:'unknown',
          license:'unknown'
        })
      });
      const payload=await response.json();
      if(!response.ok||!payload.success||!payload.project){
        throw new Error(payload.error||payload.validation?.errors?.join(', ')||'glTF/GLB import failed.');
      }
      await validateAndAdoptProject(payload.project,file.name);
      const unsupported=(payload.receipt?.unsupportedFeatures??[]) as string[];
      setCommandNote(`Imported ${payload.receipt?.sceneCount??0} scene(s), ${payload.receipt?.meshInstanceCount??0} mesh instances. ${unsupported.length?`Not imported: ${unsupported.join(', ')}.`:'Scene import complete.'}`);
    }catch(err){
      setError(err instanceof Error?err.message:'glTF/GLB import failed.');
    }finally{
      setBusy(false);
    }
  }

  async function resetProject(){
    if(busy) return;
    setBusy(true);
    setError('');
    try{
      const response=await fetch('/api/fallen/world-forge/starter');
      const payload=await response.json();
      if(!response.ok||!payload.success) throw new Error(payload.error||'Could not reset World Forge.');
      window.localStorage.removeItem(WORLD_FORGE_STORAGE_KEY);
      setProject(payload.project);
      setDigest(payload.validation.digest);
      setReceipts([]);
      setUndoStack([]);
      setNativePreview(null);
      setShotDigest('');
      selectDefaultNode(payload.project);
      setCommandNote('Reset to the validated World Forge starter scene.');
      setSnapshotState('saved');
    }catch(err){
      setError(err instanceof Error?err.message:String(err));
    }finally{
      setBusy(false);
    }
  }

  async function mutate(operations:ForgeOperation[],recordUndo=true){
    if(!project||busy) return;
    setBusy(true);
    setError('');
    try{
      const response=await fetch('/api/fallen/world-forge/mutate',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          project,
          operations,
          expectedVersion:project.version,
        }),
      });
      const payload=await response.json() as MutationResponse;
      if(!response.ok||!payload.success||!payload.result){
        const reason=payload.result?.receipt.rejectedOperations?.[0]?.reason;
        throw new Error(reason||payload.error||'World Forge mutation was blocked.');
      }
      setProject(payload.result.project);
      setDigest(payload.result.validation.digest);
      setReceipts(current=>[payload.result!.receipt,...current].slice(0,12));
      if(recordUndo&&payload.result.receipt.inverseOperations.length){
        setUndoStack(current=>[...current,payload.result!.receipt.inverseOperations].slice(-50));
      }
    }catch(err){
      setError(err instanceof Error?err.message:String(err));
    }finally{
      setBusy(false);
    }
  }

  function transformPatch(group:'position'|'rotationDeg'|'scale',axis:keyof Vec3,value:number){
    if(!selected) return;
    const current=group==='rotationDeg'&&selected.transform.rotationQuaternion
      ? quaternionToEulerDegrees(selected.transform.rotationQuaternion)
      : selected.transform[group];
    mutate([{
      type:'set_transform',
      nodeId:selected.id,
      transform:{[group]:{...current,[axis]:value}},
    } as ForgeOperation]);
  }

  function nudge(axis:keyof Vec3,amount:number){
    if(!selected) return;
    const next=selected.transform.position[axis]+amount;
    transformPatch('position',axis,next);
  }

  function cameraPatch(patch:Partial<NonNullable<ForgeNode['camera']>>){
    if(!selected||selected.kind!=='camera'||!selected.camera) return;
    mutate([{
      type:'set_camera',
      nodeId:selected.id,
      camera:patch,
    }]);
  }

  function addCube(){
    if(!project) return;
    const index=project.nodes.filter(node=>node.kind==='mesh').length+1;
    const id=`cube-${Date.now().toString(36)}`;
    const node:ForgeNode={
      id,
      name:`Cube ${index}`,
      kind:'mesh',
      transform:{
        position:{x:0,y:0,z:1.5+index*.2},
        rotationDeg:{x:0,y:0,z:0},
        scale:{x:1,y:1,z:1},
      },
      geometry:{kind:'primitive',primitive:'cube'},
      visible:true,
    };
    mutate([{type:'add_node',node}]).then(()=>setSelectedId(id));
  }

  async function undo(){
    const inverse=undoStack[undoStack.length-1];
    if(!inverse?.length) return;
    setUndoStack(current=>current.slice(0,-1));
    await mutate(inverse,false);
  }

  async function renderNativePreview(solid=false){
    if(!project||busy) return;
    setBusy(true);
    setError('');
    try{
      const endpoint=solid
        ? '/api/fallen/world-forge/native-solid-preview'
        : '/api/fallen/world-forge/native-preview';
      const response=await fetch(endpoint,{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({project,renderIntentId:'preview'}),
      });
      const payload=await response.json();
      if(!response.ok||!payload.success||!payload.preview){
        throw new Error(payload.error||'Native World Forge preview failed.');
      }
      setNativePreview({
        svg:payload.preview.svg,
        sha:payload.preview.receipt.svgSha256,
        renderer:payload.preview.receipt.renderer,
        solid,
      });
      setCommandNote(`Rendered by ${payload.preview.receipt.renderer}. Production authority remains off.`);
    }catch(err){
      setError(err instanceof Error?err.message:String(err));
    }finally{
      setBusy(false);
    }
  }

  async function bindCinematicShot(){
    if(!project||busy) return;
    setBusy(true);
    setError('');
    try{
      const response=await fetch('/api/fallen/world-forge/cinematic-shot',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          project,
          renderIntentId:'preview',
          shotId:`${project.id}-shot-v${project.version}`,
        }),
      });
      const payload=await response.json();
      if(!response.ok||!payload.success||!payload.shot){
        throw new Error(payload.error||'Could not bind this world into a cinematic shot.');
      }
      setShotDigest(payload.shot.digest);
      setCommandNote(`Cinematic shot bound at world v${project.version}. Tournament required after render.`);
    }catch(err){
      setError(err instanceof Error?err.message:String(err));
    }finally{
      setBusy(false);
    }
  }

  async function executePlannedCommand(instruction:string,clearComposer=false){
    if(!project||!instruction.trim()||busy) return;
    setBusy(true);
    setError('');
    setCommandNote('');
    try{
      const response=await fetch('/api/fallen/world-forge/command-plan',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          project,
          instruction,
          selectedNodeId:selectedId||undefined,
        }),
      });
      const payload=await response.json();
      if(!response.ok||!payload.plan||payload.plan.status!=='accepted'){
        throw new Error(payload.plan?.explanation||payload.error||'World Forge could not compile that command.');
      }
      const plan=payload.plan;
      setCommandNote(plan.explanation);
      setBusy(false);
      await mutate(plan.operations);
      if(clearComposer) setCommand('');
    }catch(err){
      setError(err instanceof Error?err.message:String(err));
      setBusy(false);
    }
  }

  async function runCommand(){
    await executePlannedCommand(command,true);
  }

  if(!project){
    return <main className="wf-shell wf-loading">
      <div className="wf-kicker">FALLEN // WORLD FORGE</div>
      <h1>Booting spatial world…</h1>
      {error&&<div className="wf-error">{error}</div>}
    </main>;
  }

  return <main className="wf-app">
    <header className="wf-topbar">
      <div>
        <div className="wf-kicker">FALLEN // WORLD FORGE</div>
        <strong>{project.title}</strong>
      </div>
      <div className="wf-top-meta">
        <span>v{project.version}</span>
        <span title={digest}>{digest.slice(0,10)}</span>
        <span title="Local project snapshot">{snapshotState==='saved'?'SAVED':'DIRTY'}</span>
        <button onClick={undo} disabled={!undoStack.length||busy}>Undo</button>
        <button onClick={addCube} disabled={busy}>+ Cube</button>
        <button onClick={exportProject} disabled={busy}>Export</button>
        <button onClick={()=>importInputRef.current?.click()} disabled={busy}>Import Project</button>
        <button onClick={()=>gltfInputRef.current?.click()} disabled={busy}>Import glTF / GLB</button>
        <button onClick={()=>void resetProject()} disabled={busy}>Reset</button>
        <input
          ref={importInputRef}
          className="wf-hidden-input"
          type="file"
          accept=".json,application/json"
          onChange={event=>{
            const file=event.currentTarget.files?.[0];
            event.currentTarget.value='';
            if(file) void importProject(file);
          }}
        />
        <input
          ref={gltfInputRef}
          className="wf-hidden-input"
          type="file"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          onChange={event=>{
            const file=event.currentTarget.files?.[0];
            event.currentTarget.value='';
            if(file) void importGltfFile(file);
          }}
        />
        <button onClick={()=>void renderNativePreview(false)} disabled={busy}>Wireframe</button>
        <button onClick={()=>void renderNativePreview(true)} disabled={busy}>Solid Render</button>
        <button onClick={()=>void bindCinematicShot()} disabled={busy}>Bind Shot</button>
      </div>
    </header>

    <section className="wf-workspace">
      <aside className="wf-panel wf-outliner">
        <div className="wf-panel-title">Scene</div>
        {project.nodes.map(node=><button
          key={node.id}
          className={`wf-node ${node.id===selectedId?'selected':''}`}
          style={{paddingLeft:`${10+nodeDepth(project,node)*14}px`}}
          onClick={()=>setSelectedId(node.id)}
        >
          <span className="wf-node-icon">{node.kind==='camera'?'CAM':node.kind==='light'?'LGT':node.kind==='mesh'?'GEO':'OBJ'}</span>
          <span>{node.name}</span>
          {node.locked&&<span className="wf-lock">LOCK</span>}
        </button>)}
      </aside>

      <section className="wf-stage">
        <WorldViewport project={project} selectedId={selectedId} onSelect={setSelectedId}/>
        <form
          className="wf-commandbar"
          onSubmit={event=>{
            event.preventDefault();
            void runCommand();
          }}
        >
          <span>⌘</span>
          <input
            value={command}
            onChange={event=>setCommand(event.target.value)}
            placeholder={selected?`Tell World Forge what to do with ${selected.name}…`:'Select an object, then give World Forge a command…'}
            disabled={busy}
          />
          <button disabled={busy||!command.trim()}>Apply</button>
          {commandNote&&<small>{commandNote}</small>}
        </form>
        {nativePreview&&<div className="wf-native-preview">
          <div>
            <strong>{nativePreview.solid?'EVERCRAFT NATIVE SOLID':'EVERCRAFT NATIVE WIREFRAME'}</strong>
            <span>{nativePreview.renderer} · {nativePreview.sha.slice(0,12)}</span>
            <button onClick={()=>setNativePreview(null)}>×</button>
          </div>
          <img
            alt={nativePreview.solid?'World Forge native solid render':'World Forge native wireframe render'}
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(nativePreview.svg)}`}
          />
          <small>{nativePreview.solid?'Filled faces + material color + basic scene lighting':'Wireframe geometry'} · production render authority OFF</small>
        </div>}
        {error&&<div className="wf-error wf-floating-error">{error}</div>}
        {busy&&<div className="wf-busy">Applying scene operation…</div>}
      </section>

      <aside className="wf-panel wf-inspector">
        <div className="wf-panel-title">Inspector</div>
        {selected ? <>
          <div className="wf-selected-name">
            <span>{selected.kind}</span>
            <strong>{selected.name}</strong>
            <small>{selected.id}</small>
          </div>

          <fieldset disabled={selected.locked||busy}>
            <legend>Position</legend>
            <div className="wf-fields">
              {(['x','y','z'] as const).map(axis=><NumberField
                key={axis}
                label={axis.toUpperCase()}
                value={selected.transform.position[axis]}
                onCommit={value=>transformPatch('position',axis,value)}
              />)}
            </div>
            <div className="wf-nudges">
              {(['x','y','z'] as const).map(axis=><div key={axis}>
                <button onClick={()=>nudge(axis,-AXIS_STEP)}>-{axis.toUpperCase()}</button>
                <button onClick={()=>nudge(axis,AXIS_STEP)}>+{axis.toUpperCase()}</button>
              </div>)}
            </div>
          </fieldset>

          <fieldset disabled={selected.locked||busy}>
            <legend>Rotation</legend>
            <div className="wf-fields">
              {(['x','y','z'] as const).map(axis=><NumberField
                key={axis}
                label={axis.toUpperCase()}
                value={(selected.transform.rotationQuaternion?quaternionToEulerDegrees(selected.transform.rotationQuaternion):selected.transform.rotationDeg)[axis]}
                step={1}
                onCommit={value=>transformPatch('rotationDeg',axis,value)}
              />)}
            </div>
          </fieldset>

          <fieldset disabled={selected.locked||busy}>
            <legend>Scale</legend>
            <div className="wf-fields">
              {(['x','y','z'] as const).map(axis=><NumberField
                key={axis}
                label={axis.toUpperCase()}
                value={selected.transform.scale[axis]}
                onCommit={value=>transformPatch('scale',axis,Math.max(.01,value))}
              />)}
            </div>
          </fieldset>

          {selected.kind==='mesh'&&(selected.materialIds??[]).map((materialId,index)=>{
            const material=project.materials.find(item=>item.id===materialId);
            if(!material) return null;
            const textureRefs=material.metadata?.gltfTextureRefs as Record<string,unknown>|undefined;
            return <fieldset key={materialId}>
              <legend>Material {index+1}</legend>
              <div className="wf-material-inspector">
                <strong>{material.name}</strong>
                <span>Base color · {material.baseColor.map(value=>Number(value.toFixed(3))).join(', ')}</span>
                <span>Metallic · {Number((material.metallic??0).toFixed(3))}</span>
                <span>Roughness · {Number((material.roughness??1).toFixed(3))}</span>
                <span>Alpha · {material.alphaMode??'OPAQUE'}</span>
                <span>Double-sided · {material.doubleSided?'Yes':'No'}</span>
                {textureRefs&&Object.keys(textureRefs).length>0&&<small>Texture references preserved · image decoding pending</small>}
              </div>
            </fieldset>;
          })}

          {selected.kind==='camera'&&selected.camera&&<fieldset disabled={selected.locked||busy}>
            <legend>Camera</legend>
            <div className="wf-camera-grid">
              <NumberField
                label="MM"
                value={selected.camera.focalLengthMm??50}
                step={1}
                onCommit={value=>cameraPatch({focalLengthMm:Math.max(1,value)})}
              />
              <NumberField
                label="S"
                value={selected.camera.sensorWidthMm??36}
                step={1}
                onCommit={value=>cameraPatch({sensorWidthMm:Math.max(1,value)})}
              />
            </div>
            <div className="wf-camera-look">
              <span>Look at</span>
              <div className="wf-fields">
                {(['x','y','z'] as const).map(axis=><NumberField
                  key={axis}
                  label={axis.toUpperCase()}
                  value={(selected.camera?.lookAt??{x:0,y:0,z:0})[axis]}
                  onCommit={value=>cameraPatch({
                    lookAt:{...(selected.camera?.lookAt??{x:0,y:0,z:0}),[axis]:value},
                  })}
                />)}
              </div>
            </div>
          </fieldset>}

          {selected.kind==='mesh'&&<fieldset className="wf-mesh-tools" disabled={selected.locked||busy}>
            <legend>Mesh / Edit</legend>
            <div className="wf-mesh-stats">
              <span>{selected.geometry?.kind==='editable_mesh'?'EDITABLE':'OBJECT'}</span>
              {selected.geometry?.kind==='editable_mesh'&&<>
                <strong>V {selected.geometry.mesh?.vertices.length??0}</strong>
                <strong>F {selected.geometry.mesh?.faces.length??0}</strong>
              </>}
            </div>
            {selected.geometry?.kind!=='editable_mesh'
              ? <button
                  className="wf-wide-button"
                  onClick={()=>void executePlannedCommand('make editable')}
                  type="button"
                >
                  Make Editable
                </button>
              : <>
                  <div className="wf-mesh-fields">
                    <label>
                      <span>Face</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={meshFaceIndex}
                        onChange={event=>setMeshFaceIndex(Math.max(0,Math.floor(Number(event.target.value)||0)))}
                      />
                    </label>
                    <label>
                      <span>Amount</span>
                      <input
                        type="number"
                        step=".05"
                        value={meshAmount}
                        onChange={event=>setMeshAmount(Number(event.target.value)||0)}
                      />
                    </label>
                  </div>
                  <div className="wf-mesh-actions">
                    <button
                      type="button"
                      onClick={()=>void executePlannedCommand(`extrude face ${meshFaceIndex} by ${meshAmount}`)}
                    >
                      Extrude
                    </button>
                    <button
                      type="button"
                      onClick={()=>void executePlannedCommand(
                        `inset face ${meshFaceIndex} by ${Math.max(.01,Math.min(.99,Math.abs(meshAmount)))}`
                      )}
                    >
                      Inset
                    </button>
                  </div>
                  <small>Weld and delete remain destructive-authority operations and are intentionally unavailable here.</small>
                </>}
          </fieldset>}

          {selected.locked&&<div className="wf-locked-note">Canonical environment object. Locked mutations fail closed.</div>}
        </>:<div className="wf-empty">Select an object.</div>}

        <div className="wf-receipts">
          <div className="wf-panel-title">Mutation receipts</div>
          {!receipts.length&&<div className="wf-empty">No edits yet.</div>}
          {receipts.map((receipt,index)=><div className="wf-receipt" key={receipt.digestAfter+index}>
            <strong>v{receipt.versionBefore} → v{receipt.versionAfter}</strong>
            <span>{receipt.digestAfter.slice(0,12)}</span>
            <small>{receipt.inverseOperations.length} inverse op{receipt.inverseOperations.length===1?'':'s'}</small>
          </div>)}
        </div>
      </aside>
    </section>

    <footer className="wf-statusbar">
      <span>Scene graph: {project.nodes.length} nodes</span>
      <span>Human + command operations share one contract</span>
      <span>Publication authority: OFF</span>
      {shotDigest&&<span title={shotDigest}>Shot: {shotDigest.slice(0,10)}</span>}
    </footer>
  </main>;
}
