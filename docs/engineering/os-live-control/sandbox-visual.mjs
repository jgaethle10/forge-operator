// Synthetic RGB fixture only; exact-color markers, not general screen understanding. No host capture or input.
export function renderFixture(o,{width=160,height=96,shiftX=0,shiftY=0}={}){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<120||height<80||width>640||height>480)throw Error('fixture_size');
  const pixels=new Uint8Array(width*height*3);pixels.fill(18);
  const colors={open:[36,180,91],fill:[54,131,232],scroll:[230,172,48],finish:[182,82,218]};
  const kind=!o.opened?'open':!o.titleSet?'fill':o.scroll!==100?'scroll':!o.finished?'finish':null;
  if(kind){
    const x=32+shiftX,y=28+shiftY,w=48,h=20;
    if(x<1||y<1||x+w>=width||y+h>=height)throw Error('fixture_bounds');
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)pixels.set(colors[kind],(j*width+i)*3);
  }
  return {width,height,pixels};
}
export function locateFixture(frame){
  const colors={open:[36,180,91],fill:[54,131,232],scroll:[230,172,48],finish:[182,82,218]};
  if(!frame||!Number.isInteger(frame.width)||!Number.isInteger(frame.height)||frame.width<120||frame.height<80||frame.width>640||frame.height>480||!(frame.pixels instanceof Uint8Array)||frame.pixels.length!==frame.width*frame.height*3)return {status:'invalid'};
  const {width:w,height:h,pixels:p}=frame;
  const hits=[];
  for(const [kind,rgb] of Object.entries(colors)){
    let minX=w,minY=h,maxX=-1,maxY=-1,count=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=(y*w+x)*3;if(p[k]===rgb[0]&&p[k+1]===rgb[1]&&p[k+2]===rgb[2]){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);count++;}}
    if(count)hits.push({kind,minX,minY,maxX,maxY,count});
  }
  if(!hits.length)return {status:'missing'};
  if(hits.length!==1)return {status:'ambiguous'};
  const a=hits[0],bw=a.maxX-a.minX+1,bh=a.maxY-a.minY+1;
  if(bw!==48||bh!==20||a.count!==bw*bh||a.minX===0||a.minY===0||a.maxX===w-1||a.maxY===h-1)return {status:'ambiguous'};
  return {status:'located',kind:a.kind,box:{x:a.minX,y:a.minY,width:bw,height:bh},point:{x:a.minX+24,y:a.minY+10}};
}
export async function visualFixtureProvider(o,cancelled){
  if(cancelled())return null;
  const frame=renderFixture(o), result=locateFixture(frame);
  if(cancelled()||result.status!=='located')return null;
  return {epoch:o.epoch,frame:o.frame,kind:result.kind};
}
