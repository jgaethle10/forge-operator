// Candidate asset catalog. Publisher-declared CC0; private review only.
export const FLEET_CANDIDATES=Object.freeze([
 {id:'bulldozer',triangles:18146,parts:['blade','ripper','track_L','track_R']},
 {id:'dump-truck',triangles:47410,parts:['front_frame','bed','wheel_FL','wheel_FR']},
 {id:'concrete-pump-truck',triangles:66298,parts:['turret','boom_1','boom_2','end_hose']}
].map(a=>Object.freeze({...a,version:'v1',url:'https://tevy.dev/models/'+a.id+'/v1/lod0.glb',licensePage:'https://tevy.dev/models/'+a.id,declaredLicense:'CC0-1.0'})));
export function fleetPose(id,t){
 if(!Number.isFinite(t))throw Error('invalid film time');
 const s=(a,b)=>{const u=Math.max(0,Math.min(1,(t-a)/(b-a)));return u*u*(3-2*u)};
 if(id==='bulldozer')return {visible:t>=9&&t<32,x:-2.7+1.6*s(16,29),z:6.7-3.8*s(9,16)+4.2*s(29,32),yaw:0,role:'clearing and grading'};
 if(id==='dump-truck')return {visible:t>=19&&t<49,x:3.6,z:7.8-4.3*s(19,29)+4.3*s(39,49),yaw:t<39?Math.PI:0,role:'material hauling'};
 if(id==='concrete-pump-truck')return {visible:t>=46&&t<61,x:-3.3,z:7.5-4.7*s(46,50)+4.7*s(57,61),yaw:0,role:'foundation support'};
 throw Error('unknown equipment');
}
