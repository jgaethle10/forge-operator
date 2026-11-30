import {openSkyOpsStore} from '../../systemia/skyops/store.mjs';
const [databasePath,n]=process.argv.slice(2);
const store=openSkyOpsStore({databasePath});
try{
 const result=store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:{
  idempotency_key:`worker:checkout:${n.padStart(4,'0')}`,customer_ref:`worker_customer_${n.padStart(4,'0')}`,
  arrival_at:'2026-12-01T18:00:00Z',departure_at:'2026-12-02T18:00:00Z',
  requested_at:`2026-11-30T08:00:0${n}Z`}});
 process.stdout.write(JSON.stringify(result));
}finally{store.close()}
