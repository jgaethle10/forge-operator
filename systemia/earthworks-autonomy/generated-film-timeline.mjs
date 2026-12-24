// Existing EarthWorks controller provides the simulation state; no new scheduler or actuation.
import {createFleetController} from './fleet-controller.mjs';
export function buildWorksiteFilm({seconds=120,stepSeconds=1}={}){
 if(!Number.isInteger(seconds)||seconds<1||seconds>600||!Number.isInteger(stepSeconds)||stepSeconds!==1)throw Error('worksite_film_budget');
 const sim=createFleetController();
 const frames=[];
 const snapshot=()=>{const s=sim.snapshot();return {simSeconds:s.simSeconds,modeled:{tonsMoved:s.tonsMoved,tonsProcessed:s.tonsProcessed,stockpileTons:s.stockpileTons,cyclesCompleted:s.cyclesCompleted},machines:s.fleet.map(m=>({id:m.id,kind:m.kind,zone:m.zone,state:m.state,progress:m.progress,payloadTons:m.payloadTons,commandedSpeedMps:m.commandedSpeedMps,queueAge:m.queueAge??null}))}};
 frames.push(snapshot());
 for(let i=0;i<seconds;i++){sim.step(stepSeconds);frames.push(snapshot())}
 const phases=['approach','loading','haul','dump','return','queue'];
 const truck=frames[0].machines.find(m=>m.kind==='haul_truck').id;
 const segments=[];
 for(const f of frames){const m=f.machines.find(m=>m.id===truck),prev=segments.at(-1);if(prev?.state===m.state)prev.lastSimSecond=f.simSeconds;else segments.push({state:m.state,firstSimSecond:f.simSeconds,lastSimSecond:f.simSeconds});}
 let cursor=0;
 for(const s of segments){if(s.state===phases[cursor])cursor++;}
 return {schema:'evercraft.earthworks.generated-film-timeline.v1',evidenceKind:'synthetic_simulation',controllerVersion:sim.snapshot().version,stepSeconds,durationSimSeconds:seconds,frames,focusTruckId:truck,focusSegments:segments,completeModeledLoop:cursor===phases.length,renderPlan:{source:'original_procedural_assets_required',camera:['aerial_establishing','load_face','haul_corridor','dump_pad','return_corridor','aerial_close'],continuousWorldState:true,visualTimebase:'simulation_seconds',requiredAssetReview:true},actualFootage:false,renderedVideo:false,physicalAccuracyVerified:false,customerDeliveryAuthorized:false,publicationAuthorized:false,physicalControlAuthorized:false,reviewRequired:true};
}
