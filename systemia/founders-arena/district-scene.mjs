// CPU Canvas settlement illustration; district assets alone create economic buildings.
export function districtScene(canvas,choose){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height,U=W/1200;
 let tile=null,selected=null,turn=0,zoom=1,targets=[],showPlots=false;
 const hash=(x,y,k=0)=>{const n=Math.sin(x*127.1+y*311.7+k*73.31)*43758.5453;return n-Math.floor(n)};
 const rotate=(x,y)=>{for(let i=0;i<turn;i++)[x,y]=[-y,x];return [x,y]};
 const pos=i=>[i%4-1.5,Math.floor(i/4)-1];
 const project=(x,y,z=0)=>{const [a,b]=rotate(x,y);return [W/2+(a-b)*113.333*U*zoom,H*.57+(a+b)*53.333*U*zoom-z*106.667*U*zoom]};
 const depth=(x,y)=>rotate(x,y).reduce((a,b)=>a+b,0);
 const rgb=(hex,k)=>{const n=parseInt(hex.slice(1),16);return 'rgb('+[n>>16,(n>>8)&255,n&255].map(v=>Math.max(0,Math.min(255,Math.round(v*k)))).join(',')+')'};
 function screen(points,fill,stroke=null,width=1){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width*U;ctx.stroke()}}
 function poly(points,fill,stroke=null,width=1){screen(points.map(p=>project(...p)),fill,stroke,width)}
 function slab(x,y,rx,ry,z,fill,stroke=null,width=1){poly([[x-rx,y-ry,z],[x+rx,y-ry,z],[x+rx,y+ry,z],[x-rx,y+ry,z]],fill,stroke,width)}
 function line(a,b,color,width=1){const [x,y]=project(...a),[X,Y]=project(...b);ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.strokeStyle=color;ctx.lineWidth=width*U;ctx.stroke()}
 function box(x,y,rx,ry,z,h,col){const v=[[x-rx,y-ry],[x+rx,y-ry],[x+rx,y+ry],[x-rx,y+ry]];const sides=v.map((a,i)=>{const b=v[(i+1)%4];return {a,b,i,d:depth((a[0]+b[0])/2,(a[1]+b[1])/2)}}).sort((a,b)=>a.d-b.d);for(const {a,b,i} of sides.slice(2))poly([[...a,z],[...b,z],[...b,z+h],[...a,z+h]],rgb(col,i%2?.71:.89));slab(x,y,rx,ry,z+h,rgb(col,1.08));return sides.slice(2)}
 function shadow(x,y,rx,ry){const [a,b]=project(x+.12,y+.10);ctx.save();ctx.translate(a,b);ctx.scale(U*zoom,U*zoom);const g=ctx.createRadialGradient(0,0,2,0,0,Math.max(rx,ry)*170);g.addColorStop(0,'#1c30255c');g.addColorStop(1,'#1c302500');ctx.fillStyle=g;ctx.beginPath();ctx.ellipse(0,0,rx*155,ry*75,0,0,Math.PI*2);ctx.fill();ctx.restore()}
 function house(x,y,rx,ry,h,wall,roof,tower=false){box(x,y,rx+.025,ry+.025,0,.045,'#77786a');const sides=box(x,y,rx,ry,.045,h,wall),base=h+.045;
  for(const {a,b,i} of sides){const [ax,ay]=a,[bx,by]=b,at=(t,z)=>[ax+(bx-ax)*t,ay+(by-ay)*t,z];for(const t of [.24,.76]){poly([at(t-.085,.16),at(t+.085,.16),at(t+.085,.31),at(t-.085,.31)],'#c9b58b');poly([at(t-.06,.18),at(t+.06,.18),at(t+.06,.285),at(t-.06,.285)],'#263f3c');line(at(t,.18),at(t,.285),'#c6ab79',1)}poly([at(.40,.045),at(.60,.045),at(.60,.25),at(.40,.25)],'#63422e');for(const z of [.075,base-.025])line(at(0,z),at(1,z),rgb(wall,.6),1.4);if(tower)line(at(.5,.32),at(.5,base-.03),'#64462f',2)}
  const a=[x-rx-.045,y-ry-.045,base],b=[x+rx+.045,y-ry-.045,base],c=[x+rx+.045,y+ry+.045,base],d=[x-rx-.045,y+ry+.045,base],e=[x-rx-.045,y,base+.22],f=[x+rx+.045,y,base+.22];
  const faces=[[a,b,f,e],[d,e,f,c],[a,e,d],[b,c,f]];faces.sort((A,B)=>A.reduce((s,p)=>s+depth(...p),0)/A.length-B.reduce((s,p)=>s+depth(...p),0)/B.length);for(let j=0;j<faces.length;j++)poly(faces[j],rgb(roof,[.72,.83,1,.91][j]));
  for(let i=1;i<=3;i++){const t=i/4;for(const side of [-1,1])line([x-rx-.04,y+side*(ry+.04)*t,base+.22*(1-t)],[x+rx+.04,y+side*(ry+.04)*t,base+.22*(1-t)],rgb(roof,.72),.8)}
  box(x+rx*.48,y+ry*.38,.035,.035,base+.07,.19,'#8d7e67');
 }
 function tree(x,y,r,kind){const z=.13+r*.12;box(x,y,.018,.018,0,z,'#63563c');const colors=kind==='forest'?['#344f39','#4e7149','#73965c']:['#526d3e','#78934a','#9aa65a'];for(let j=0;j<3;j++){const h=z+j*r*.38,rr=r*(1-j*.25);for(let i=0;i<6;i++){const a=i*Math.PI/3,b=(i+1)*Math.PI/3;poly([[x+rr*Math.cos(a),y+rr*Math.sin(a),h],[x+rr*Math.cos(b),y+rr*Math.sin(b),h],[x,y,h+r*.95]],rgb(colors[j],.8+.23*hash(i,j)))}}}
 function asset(x,y,a){if(a.state==='constructing'){slab(x,y,.37,.35,.015,'#aa8654','#e9c17c');for(const dx of [-.28,.28])for(const dy of [-.27,.27])box(x+dx,y+dy,.022,.022,0,.33,'#b89259');for(const dx of [-.28,.28])line([x+dx,y-.27,.31],[x+dx,y+.27,.31],'#e0b878',3);for(let j=0;j<4;j++)box(x-.20+j*.075,y+.05,.028,.19,0,.04,'#cfaf7b');return}
  if(a.kind==='farm'){slab(x,y,.41,.36,.008,'#70533b');for(let i=-4;i<=4;i++){const yy=y+i*.072;slab(x,yy,.38,.022,.02,i%2?'#adad5a':'#82964d');for(let j=-4;j<=4;j++)box(x+j*.074,yy,.013,.016,.02,.018+.025*hash(j,i),'#c6bf72')}return}
  if(a.kind==='road'||a.kind==='rail'){slab(x,y,.45,.16,.009,a.kind==='road'?'#a08b6b':'#716f65');for(const d of [-.11,.11])line([x-.45,y+d,.02],[x+.45,y+d,.02],a.kind==='road'?'#ccba92':'#c4c6c4',2);if(a.kind==='rail')for(let j=-4;j<=4;j++)line([x+j*.09,y-.14,.025],[x+j*.09,y+.14,.025],'#493e35',2);return}
  if(a.kind==='housing'){house(x-.13,y-.13,.15,.13,.27,'#d6b68a','#85523e');house(x+.15,y+.12,.16,.13,.32,'#bda88a','#6c6254');return}
  if(a.kind==='capital'||a.kind==='town'||a.kind==='colony'){slab(x,y,.39,.34,.008,'#baae87');house(x-.06,y-.04,.26,.21,a.kind==='capital'?.60:.43,'#d7c29a',a.kind==='colony'?'#506e60':'#995c42',true);box(x+.24,y+.24,.08,.08,0,.12,'#a89e83');box(x-.28,y+.23,.07,.11,0,.12,'#ab8760');return}
  if(a.kind==='mine'){slab(x,y,.39,.36,.01,'#777469');box(x,y,.23,.16,0,.25,'#77796f');box(x-.22,y-.08,.08,.10,0,.41,'#95794f');return}
  if(a.kind==='smelter'){house(x,y,.28,.24,.36,'#ad8066','#64554b');box(x+.29,y+.14,.062,.062,0,.77,'#8d6955');return}
  if(a.kind==='port'){slab(x,y,.39,.35,.012,'#6c9597');house(x,y,.23,.18,.25,'#9aaea0','#4c6a66')}
 }
 function landscape(){const sky=ctx.createLinearGradient(0,0,0,H);sky.addColorStop(0,'#afc9d0');sky.addColorStop(.45,'#e6d8b3');sky.addColorStop(1,'#647755');ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
  for(let layer=0;layer<3;layer++){const p=[[0,H]];for(let i=0;i<=48;i++){const t=i/48;const y=H*(.24+layer*.075)-H*(.08-layer*.012)*Math.abs(Math.sin(t*9+layer*2)) -H*.025*hash(i,layer);p.push([t*W,y])}p.push([W,H]);screen(p,['#a0a9a1','#7e9988','#627f6a'][layer])}
  const ground=tile.terrain==='mountain'?'#858578':tile.terrain==='forest'?'#688254':'#9da773';
  const mesh=[];for(let y=-6;y<6;y+=.25)for(let x=-6;x<6;x+=.25){const z=(a,b)=>Math.max(0,Math.hypot(a*.8,b)-2.65)*(.055+.025*Math.sin(a*2+b));mesh.push({d:depth(x+.125,y+.125),p:[[x,y,z(x,y)],[x+.25,y,z(x+.25,y)],[x+.25,y+.25,z(x+.25,y+.25)],[x,y+.25,z(x,y+.25)]],c:rgb(ground,.95+.035*Math.sin(x*1.7+y*.9)+.045*Math.cos(y*1.3-x*.6)+.018*hash(x,y,2))})}mesh.sort((a,b)=>a.d-b.d);for(const m of mesh)poly(m.p,m.c,m.c,.65);
  for(let i=0;i<1800;i++){const x=hash(i,3)*9-4.5,y=hash(i,4)*7-3.5;if(Math.abs(x)<2.1&&Math.abs(y)<1.65&&i%3)continue;line([x,y,.01],[x+.018,y+.035,.025],i%3?'#829362':'#bdc18b',.55)}
 }
 function render(){if(!ctx)return false;targets=[];if(!tile||tile.terrain==='water'){ctx.fillStyle='#152b38';ctx.fillRect(0,0,W,H);canvas.dataset.rendered='false';return false}landscape();
  const assets=Array.isArray(tile.district)?tile.district:[],plots=Array.from({length:12},(_,i)=>{const [x,y]=pos(i);return {i,x,y,d:depth(x,y),a:assets.find(a=>a.plot===i)}});
  // Worn foot trails are scenic details only, distinct from built road assets.
  const center=plots.find(p=>p.i===0&&p.a?.state==='built');if(center){for(const p of plots){if(!p.a||p.i===0)continue;const [a,b]=project(center.x,center.y),[x,y]=project(p.x,p.y),[cx,cy]=project((center.x+p.x)/2+.15,(center.y+p.y)/2-.12);ctx.beginPath();ctx.moveTo(a,b);ctx.quadraticCurveTo(cx,cy,x,y);ctx.strokeStyle='#7e754b55';ctx.lineWidth=11*U*zoom;ctx.lineCap='round';ctx.stroke();ctx.strokeStyle='#c3b38a';ctx.lineWidth=6*U*zoom;ctx.stroke();ctx.lineCap='butt'}}
  for(const {i,x,y,a} of plots){targets.push({i,at:project(x,y)});if(a)shadow(x,y,.42,.39);if(showPlots||i===selected)slab(x,y,.47,.47,.005,i===selected?'#c7bb8460':'#bbcc9d20',i===selected?'#ffe3a0':'#d4d7ae88',i===selected?2.4:1)}
  const items=plots.filter(p=>p.a).map(p=>({...p,draw:()=>asset(p.x,p.y,p.a)}));
  for(let i=0;i<100;i++){const x=hash(i,1)*8-4,y=hash(i,2)*6-3;if(Math.abs(x)<2.22&&Math.abs(y)<1.72)continue;if(tile.terrain==='mountain'&&i%3)continue;const r=.095+.12*hash(i,9);shadow(x,y,r*1.7,r*1.4);items.push({d:depth(x,y),draw:()=>tree(x,y,r,tile.terrain)})}
  items.sort((a,b)=>a.d-b.d);for(const p of items)p.draw();
  if(showPlots||selected!==null)for(const {i,x,y,a} of plots){if(!showPlots&&i!==selected)continue;const [px,py]=project(x,y,a?.state==='built'?.03:.02);ctx.fillStyle='#263b35d9';ctx.fillRect(px-11*U,py+15*U,22*U,16*U);ctx.fillStyle='#fff0cf';ctx.font=12*U+'px system-ui';ctx.textAlign='center';ctx.fillText(String(i),px,py+27*U)}
  canvas.dataset.rendered='true';canvas.dataset.assets=String(assets.length);return true}
 function update(t,s){tile=t;selected=s;return render()}
 function pick(e){const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left)*W/b.width,y=(e.clientY-b.top)*H/b.height;let best=null,d=Infinity;for(const t of targets){const n=((x-t.at[0])/(113.333*U*zoom))**2+((y-t.at[1])/(53.333*U*zoom))**2;if(n<d){d=n;best=t}}if(best&&d<=1)choose(best.i)}
 canvas.addEventListener('click',pick);
 return {update,orbit(step){turn=(turn+step+4)%4;render()},zoom(step){zoom=Math.max(.75,Math.min(1.5,zoom*step));render()},reset(){turn=0;zoom=1;render()},plots(on){showPlots=!!on;render()}};
}
