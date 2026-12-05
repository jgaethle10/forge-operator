import {openSkyOpsRateLimitStore} from '../../systemia/skyops/rate-limit-store.mjs';
import {createSkyOpsRequestGuard} from '../../systemia/skyops/security.mjs';
const [databasePath]=process.argv.slice(2),store=openSkyOpsRateLimitStore({databasePath});
try{
 const guard=createSkyOpsRequestGuard({allowedOrigins:['https://parking.example'],bookingLimit:4,
  windowMs:60000,clock:()=>10000,rateLimiter:store});
 const result=guard.inspect({method:'POST',path:'/v1/book',origin:'https://parking.example',
  clientAddress:'203.0.113.44',routeClass:'booking'});
 process.stdout.write(JSON.stringify({status:result.status,allowed:result.allowed}));
}finally{store.close()}
