// Bounded regional ETOPO native-grid sampling contract. Source is NOAA, not generated terrain.
export const REGION=Object.freeze({id:'washington-pnw-v1',latStart:8160,latEnd:8400,lonStart:14160,lonEnd:14700,stride:6});
export const MAX_BYTES=750000;
export const SOURCE_URL='https://oceanwatch.pifsc.noaa.gov/erddap/griddap/ETOPO_2022_v1_60s.csv?z%5B8160:6:8400%5D%5B14160:6:14700%5D';
export function parseRegional(csv){
 if(typeof csv!=='string'||csv.length>MAX_BYTES)throw Error('regional_size');
 const rows=41,cols=91,lines=csv.trim().split(/\r?\n/);
 if(lines.length!==rows*cols+2||lines[0].trim()!=='latitude,longitude,z'||lines[1].trim()!=='degrees_north,degrees_east,meters')throw Error('regional_schema');
 const elevations=Array(rows*cols).fill(null);
 for(const line of lines.slice(2)){
  const a=line.split(',');if(a.length!==3||a.some(v=>!v.trim()))throw Error('regional_row');
  const [lat,lon,z]=a.map(Number);
  if(![lat,lon,z].every(Number.isFinite)||z< -12000||z>10000)throw Error('regional_elevation');
  const r=Math.round((lat-(46+1/120))/.1),c=Math.round((lon-(236+1/120))/.1);
  if(r<0||r>=rows||c<0||c>=cols||Math.abs(lat-(46+1/120+r*.1))>.0001||Math.abs(lon-(236+1/120+c*.1))>.0001)throw Error('regional_coordinate');
  const k=r*cols+c;if(elevations[k]!==null)throw Error('regional_duplicate');elevations[k]=Math.round(z);
 }
 if(elevations.some(v=>v===null))throw Error('regional_missing');
 return {schema:'evercraft.founders-arena.regional-relief.v1',region:REGION.id,source:'NOAA ETOPO 2022 ice surface',sourceUrl:SOURCE_URL,datum:'EGM2008',rows,cols,lat0:46+1/120,lon0:-124+1/120,stepDegrees:.1,elevations,reviewed:false};
}
