import fs from 'node:fs';
import path from 'node:path';
import {isIP} from 'node:net';
import {DatabaseSync} from 'node:sqlite';

const SCOPE=/^[a-z][a-z0-9-]{1,31}$/;
function fail(code){throw new Error(`skyops_rate_limit_${code}`)}

export function openSkyOpsRateLimitStore({databasePath}={}){
 if(typeof databasePath!=='string'||!databasePath)fail('database_path_required');
 if(databasePath!==':memory:'){
  const target=path.resolve(databasePath),parent=path.dirname(target);
  fs.mkdirSync(parent,{recursive:true,mode:0o700});
  if(fs.lstatSync(parent).isSymbolicLink()||(fs.statSync(parent).mode&0o077)!==0)
   fail('unsafe_database_parent');
  if(fs.existsSync(target)&&fs.lstatSync(target).isSymbolicLink())fail('unsafe_database_file');
 }
 const db=new DatabaseSync(databasePath);
 if(databasePath!==':memory:')fs.chmodSync(databasePath,0o600);
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
 db.exec(`CREATE TABLE IF NOT EXISTS rate_limit_windows(
  scope TEXT NOT NULL, client_address TEXT NOT NULL, bucket INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK(count>0), expires_at_ms INTEGER NOT NULL,
  PRIMARY KEY(scope,client_address,bucket)
 ) STRICT;`);
 const increment=db.prepare(`INSERT INTO rate_limit_windows(
  scope,client_address,bucket,count,expires_at_ms) VALUES(?,?,?,1,?)
  ON CONFLICT(scope,client_address,bucket) DO UPDATE SET
   count=count+1,expires_at_ms=MAX(expires_at_ms,excluded.expires_at_ms)
  RETURNING count`);
 const cleanup=db.prepare('DELETE FROM rate_limit_windows WHERE expires_at_ms<=?');
 let closed=false,operations=0;
 return {
  shared:databasePath!==':memory:',
  consume({scope,clientAddress,bucket,limit,expiresAt,now}){
   if(closed)fail('closed');
   if(!SCOPE.test(scope||'')||!isIP(clientAddress||'')||
    !Number.isSafeInteger(bucket)||bucket<0||
    !Number.isSafeInteger(limit)||limit<1||limit>100000||
    !Number.isSafeInteger(expiresAt)||!Number.isSafeInteger(now)||expiresAt<=now)
    fail('invalid_consume');
   const row=increment.get(scope,clientAddress,bucket,expiresAt);
   operations++;
   if(operations%1000===0)cleanup.run(now);
   const count=Number(row?.count);
   if(!Number.isSafeInteger(count)||count<1)fail('invalid_count');
   return {count,limit};
  },
  close(){if(!closed){db.close();closed=true}}
 };
}
