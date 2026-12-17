// Isolated HTTP adapter for explicitly authorized recovered raster images.
// Not mounted by Fabric. No SVG, HTML, JSON, indexing, uploads or publishing.
// The caller owns the trusted allowlist and reader lifetime.
import crypto from 'node:crypto';

const route=/^\/visuals\/([a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}\.(?:png|jpg|jpeg|webp))$/;
const png=Buffer.from([137,80,78,71,13,10,26,10]);
function matchesRaster(name,data,type){
 if(!Buffer.isBuffer(data)||data.length>32*1024*1024)return false;
 if(name.endsWith('.png'))return type==='image/png'&&data.length>=33&&data.subarray(0,8).equals(png)&&data.readUInt32BE(8)===13&&data.toString('ascii',12,16)==='IHDR';
 if(name.endsWith('.jpg')||name.endsWith('.jpeg'))return type==='image/jpeg'&&data.length>=4&&data[0]===255&&data[1]===216&&data[data.length-2]===255&&data[data.length-1]===217;
 if(name.endsWith('.webp'))return type==='image/webp'&&data.length>=20&&data.toString('ascii',0,4)==='RIFF'&&data.readUInt32LE(4)===data.length-8&&data.toString('ascii',8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(data.toString('ascii',12,16));
 return false;
}
const headers={
 'cache-control':'no-store',
 'x-content-type-options':'nosniff',
 'x-robots-tag':'noindex, nofollow, noarchive',
 'content-security-policy':"default-src 'none'; sandbox; frame-ancestors 'none'",
 'referrer-policy':'no-referrer',
 'cross-origin-resource-policy':'same-origin'
};
function reject(res,status,extra={}){
 res.writeHead(status,{...headers,'content-length':0,...extra});res.end();return true;
}
export function createRecoveredRasterHandler(reader){
 if(!reader?.canRead||typeof reader.readAsset!=='function')throw Error('recovered_reader_required');
 return function handle(req,res){
  const raw=String(req.url||'');
  if(raw!=='/visuals'&&!raw.startsWith('/visuals/')&&!raw.startsWith('/visuals?'))return false;
  if(req.method!=='GET'&&req.method!=='HEAD')return reject(res,405,{allow:'GET, HEAD'});
  const match=route.exec(raw);
  if(!match)return reject(res,404);
  // Reject range and conditional requests rather than offering alternate
  // representations or cached responses outside the exact-byte check.
  if(req.headers?.range!==undefined)return reject(res,416);
  if(['if-match','if-none-match','if-modified-since','if-unmodified-since','if-range'].some(k=>req.headers?.[k]!==undefined))return reject(res,400);
  let asset;
  try{asset=reader.readAsset(match[1]);}catch{return reject(res,503);}
  if(asset?.status!=='ok')return reject(res,asset?.status==='asset_not_authorized'?404:503);
  if(!matchesRaster(match[1],asset.data,asset.contentType)||
    crypto.createHash('sha256').update(asset.data).digest('hex')!==asset.sha256)return reject(res,503);
  // Magic checks are only a media-type gate, not complete decoder validation.
  res.writeHead(200,{...headers,'content-type':asset.contentType,'content-length':asset.data.length});
  res.end(req.method==='HEAD'?undefined:asset.data);
  return true;
 };
}
