"""Import explicit owner-reported historical observations into a NEW ledger only."""
import sys
from pathlib import Path
from portfolio_ledger_v5 import append_event, read_events

if len(sys.argv) != 2:
    raise SystemExit("usage: python seed_owner_reports_v5.py NEW_PRIVATE_LEDGER.jsonl")
path = Path(sys.argv[1])
if path.exists() and path.stat().st_size:
    raise SystemExit("refusing to seed a non-empty ledger")
if read_events(path):
    raise SystemExit("refusing to reuse an existing ledger")
UNKNOWN = {"wall_seconds":None,"cpu_seconds":None,"bytes_read":None,"bytes_written":None,"usd_micros":None,"energy_wh":None}

def ref(name):
    return [{"uri":f"conversation://owner-terminal/{name}","sha256":None,"provenance":"owner_terminal_transcript","note":"Owner-pasted terminal output; not independently authenticated."}]

events = [
{"import_id":"kidney-002k-original-grid","project_id":"kidney-ai","source_class":"owner_terminal_transcript","source_refs":ref("KIDNEY-002K"),"occurred_at":None,"outcome":"blocked","metrics":{"sampled_tiles":2912,"eligible_tiles":56,"eligible_fraction":56/2912,"eligible_blocks":10,"total_blocks":182,"provisional_role_quotas_met":False,"holdout_images_opened":0,"per_slide_role_counts":{"slide_1":{"fit":{"blocks":42,"eligible_blocks":1,"eligible_tiles":1},"calibration":{"blocks":42,"eligible_blocks":1,"eligible_tiles":7},"evaluation":{"blocks":42,"eligible_blocks":2,"eligible_tiles":12}},"slide_2":{"fit":{"blocks":19,"eligible_blocks":5,"eligible_tiles":30},"calibration":{"blocks":19,"eligible_blocks":1,"eligible_tiles":6},"evaluation":{"blocks":18,"eligible_blocks":0,"eligible_tiles":0}}}},"resource_actuals":UNKNOWN,"prospective":False,"policy_learning_eligible":False,"review_status":"pending"},
{"import_id":"kidney-002kb-four-grid-feasibility","project_id":"kidney-ai","source_class":"owner_terminal_transcript","source_refs":ref("KIDNEY-002K-B"),"occurred_at":None,"outcome":"blocked","metrics":{"tile_evaluations_across_overlapping_grids":17075,"slide_1_tile_evaluations":11475,"slide_2_tile_evaluations":5600,"slide_1_phases":[{"offset":[0,0],"blocks":126,"eligible_blocks":5,"eligible_tiles":35},{"offset":[160,0],"blocks":117,"eligible_blocks":6,"eligible_tiles":33},{"offset":[0,160],"blocks":112,"eligible_blocks":8,"eligible_tiles":28},{"offset":[160,160],"blocks":104,"eligible_blocks":6,"eligible_tiles":26}],"slide_2_phases":[{"offset":[0,0],"blocks":56,"eligible_blocks":7,"eligible_tiles":51},{"offset":[160,0],"blocks":56,"eligible_blocks":6,"eligible_tiles":42},{"offset":[0,160],"blocks":56,"eligible_blocks":8,"eligible_tiles":47},{"offset":[160,160],"blocks":56,"eligible_blocks":7,"eligible_tiles":50}],"candidate_phase_met_on_each_slide":False,"alternative_grids_overlap":True,"counts_must_not_be_summed_as_unique_observations":True,"holdout_images_opened":0},"resource_actuals":UNKNOWN,"prospective":False,"policy_learning_eligible":False,"review_status":"pending"},
{"import_id":"next-discovery-v4-v3-replay","project_id":"next-discovery","source_class":"chat_host_execution","source_refs":[{"uri":"artifact://next-discovery-v4/observed_replay.json","sha256":"ca7c124795d26db4208a168832241a7d0751f1a23273179c0e5779f71db64201","provenance":"chat_host_execution","note":"Chat-host execution artifact; not NextGen runtime evidence."}],"occurred_at":None,"outcome":"completed","metrics":{"manifest_entries_verified":12,"tests_passed":37,"tests_failed":0,"execution_environment":"chat_analysis_host","scientific_information_gain":None},"resource_actuals":{"wall_seconds":1.633553,"cpu_seconds":None,"bytes_read":None,"bytes_written":None,"usd_micros":None,"energy_wh":None},"prospective":False,"policy_learning_eligible":False,"review_status":"pending"}
]
for payload in events:
    append_event(path,"historical_import",payload)
print({"status":"HISTORICAL_IMPORT_ONLY","events_imported":len(events),"projects":["kidney-ai","next-discovery"],"prospective":False,"policy_learning_eligible":False,"ledger":str(path)})
