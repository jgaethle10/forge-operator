// Owner-gated single-case photo intake. No network or payment authority.
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const normalizer=fileURLToPath(new URL('./normalize_photo.py',import.meta.url));
export const PILOT_BODY_LIMIT=4*1024*1024+16384;
const MAX_RAW=1024*1024, MAX_CLEAN=512*1024;

export function pilotAuthorized(token,expectedHash){
 if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token)||
    typeof expectedHash!=='string'||! /^[a-f0-9]{64}$/.test(expectedHash))return false;
 return crypto.timingSafeEqual(crypto.createHash('sha256').update(token).digest(),Buffer.from(expectedHash,'hex'));
}
export function parsePilotPhotos(input){
 if(input?.photo_consent!==true||!Array.isArray(input.photos)||input.photos.length<1||input.photos.length>3)
  throw Error('photo_consent_and_one_to_three_photos_required');
 return input.photos.map(value=>{
  if(typeof value!=='string'||value.length>Math.ceil(MAX_RAW/3)*4||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)||value.length%4!==0)throw Error('invalid_photo_encoding');
  const raw=Buffer.from(value,'base64');
  if(!raw.length||raw.length>MAX_RAW||raw.toString('base64')!==value)throw Error('invalid_photo_encoding');
  return raw;
 });
}
export function normalizePilotPhoto(raw,{python='/usr/bin/python3'}={}){
 return new Promise((resolve,reject)=>{
  if(!Buffer.isBuffer(raw)||!raw.length||raw.length>MAX_RAW)return reject(Error('invalid_photo_size'));
  const proc=spawn(python,['-I',normalizer],{stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}});
  const chunks=[];let length=0,failed=false;
  const fail=()=>{if(failed)return;failed=true;proc.kill('SIGKILL');reject(Error('photo_processing_failed'))};
  const timer=setTimeout(fail,8000);
  proc.on('error',fail);
  proc.stdin.on('error',fail);
  proc.stdout.on('data',chunk=>{
   length+=chunk.length;
   if(length>MAX_CLEAN)return fail();
   chunks.push(chunk);
  });
  proc.on('close',code=>{
   clearTimeout(timer);
   if(failed)return;
   const clean=Buffer.concat(chunks);
   if(code!==0||clean.length<4||clean[0]!==255||clean[1]!==216||clean.at(-2)!==255||clean.at(-1)!==217)return fail();
   resolve({mime:'image/jpeg',bytes:clean.length,sha256:crypto.createHash('sha256').update(clean).digest('hex'),data_b64:clean.toString('base64')});
  });
  proc.stdin.end(raw);
 });
}
