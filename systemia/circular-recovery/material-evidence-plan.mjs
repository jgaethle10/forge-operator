// Convert the owner-reconciled public observations into reported TOWI context.
// No dossier write, grant, admission, runtime dispatch or inference of supply.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {prepareRecoveryEvidence} from './seed-evidence-plan.mjs';
const read=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url),'utf8'));
const observations=read('./wa-material-observations.v1.json');
const receipt=read('./wa-owner-reconciliation.v1.json');
const sources=read('./wa-source-acquisition.v1.json');
const hash=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
const streamBySeed={'cr-001-plastic':'plastic','cr-002-tire':'tire','cr-003-biomass':'biomass'};
export function prepareMaterialRecoveryEvidence(options={}){
 const seedPlan=prepareRecoveryEvidence(options);
 if(receipt.schema!=='evercraft.circular-recovery.owner-reconciliation-receipt.v1'||
    receipt.packetSha256!==observations.packetSha256||
    receipt.selectedCellsMatched!==observations.observations.length||
    receipt.derivedValuesMatched!==observations.derived.length||
    receipt.evidenceState!=='owner_reported_reconciliation_pass'||
    receipt.availableSupplyVerified!==false||receipt.wholeDatasetVerified!==false)
   throw Error('material_reconciliation_required');
 const dossier=options.towiResident.dossier(options.dossierId);
 if(hash(dossier)!==seedPlan.dossierDigest)throw Error('recovery_dossier_revision_mismatch');
 const stream=streamBySeed[options.seedId];
 if(!stream)throw Error('material_seed_not_supported');
 const candidates=observations.observations.filter(row=>row.stream===stream).map(row=>{
   const source=sources.sources.find(s=>s.key===row.sourceKey);
   const capture=sources.ownerReportedCaptures.find(s=>s.sourceKey===row.sourceKey);
   if(!source||capture?.sha256!==row.workbookSha256||row.evidenceState!=='reported'||
      row.availableSupplyVerified!==false||row.year!==2024||row.geography!=='Washington')
     throw Error('material_source_binding_invalid');
   const ref='ecology-workbook:'+row.workbookSha256+'#'+encodeURIComponent(row.sheet)+'!'+row.valueCell;
   const evidence={source_family:'wa-ecology',independence_group:'wa-ecology',evidence_state:'reported',
    relationship:'context',observed_at:'2026-11-30T00:00:00.000Z',
    provenance_refs:[source.url,ref],summary:row.year+' Washington | '+row.material+' | '+row.metric+' | '+row.reportedValue+' '+row.unitAsPrinted+' (reported collection; not available supply).',reliability:0.5};
   return {...evidence,evidence_id:'towi-evidence:recovery-material-'+hash([row.sourceKey,row.sheet,row.valueCell,row.workbookSha256,evidence]).slice(7)};
 });
 if(!candidates.length)throw Error('material_seed_empty');
 const pending=candidates.filter(row=>!(dossier.research_evidence||[]).some(x=>x.evidence_id===row.evidence_id));
 return {...seedPlan,schema:'evercraft.circular-recovery.material-evidence-plan.v1',
  packetSha256:receipt.packetSha256,ownerReportedReconciliationMatched:true,
  materialEvidencePending:pending,materialEvidenceAlreadyPresent:candidates.length-pending.length,
  materialAgencyFamilies:1,availableSupplyVerified:false,wholeDatasetVerified:false,
  physicalExecution:false,commercialCommitment:false};
}
