// NOAA ETOPO 2022 60 arc-second ice-surface grid, official ERDDAP subset.
// 24 latitude rows x 96 longitude columns; staggered game cells use half.
export const SOURCE_URL='https://oceanwatch.pifsc.noaa.gov/erddap/griddap/ETOPO_2022_v1_60s.csv?z%5B225:450:10575%5D%5B0:225:21375%5D';
export const MAX_BYTES=200000;
export function parseReliefSubset(csv){
 if(typeof csv!=='string'||csv.length>MAX_BYTES)throw Error('subset_size');
 const lines=csv.trim().split(/\r?\n/);
 if(lines.length!==2306||lines[0].trim()!=='latitude,longitude,z'||lines[1].trim()!=='degrees_north,degrees_east,meters')throw Error('subset_schema');
 const values=new Map(),offset=1/120;
 for(const row of lines.slice(2)){
  const cols=row.split(',');
  if(cols.length!==3||cols.some(x=>!x.trim()))throw Error('invalid_row');
  const [lat,lon,z]=cols.map(Number);
  if(![lat,lon,z].every(Number.isFinite)||z< -12000||z>10000)throw Error('invalid_elevation');
  const r=Math.round((lat+86.25-offset)/7.5),j=Math.round((lon-offset)/3.75);
  if(r<0||r>=24||j<0||j>=96||Math.abs(lat-(-86.25+r*7.5+offset))>0.0001||Math.abs(lon-(j*3.75+offset))>0.0001)throw Error('unexpected_sample_coordinate');
  const key=r+','+j;if(values.has(key))throw Error('duplicate_sample');
  values.set(key,Math.round(z));
 }
 const samples=[];
 for(let r=-12;r<12;r++)for(let q=-31;q<=31;q++){
  const lon=(q+r/2+.5)*7.5,lat=(r+.5)*7.5;
  if(lon< -180||lon>=180)continue;
  const j=Math.round(((lon+360)%360)/3.75);
  const elevationM=values.get((r+12)+','+j);
  if(elevationM===undefined)throw Error('missing_sample');
  samples.push({q,r,lon,lat,elevationM});
 }
 if(samples.length!==1152)throw Error('sample_count');
 return samples;
}
export function makeCandidate(csv,sha256){
 if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('digest_required');
 return {schema:'evercraft.founders-arena.relief-samples.v1',evidence:'candidate_etopo2022',source:'NOAA ETOPO 2022',sourceUrl:SOURCE_URL,sourceSha256:sha256,crs:'EPSG:4326',verticalUnits:'m',verticalDatum:'EGM2008',surface:'ice surface',reviewed:false,method:'60 arc-second native cell centers 1/120 degree north/east of game centers; rounded meters',samples:parseReliefSubset(csv)};
}
