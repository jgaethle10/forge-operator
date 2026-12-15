// Non-geographic evidence cards: additive Visual Desk preview lane.
// Output is original vector art for editorial review; never publication authority.
const lanes=new Set(['research','teaching','engineering','product','commercial']);
const states=new Set(['reported','observed','modeled','inferred','synthetic']);
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
function line(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||/[\r\n\x00-\x1f]/.test(v))throw Error('invalid text');return v;}
function lines(v,count,max){if(!Array.isArray(v)||v.length<1||v.length>count)throw Error('invalid text rows');return v.map(s=>line(s,max));}
export function renderEvidenceCard(input,format='feed'){
  if(input?.schema!=='evercraft.visual-desk.evidence-card.v1'||!lanes.has(input.lane)||!states.has(input.state)||!/^[a-z0-9-]{1,80}$/.test(input.id))throw Error('invalid evidence card');
  if(!['feed','square','story'].includes(format))throw Error('invalid format');
  if(!['comparison','sequence'].includes(input.kind))throw Error('invalid treatment');
  const refs=input.sourceRefs;
  if(!Array.isArray(refs)||!refs.length||refs.length>8||refs.some(r=>typeof r!=='string'||!/^https:\/\//.test(r)||r.length>500))throw Error('source references required');
  const title=lines(input.title,2,28), subtitle=line(input.subtitle,58);
  const takeaway=lines(input.takeaway,2,54),limitation=lines(input.limitation,2,57),source=line(input.sourceLabel,60);
  if(!Array.isArray(input.rows)||input.rows.length<2||input.rows.length>3)throw Error('invalid data rows');
  const rows=input.rows.map(r=>({label:line(r.label,46),value:r.value}));
  let max=0,unit='';
  if(input.kind==='comparison'){
    unit=line(input.unit,14);
    if(rows.some(r=>typeof r.value!=='number'||!Number.isFinite(r.value)||r.value<0||r.value>1e9))throw Error('invalid comparison values');
    max=input.scaleMax??Math.max(...rows.map(r=>r.value));
    if(typeof max!=='number'||!Number.isFinite(max)||max<=0||max>1e9||rows.some(r=>r.value>max))throw Error('invalid scale');
  }else if(rows.some(r=>r.value!==undefined))throw Error('sequence must not assert magnitude');
  const h={feed:1350,square:1080,story:1920}[format],top=Math.round((h-1080)/2);
  const text=(x,y,s,size=30,fill='#f5f5f2',weight=400)=>'<text x="'+x+'" y="'+(y+top)+'" font-family="Arial,sans-serif" font-size="'+size+'" fill="'+fill+'" font-weight="'+weight+'">'+esc(s)+'</text>';
  const rect=(x,y,w,height,fill,rx=0)=>'<rect x="'+x+'" y="'+(y+top)+'" width="'+w+'" height="'+height+'" rx="'+rx+'" fill="'+fill+'"/>';
  const a=['<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="'+h+'" viewBox="0 0 1080 '+h+'" role="img">','<title>'+esc(title.join(' '))+'</title>','<desc>'+esc([...takeaway,...limitation,...refs].join(' | '))+'</desc>','<rect width="1080" height="'+h+'" fill="#080b0b"/>'];
  a.push(rect(60,52,8,48,'#4fb8ff',4),text(84,86,'EVERCRAFT / '+input.lane.toUpperCase(),28,'#b7bdc5',700),text(84,134,input.state.toUpperCase()+' EVIDENCE  •  REVIEW PREVIEW',24,'#b79a56',700));
  title.forEach((s,i)=>a.push(text(82,215+i*70,s,60,'#f5f5f2',700)));
  a.push(text(84,340,subtitle,30,'#b7bdc5'),rect(70,374,940,350,'#111719',24));
  if(input.kind==='comparison'){
    const step=rows.length===3?100:140;
    rows.forEach((r,i)=>{const y=422+i*step;a.push(text(100,y,r.label,28,'#f5f5f2',700),rect(100,y+16,680,26,'#283236',13),rect(100,y+16,680*r.value/max,26,i===0?'#4fb8ff':'#b79a56',13),text(796,y+38,String(r.value)+' '+unit,26,'#f5f5f2',700));});
    a.push(text(100,704,'Common zero-based scale: 0–'+max+' '+unit,22,'#b7bdc5'));
  }else rows.forEach((r,i)=>{const y=408+i*100;a.push(rect(100,y,66,66,'#182024',16),text(120,y+44,String(i+1),31,'#4fb8ff',700),text(190,y+43,r.label,30,'#f5f5f2',700));});
  takeaway.forEach((s,i)=>a.push(text(84,788+i*42,s,33,'#f5f5f2',700)));
  limitation.forEach((s,i)=>a.push(text(84,905+i*34,s,26,'#b7bdc5')));
  a.push(rect(84,967,912,2,'#283236'),text(84,1014,source,23,'#b7bdc5'),'</svg>');
  return {svg:a.join('\n'),manifest:{schema:'evercraft.visual-desk.evidence-preview.v1',id:input.id,format,evidenceState:input.state,sourceRefs:[...refs],publicationAuthority:false,requiresIndependentEditorialReview:true}};
}
