// GPU terrain review. Heights are source samples; interpolation is not extra measurement.
export function smoothRegionalPreview(grid,sha){
 if(grid?.schema!=='evercraft.founders-arena.regional-relief.v1'||grid.rows!==41||grid.cols!==91||grid.elevations?.length!==3731||!grid.elevations.every(z=>Number.isInteger(z)&&z>=-12000&&z<=10000)||!/^[a-f0-9]{64}$/.test(sha))throw Error('regional_preview_input');
 const data=JSON.stringify({rows:grid.rows,cols:grid.cols,lat0:grid.lat0,lon0:grid.lon0,step:grid.stepDegrees,z:grid.elevations,sha}).replaceAll('<','\\u003c');
 return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'"><title>Founders Arena | PNW Terrain V2</title>
<style>*{box-sizing:border-box}body{margin:0;background:#101c27;color:#e6e9e6;font:15px system-ui}main{max-width:1450px;margin:auto;padding:16px}h1{font:32px Georgia;color:#f0d1a0;margin:8px 0}p,small{color:#b5c5cd}.panel{background:#1a303e;padding:12px;border-radius:8px;margin:10px 0}button,select{font:inherit;color:white;background:#294553;border:1px solid #63808d;padding:9px;border-radius:5px;min-height:44px;margin:3px}label{display:inline-block;margin:5px 12px 5px 0}input{vertical-align:middle}#stage{position:relative;aspect-ratio:5/3;background:linear-gradient(#52758b,#233c50 65%,#10212e);border:1px solid #4b6573;border-radius:12px;overflow:hidden}canvas{display:block;width:100%;height:100%;touch-action:none}#labels{position:absolute;inset:0;pointer-events:none;overflow:hidden}.tag{position:absolute;transform:translate(-50%,-100%);white-space:nowrap;font:12px system-ui;background:#10202bdb;border:1px solid #9fb4b9;color:#fff;padding:3px 6px;border-radius:4px}code{overflow-wrap:anywhere}#status{color:#f3cd91}</style>
<main><small>EVERCRAFT WORLDS · LOCAL TERRAIN REVIEW</small><h1>Pacific Northwest | Terrain V2</h1><p>Source-driven elevation mesh with smooth GPU lighting and a separate sea-level surface. Existing 0.1° sample spacing; no new measured detail. Colors are illustrative, not satellite imagery or vegetation observations.</p>
<div class="panel"><button id="reset">Reset view</button><button id="plus">Zoom +</button><button id="minus">Zoom −</button><label>Elevation exaggeration <input id="exag" type="range" min="1" max="18" value="5"><output id="xval">5×</output></label><label>Sea level <input id="sea" type="range" min="-150" max="100" step="5" value="0"><output id="sval">0 m</output></label><label><input id="water" type="checkbox" checked> Water plane</label><label><input id="labelsOn" type="checkbox" checked> City references</label></div>
<div id="stage"><canvas id="map" width="1200" height="720" aria-label="Three-dimensional NOAA elevation surface"></canvas><div id="labels"></div></div><p id="status" role="status">Initializing WebGL2…</p><p><a id="fallback" href="./pacific-northwest-3d-v3.html" style="color:#bfe8ff">Open reliable CPU terrain</a></p><p>Drag to orbit. Shift-drag to pan. Scroll or use buttons to zoom. City labels are approximate geographic reference anchors, not buildings or surveyed locations. Water is a level plane over submerged terrain, not a connected-ocean or flood model.</p>
<div class="panel"><label>Source sample <select id="sample"></select></label><p id="detail" aria-live="polite"></p><small>3,731 source elevations · 7,200 terrain triangles · NOAA ETOPO 2022 ice surface, EGM2008 · candidate preview only. SHA-256: <code id="digest"></code></small></div></main>
<script>
const g=${data},$=id=>document.getElementById(id),canvas=$('map'),W=canvas.width,H=canvas.height;
let gl=null;try{gl=canvas.getContext('webgl2',{alpha:true,antialias:true})}catch{}
let yaw=-.4,pitch=.78,zoom=1,panX=0,panY=0,drag=null,queued=false,selected=0;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),dx=g.step*74,dy=g.step*111;
const pos=i=>[(i%g.cols-(g.cols-1)/2)*dx,(Math.floor(i/g.cols)-(g.rows-1)/2)*dy,g.z[i]/1000];
const vertices=[],indices=[];
for(let r=0;r<g.rows;r++)for(let c=0;c<g.cols;c++){
 const i=r*g.cols+c,west=Math.max(0,c-1),east=Math.min(g.cols-1,c+1),south=Math.max(0,r-1),north=Math.min(g.rows-1,r+1);
 const sx=(g.z[r*g.cols+east]-g.z[r*g.cols+west])/1000/((east-west)*dx);
 const sy=(g.z[north*g.cols+c]-g.z[south*g.cols+c])/1000/((north-south)*dy);
 vertices.push(...pos(i),sx,sy);
 if(r<g.rows-1&&c<g.cols-1)indices.push(i,i+1,i+g.cols,i+1,i+g.cols+1,i+g.cols);
 const o=document.createElement('option');o.value=i;o.textContent=(g.lat0+r*g.step).toFixed(3)+'°, '+(g.lon0+c*g.step).toFixed(3)+'° · '+g.z[i]+' m';$('sample').append(o);
}
$('digest').textContent=g.sha;
const anchors=[['Seattle',47.61,-122.33],['Yakima',46.60,-120.51],['Spokane',47.66,-117.43],['Vancouver BC',49.28,-123.12]];
const labels=anchors.map(([name,lat,lon])=>{const r=clamp(Math.round((lat-g.lat0)/g.step),0,g.rows-1),c=clamp(Math.round((lon-g.lon0)/g.step),0,g.cols-1),el=document.createElement('span');el.className='tag';el.textContent=name;$('labels').append(el);return {el,i:r*g.cols+c}});
function detail(){const r=Math.floor(selected/g.cols),c=selected%g.cols;$('detail').textContent='Sample '+r+':'+c+' · '+(g.lat0+r*g.step).toFixed(4)+'°, '+(g.lon0+c*g.step).toFixed(4)+'° · '+g.z[selected]+' m EGM2008';$('sample').value=selected}
function fail(e){$('status').textContent='GPU unavailable: '+e.message+'. Use the reliable CPU terrain link below.';document.getElementById('fallback').hidden=false;}
if(!gl)fail(Error('WebGL2 unavailable'));else try{
const vs='#version 300 es\\n'+
'precision highp float; precision highp int; layout(location=0) in vec3 aPos; layout(location=1) in vec2 aSlope; uniform vec4 camera; uniform vec2 pan; uniform float exag, sea; uniform int water; out vec3 normal; out float elev; out vec2 ground; void main(){ vec3 p=aPos; if(water==1)p.z=sea/1000.; elev=p.z*1000.; ground=p.xy; float z=p.z*exag; float a=p.x*cos(camera.x)-p.y*sin(camera.x); float b=p.x*sin(camera.x)+p.y*cos(camera.x); float s=1.38*camera.z; gl_Position=vec4((a*s+pan.x)/600.,-(b*sin(camera.y)-z*cos(camera.y))*s/360.-pan.y/360.,-(b*cos(camera.y)+z*sin(camera.y))/1600.,1.); normal=water==1?vec3(0.,0.,1.):normalize(vec3(-aSlope*exag,1.)); }';
const fs='#version 300 es\\n'+
'precision highp float; precision highp int; in vec3 normal; in float elev; in vec2 ground; uniform float sea; uniform int water; out vec4 frag; void main(){ vec3 n=normalize(normal); float light=.48+.52*max(0.,dot(n,normalize(vec3(-.5,.6,.8)))); vec3 low=vec3(.23,.39,.22),high=vec3(.48,.42,.31),snow=vec3(.90,.91,.87); vec3 base=mix(low,high,smoothstep(250.,1800.,elev)); base=mix(base,snow,smoothstep(1800.,3300.,elev)); if(elev<sea)base=mix(vec3(.19,.40,.49),vec3(.05,.13,.24),clamp((sea-elev)/3500.,0.,1.)); if(water==1){float ripple=.013*sin(ground.x*.25+ground.y*.19);frag=vec4(vec3(.12,.33,.46)+ripple,1.);return;} frag=vec4(base*light,1.); }';
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}
const program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vs));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
const u=Object.fromEntries(['camera','pan','exag','sea','water'].map(k=>[k,gl.getUniformLocation(program,k)]));
function mesh(v,ix){const vao=gl.createVertexArray();gl.bindVertexArray(vao);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);const ib=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(ix),gl.STATIC_DRAW);return {vao,count:ix.length}}
const terrain=mesh(vertices,indices),x=(g.cols-1)*dx/2,y=(g.rows-1)*dy/2;
const plane=mesh([-x,-y,0,0,0,x,-y,0,0,0,-x,y,0,0,0,x,y,0,0,0],[0,1,2,1,3,2]);
gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(0,0,0,0);
function project(i){let [x,y,z]=pos(i);z=Math.max(z,$('water').checked?Number($('sea').value)/1000:z)*Number($('exag').value);const a=x*Math.cos(yaw)-y*Math.sin(yaw),b=x*Math.sin(yaw)+y*Math.cos(yaw),s=1.38*zoom;return [W/2+a*s+panX,H/2+(b*Math.sin(pitch)-z*Math.cos(pitch))*s+panY]}
function render(){const exag=Number($('exag').value),sea=Number($('sea').value);$('xval').textContent=exag+'×';$('sval').textContent=sea+' m';gl.viewport(0,0,W,H);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniform4f(u.camera,yaw,pitch,zoom,0);gl.uniform2f(u.pan,panX,panY);gl.uniform1f(u.exag,exag);gl.uniform1f(u.sea,sea);gl.uniform1i(u.water,0);gl.bindVertexArray(terrain.vao);gl.drawElements(gl.TRIANGLES,terrain.count,gl.UNSIGNED_SHORT,0);if($('water').checked){gl.uniform1i(u.water,1);gl.bindVertexArray(plane.vao);gl.drawElements(gl.TRIANGLES,plane.count,gl.UNSIGNED_SHORT,0)}for(const l of labels){const [x,y]=project(l.i);l.el.hidden=!$('labelsOn').checked||x<0||x>W||y<0||y>H;l.el.style.left=x/W*100+'%';l.el.style.top=y/H*100+'%'}detail()}
function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;render()})}}
function point(e){const b=canvas.getBoundingClientRect();return [(e.clientX-b.left)*W/b.width,(e.clientY-b.top)*H/b.height]}
canvas.onpointerdown=e=>{if(drag)return;const [x,y]=point(e);drag={id:e.pointerId,x,y,yaw,pitch,panX,panY,pan:e.shiftKey,moved:false};canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(!drag||drag.id!==e.pointerId)return;const [x,y]=point(e),a=x-drag.x,b=y-drag.y;if(Math.hypot(a,b)>4)drag.moved=true;if(drag.moved){if(drag.pan){panX=clamp(drag.panX+a,-2400,2400);panY=clamp(drag.panY+b,-1440,1440)}else{yaw=drag.yaw+a*.007;pitch=clamp(drag.pitch+b*.004,.18,1.5)}schedule()}};
canvas.onpointerup=e=>{if(!drag||drag.id!==e.pointerId)return;const moved=drag.moved;drag=null;if(moved)return;const [x,y]=point(e);let best=Infinity;for(let i=0;i<g.z.length;i++){const [a,b]=project(i),d=(x-a)**2+(y-b)**2;if(d<best){best=d;selected=i}}schedule()};
canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null};canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=clamp(zoom*(e.deltaY<0?1.2:1/1.2),.5,6);schedule()},{passive:false});
$('plus').onclick=()=>{zoom=clamp(zoom*1.3,.5,6);schedule()};$('minus').onclick=()=>{zoom=clamp(zoom/1.3,.5,6);schedule()};$('reset').onclick=()=>{yaw=-.4;pitch=.78;zoom=1;panX=panY=0;schedule()};$('sample').onchange=()=>{selected=Number($('sample').value);schedule()};for(const id of ['exag','sea','water','labelsOn'])$(id).oninput=schedule;
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail(Error('graphics context lost; reload to retry'))});render();
const pixels=new Uint8Array(W*H*4);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
let drawn=0;const colors=new Set();for(let i=0;i<pixels.length;i+=16){if(pixels[i+3]>0){drawn++;if(colors.size<64)colors.add(pixels[i]+','+pixels[i+1]+','+pixels[i+2])}}
if(gl.getError()!==gl.NO_ERROR||drawn<1000||colors.size<3)throw Error('GPU pixel proof failed');
canvas.dataset.rendered='true';$('status').textContent='WebGL2 ready · smooth vertex normals · depth-tested water plane · local source samples';
}catch(e){fail(e)}
</script></html>`;
}
