// Evidence-bound graphics for the existing Fallen visual-stage renderer.
// Internal source-binding/layout fixtures only. Not editorial media or production candidates.
const lanes=new Set(['teaching','research','engineering','commercial','product']);
const states=new Set(['observed','public_source','modeled','inferred','synthetic_visualization']);
const clean=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n&& !/[\u0000-\u001f]/.test(v);
const idOk=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,99}$/.test(v);
export function compileEvidenceVisual(packet){
  if(packet?.schema!=='evercraft.fallen.evidence-visual-brief.v1'||!idOk(packet.id)||!lanes.has(packet.lane))throw Error('visual_brief_invalid');
  if(!clean(packet.title,65)||!clean(packet.context,110)||!clean(packet.limitation,145))throw Error('visual_context_required');
  if(!Array.isArray(packet.sources)||!packet.sources.length||packet.sources.length>4)throw Error('visual_sources_required');
  const known=new Map();
  for(const s of packet.sources){
    if(!idOk(s.id)||known.has(s.id)||!clean(s.label,70)||!clean(s.url,350))throw Error('visual_source_invalid');
    const u=new URL(s.url);
    if(u.protocol!=='https:'||u.username||u.password)throw Error('visual_source_invalid');
    known.set(s.id,s);
  }
  if(!Array.isArray(packet.metrics)||packet.metrics.length<1||packet.metrics.length>3)throw Error('visual_metric_count_invalid');
  const seen=new Set();
  for(const m of packet.metrics){
    if(!idOk(m.id)||seen.has(m.id)||!clean(m.label,48)||!Number.isFinite(m.value)||Math.abs(m.value)>1e9||
      !Number.isInteger(m.decimals)||m.decimals<0||m.decimals>3||!states.has(m.evidenceState)||
      (m.unit!==undefined&&!clean(m.unit,15))||!Array.isArray(m.sourceRefs)||!m.sourceRefs.length||
      m.sourceRefs.some(r=>!known.has(r)))throw Error('visual_metric_invalid');
    seen.add(m.id);
  }
  const layers=[];
  const text=(id,text,y,height,fontSize,sourceRefs=[],evidenceState)=>layers.push({id,kind:'text',z:5,x:84,y,width:912,height,text,fontSize,fontWeight:600,sourceRefs,...(evidenceState?{evidenceState}:{})});
  const refs=[...known.keys()];
  text('series','EVERCRAFT / '+packet.lane.toUpperCase(),62,74,30);
  text('title',packet.title,160,205,60,refs);
  text('context',packet.context,395,145,37,refs);
  packet.metrics.forEach((m,i)=>{
    const y=585+i*265;
    layers.push({id:'panel-'+m.id,kind:'shape',shape:'rect',z:1,x:70,y,width:940,height:235,radius:28});
    text('value-'+m.id,m.value.toLocaleString('en-US',{minimumFractionDigits:m.decimals,maximumFractionDigits:m.decimals})+(m.unit?' '+m.unit:''),y+12,117,80,m.sourceRefs,m.evidenceState);
    text('label-'+m.id,m.label,y+137,78,34,m.sourceRefs);
  });
  text('limit','LIMIT: '+packet.limitation,1390,240,34,refs);
  text('source','SOURCE: '+packet.sources.map(s=>s.label).join(' / '),1665,145,26,refs);
  const stage={schema:'evercraft.fallen.visual-stage.v1',id:packet.id,width:1080,height:1920,fps:30,durationSec:12,background:'#142f34',
    camera:{keyframes:[{t:0,x:0,y:0,zoom:1},{t:12,x:0,y:0,zoom:1}]},layers,createdAt:'2026-12-15T00:00:00Z'};
  // These layers only display metrics and labels. Do not classify them as
  // substantive data visualization to bypass the existing production gate.
  const productionBeat={id:packet.id,durationSec:stage.durationSec,visuals:[
    {id:packet.id+'-fixture',kind:'test_fixture',sourceRefs:refs},
    {id:packet.id+'-labels',kind:'text',sourceRefs:refs},
  ]};
  return {schema:'evercraft.fallen.evidence-visual-candidate.v1',stage,productionBeat,receipt:{id:packet.id,lane:packet.lane,sources:packet.sources,metrics:packet.metrics,limitation:packet.limitation,classification:'internal_test_fixture',production_grade:'rejected',production_blockers:['test_fixture_present','hero_media_missing'],source_claims_independently_verified:false,rendered:false,master_qc:false,publication_authority:false}};
}
