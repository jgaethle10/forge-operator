// Offline structural checks only. Not provider authentication or hazard forecasting.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonempty = v => typeof v === 'string' && v.trim().length > 0;
export function checkScienceHazardSource(lane, raw) {
  if (!raw?.ok) return raw;
  const v=raw.value;
  let valid=false;
  if(lane==='earthquakes') {
    valid=object(v)&&Array.isArray(v.features)&&v.features.every(r=>
      object(r)&&nonempty(r.id)&&object(r.properties)&&
      (r.properties.mag===null||Number.isFinite(r.properties.mag))&&
      Number.isFinite(r.properties.time));
  } else if(lane==='volcanoes') {
    const rows=Array.isArray(v)?v:object(v)&&Array.isArray(v.volcanoes)?v.volcanoes:object(v)&&Array.isArray(v.data)?v.data:null;
    valid=Array.isArray(rows)&&rows.every(r=>object(r)&&
      [r.volcanoName,r.volcano_name,r.name].some(nonempty));
  }
  return valid?raw:{ok:false,error:'unexpected_hazard_source_shape'};
}
