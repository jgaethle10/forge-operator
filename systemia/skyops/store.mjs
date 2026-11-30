import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {admitReservation,authorizeSkyOpsActor,validateSkyOpsTenant}
 from './domain.mjs';

const SCHEMA_VERSION=1;
const KEY=/^[a-z0-9][a-z0-9-]{1,90}$/;
function fail(code){throw new Error(`skyops_store_${code}`)}
function json(value){return JSON.stringify(value)}
function parse(value){return JSON.parse(value)}

export function openSkyOpsStore({databasePath}={}){
 if(typeof databasePath!=='string'||!databasePath)fail('database_path_required');
 if(databasePath!==':memory:'){
  const parent=path.dirname(path.resolve(databasePath));
  fs.mkdirSync(parent,{recursive:true,mode:0o700});
  if(fs.lstatSync(parent).isSymbolicLink()||(fs.statSync(parent).mode&0o077)!==0)
   fail('unsafe_database_parent');
 }
 const db=new DatabaseSync(databasePath);
 if(databasePath!==':memory:')fs.chmodSync(databasePath,0o600);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
 db.exec(`
  CREATE TABLE IF NOT EXISTS schema_meta(version INTEGER NOT NULL);
  INSERT INTO schema_meta(version) SELECT ${SCHEMA_VERSION} WHERE NOT EXISTS(SELECT 1 FROM schema_meta);
  CREATE TABLE IF NOT EXISTS facilities(
   tenant_key TEXT NOT NULL, facility_key TEXT NOT NULL, capacity INTEGER NOT NULL,
   timezone TEXT NOT NULL, rate_cents_per_day INTEGER NOT NULL,
   access_fee_cents INTEGER NOT NULL DEFAULT 0, tax_basis_points INTEGER NOT NULL DEFAULT 0,
   active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL,
   PRIMARY KEY(tenant_key,facility_key), CHECK(capacity>0), CHECK(active IN(0,1))
  );
  CREATE TABLE IF NOT EXISTS reservations(
   reservation_id TEXT PRIMARY KEY, tenant_key TEXT NOT NULL, facility_key TEXT NOT NULL,
   idempotency_key TEXT NOT NULL, customer_ref TEXT NOT NULL,
   arrival_at TEXT NOT NULL, departure_at TEXT NOT NULL, status TEXT NOT NULL,
   price_json TEXT NOT NULL, created_at TEXT NOT NULL,
   UNIQUE(tenant_key,idempotency_key),
   FOREIGN KEY(tenant_key,facility_key) REFERENCES facilities(tenant_key,facility_key)
  );
  CREATE INDEX IF NOT EXISTS idx_skyops_reservation_window
   ON reservations(tenant_key,facility_key,status,arrival_at,departure_at);
  CREATE TABLE IF NOT EXISTS audit_events(
   event_id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_key TEXT NOT NULL,
   facility_key TEXT NOT NULL, event_type TEXT NOT NULL, subject_ref TEXT NOT NULL,
   occurred_at TEXT NOT NULL, metadata_json TEXT NOT NULL
  );
 `);
 const version=Number(db.prepare('SELECT version FROM schema_meta LIMIT 1').get()?.version);
 if(version!==SCHEMA_VERSION){db.close();fail('unsupported_schema_version')}

 const upsertFacility=db.prepare(`INSERT INTO facilities(
  tenant_key,facility_key,capacity,timezone,rate_cents_per_day,access_fee_cents,
  tax_basis_points,active,created_at) VALUES(?,?,?,?,?,?,?,?,?)
  ON CONFLICT(tenant_key,facility_key) DO UPDATE SET
  capacity=excluded.capacity,timezone=excluded.timezone,
  rate_cents_per_day=excluded.rate_cents_per_day,
  access_fee_cents=excluded.access_fee_cents,tax_basis_points=excluded.tax_basis_points,
  active=excluded.active`);
 const facilityQuery=db.prepare('SELECT * FROM facilities WHERE tenant_key=? AND facility_key=?');
 const idempotencyQuery=db.prepare('SELECT * FROM reservations WHERE tenant_key=? AND idempotency_key=?');
 const overlapQuery=db.prepare(`SELECT * FROM reservations WHERE tenant_key=? AND facility_key=?
  AND status IN('pending_payment','confirmed','checked_in','retrieval_requested','staged')
  AND arrival_at < ? AND departure_at > ? ORDER BY created_at,reservation_id`);
 const insertReservation=db.prepare(`INSERT INTO reservations(
  reservation_id,tenant_key,facility_key,idempotency_key,customer_ref,
  arrival_at,departure_at,status,price_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`);
 const audit=db.prepare(`INSERT INTO audit_events(
  tenant_key,facility_key,event_type,subject_ref,occurred_at,metadata_json)
  VALUES(?,?,?,?,?,?)`);
 const listReservations=db.prepare(`SELECT * FROM reservations
  WHERE tenant_key=? AND facility_key=? ORDER BY arrival_at,reservation_id LIMIT ?`);
 const listAudit=db.prepare(`SELECT * FROM audit_events
  WHERE tenant_key=? AND facility_key=? ORDER BY event_id LIMIT ?`);
 let closed=false;
 function check(){if(closed)fail('closed')}
 function rowReservation(row){return row?{...row,price:parse(row.price_json),price_json:undefined}:null}
 function configureFacility(input){
  check();
  const scope=validateSkyOpsTenant(input);
  for(const [name,value,min,max] of [
   ['rate_cents_per_day',input.rate_cents_per_day,1,10000000],
   ['access_fee_cents',input.access_fee_cents??0,0,10000000],
   ['tax_basis_points',input.tax_basis_points??0,0,10000]
  ])if(!Number.isSafeInteger(value)||value<min||value>max)fail(`invalid_${name}`);
  const createdAt=new Date(input.created_at||Date.now());
  if(!Number.isFinite(createdAt.getTime()))fail('invalid_created_at');
  upsertFacility.run(scope.tenant_key,scope.facility_key,scope.capacity,scope.timezone,
   input.rate_cents_per_day,input.access_fee_cents??0,input.tax_basis_points??0,
   input.active===false?0:1,createdAt.toISOString());
  return {...scope,rate_cents_per_day:input.rate_cents_per_day,
   access_fee_cents:input.access_fee_cents??0,tax_basis_points:input.tax_basis_points??0,
   active:input.active!==false};
 }
 function createReservation({tenant_key,facility_key,request}){
  check();
  if(!KEY.test(tenant_key||'')||!KEY.test(facility_key||''))fail('invalid_scope');
  db.exec('BEGIN IMMEDIATE');
  try{
   const facility=facilityQuery.get(tenant_key,facility_key);
   if(!facility||Number(facility.active)!==1)fail('facility_unavailable');
   const existing=idempotencyQuery.get(tenant_key,request?.idempotency_key||'');
   if(existing){db.exec('COMMIT');return {accepted:true,duplicate:true,reservation:rowReservation(existing)}}
   const overlaps=overlapQuery.all(tenant_key,facility_key,request?.departure_at,request?.arrival_at)
    .map(rowReservation);
   const result=admitReservation({
    tenant:{tenant_key,facility_key,capacity:Number(facility.capacity),timezone:facility.timezone},
    reservations:overlaps,request,
    pricing:{rate_cents_per_day:Number(facility.rate_cents_per_day),
     access_fee_cents:Number(facility.access_fee_cents),
     tax_basis_points:Number(facility.tax_basis_points)}
   });
   if(!result.accepted){db.exec('COMMIT');return result}
   const row=result.reservation;
   insertReservation.run(row.reservation_id,row.tenant_key,row.facility_key,
    row.idempotency_key,row.customer_ref,row.arrival_at,row.departure_at,row.status,
    json(row.price),row.created_at);
   audit.run(row.tenant_key,row.facility_key,'reservation_admitted',row.reservation_id,
    row.created_at,json({status:row.status,total_cents:row.price.total_cents}));
   db.exec('COMMIT');
   return result;
  }catch(error){
   try{db.exec('ROLLBACK')}catch{}
   throw error;
  }
 }
 function authorizedList({actor,tenant_key,facility_key,limit=200}){
  check();
  const auth=authorizeSkyOpsActor({actor,tenant_key,facility_key,
   allowed_roles:['owner','admin','manager','employee']});
  if(!auth.authorized)fail('access_denied');
  return listReservations.all(tenant_key,facility_key,
   Math.max(1,Math.min(1000,Number(limit)||200))).map(rowReservation);
 }
 return {
  schemaVersion:SCHEMA_VERSION,configureFacility,createReservation,
  listReservations:authorizedList,
  listAudit({actor,tenant_key,facility_key,limit=200}){
   check();
   const auth=authorizeSkyOpsActor({actor,tenant_key,facility_key,
    allowed_roles:['owner','admin','manager']});
   if(!auth.authorized)fail('access_denied');
   return listAudit.all(tenant_key,facility_key,
    Math.max(1,Math.min(1000,Number(limit)||200))).map(row=>({...row,metadata:parse(row.metadata_json),metadata_json:undefined}));
  },
  createBackup({backupPath}){
   check();
   if(databasePath===':memory:')fail('backup_requires_file_database');
   if(typeof backupPath!=='string'||!path.isAbsolute(backupPath)||fs.existsSync(backupPath))
    fail('invalid_backup_path');
   const parent=path.dirname(backupPath);
   fs.mkdirSync(parent,{recursive:true,mode:0o700});
   if(fs.lstatSync(parent).isSymbolicLink()||(fs.statSync(parent).mode&0o077)!==0)
    fail('unsafe_backup_parent');
   const escaped=backupPath.replaceAll("'","''");
   db.exec(`VACUUM INTO '${escaped}'`);
   fs.chmodSync(backupPath,0o600);
   const verify=new DatabaseSync(backupPath,{readOnly:true});
   const restoredVersion=Number(verify.prepare('SELECT version FROM schema_meta LIMIT 1').get()?.version);
   const counts=verify.prepare('SELECT COUNT(*) AS reservations FROM reservations').get();
   verify.close();
   if(restoredVersion!==SCHEMA_VERSION)fail('backup_verification_failed');
   const digest=createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');
   return {schema:'evercraft.skyops.backup-receipt.v1',schema_version:restoredVersion,
    reservations:Number(counts.reservations),bytes:fs.statSync(backupPath).size,
    sha256:digest,mode:fs.statSync(backupPath).mode&0o777};
  },
  close(){if(!closed){db.close();closed=true}}
 };
}
