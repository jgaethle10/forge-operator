// CPU Canvas 3D projection of authoritative abstract district plots.
export function districtScene(canvas,choose){
 const ctx=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
 let tile=null,selected=null,turn=0,zoom=1,targets=[];
 const palette={capital:['#e5c58a','#ae784c'],town:['#d9b37c','#a87549'],colony:['#b6d2a4','#668e70'],housing:['#dfb18a','#975b47'],farm:['#b9bc64','#68804b'],mine:['#9b9b91','#62686b'],smelter:['#b77859','#634d45'],port:['#82b6bd','#436b7e'],rail:['#b7b7b0','#545e66'],road:['#9b9b91','#535a5c']};
 const rotate=(x,y)=>{for(let i=0;i<turn;i++)[x,y]=[-y,x];return [x,y]};
 const pos=i=>[i%4-1.5,Math.floor(i/4)-1];
 const project=(x,y,z=0)=>{const [a,b]=rotate(x,y);return [W/2+(a-b)*68*zoom,H*.57+(a+b)*32*zoom-z*64*zoom]};
 function poly(points,fill,stroke='#253b36'){ctx.beginPath();points.forEach(([x,y,z],i)=>{const [a,b]=project(x,y,z);i?ctx.lineTo(a,b):ctx.moveTo(a,b)});ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke()}}
 function slab(x,y,r,z,fill,stroke){poly([[x-r,y-r,z],[x+r,y-r,z],[x+r,y+r,z],[x-r,y+r,z]],fill,stroke)}
 function box(x,y,r,h,top,side){const v=[[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]];const sides=v.map((a,i)=>{const b=v[(i+1)%4],d=rotate((a[0]+b[0])/2,(a[1]+b[1])/2);return {a,b,depth:d[0]+d[1]}}).sort((a,b)=>a.depth-b.depth);for(const {a,b} of sides.slice(2))poly([[...a,0],[...b,0],[...b,h],[...a,h]],side);slab(x,y,r,h,top)}
 function asset(x,y,a){const [top,side]=palette[a.kind]||['#ddd','#777'];
  if(a.state==='constructing'){slab(x,y,.37,.02,'#b69a5b','#eac97e');for(const dx of [-.29,.29])for(const dy of [-.29,.29])box(x+dx,y+dy,.045,.35,'#edc783','#986c3e');return}
  if(a.kind==='farm'){slab(x,y,.37,.015,'#76543a');for(let i=-2;i<=2;i++)poly([[x-.32,y+i*.12,.025],[x+.32,y+i*.12,.025],[x+.32,y+i*.12+.045,.025],[x-.32,y+i*.12+.045,.025]],top,null);return}
  if(a.kind==='road'||a.kind==='rail'){slab(x,y,.43,.015,side);for(const d of [-.15,.15])poly([[x-.42,y+d-.025,.03],[x+.42,y+d-.025,.03],[x+.42,y+d+.025,.03],[x-.42,y+d+.025,.03]],top,null);return}
  if(a.kind==='port'){slab(x,y,.38,.02,side);box(x,y,.24,.30,top,side);return}
  if(a.kind==='mine'){slab(x,y,.38,.02,'#4e5657');box(x,y,.20,.35,top,side);return}
  if(a.kind==='smelter'){box(x,y,.29,.46,top,side);box(x+.25,y+.22,.08,.78,'#b6a58f','#54463d');return}
  box(x,y,.29,a.kind==='capital'?.66:.40,top,side);const h=a.kind==='capital'?.66:.40;
  poly([[x-.33,y-.33,h],[x+.33,y-.33,h],[x+.33,y+.33,h],[x-.33,y+.33,h]],'#7b493a');
  // Compact roof silhouette; architecture is illustrative, not extra game assets.
  poly([[x-.33,y-.33,h],[x+.33,y-.33,h],[x+.33,y,h+.24],[x-.33,y,h+.24]],'#b3694b');
  poly([[x-.33,y,h+.24],[x+.33,y,h+.24],[x+.33,y+.33,h],[x-.33,y+.33,h]],'#8c503d');
 }
 function render(){if(!ctx)return false;ctx.fillStyle='#152b38';ctx.fillRect(0,0,W,H);targets=[];if(!tile||tile.terrain==='water'){canvas.dataset.rendered='false';return false}
 const ground={forest:'#405e43',plains:'#748158',mountain:'#6d7170'}[tile.terrain]||'#52634c';
 const plots=Array.from({length:12},(_,i)=>{const [x,y]=pos(i),[a,b]=rotate(x,y);return {i,x,y,d:a+b}}).sort((a,b)=>a.d-b.d);
 const assets=Array.isArray(tile.district)?tile.district:[];
 for(const {i,x,y} of plots){slab(x,y,.48,0,i===selected?'#bdab70':ground,i===selected?'#ffe3a0':'#33473a');targets.push({i,at:project(x,y)});}
 for(const {i,x,y} of plots){const a=assets.find(v=>v.plot===i);if(a)asset(x,y,a);const [px,py]=project(x,y,0);ctx.fillStyle='#eef0d7';ctx.font='11px system-ui';ctx.textAlign='center';ctx.fillText(String(i),px,py+18*zoom)}
 canvas.dataset.rendered='true';canvas.dataset.assets=String(assets.length);return true}
 function update(t,s){tile=t;selected=s;return render()}
 function pick(e){const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left)*W/b.width,y=(e.clientY-b.top)*H/b.height;let best=null,d=Infinity;for(const t of targets){const n=((x-t.at[0])/(68*zoom))**2+((y-t.at[1])/(32*zoom))**2;if(n<d){d=n;best=t}}if(best&&d<=1)choose(best.i)}
 canvas.addEventListener('click',pick);
 return {update,orbit(step){turn=(turn+step+4)%4;render()},zoom(step){zoom=Math.max(.75,Math.min(1.5,zoom*step));render()},reset(){turn=0;zoom=1;render()}};
}
