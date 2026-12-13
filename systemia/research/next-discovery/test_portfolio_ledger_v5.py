import copy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from portfolio_ledger_v5 import append_event, read_events, verify_events, portfolio_report, canonical_hash, SCHEMA

T0="2026-12-13T10:00:00+00:00"; T1="2026-12-13T10:01:00+00:00"; T2="2026-12-13T10:02:00+00:00"
REF=[{"uri":"conversation://owner-terminal/KIDNEY-002K","sha256":None,"provenance":"owner_terminal_transcript"}]
RES={"wall_seconds":None,"cpu_seconds":None,"bytes_read":None,"bytes_written":None,"usd_micros":None,"energy_wh":None}

def event(seq, prev, kind, payload, when=T0):
    e={"schema":SCHEMA,"seq":seq,"prev":prev,"recorded_at":when,"kind":kind,"payload":payload}
    e["sha256"]=canonical_hash(e); return e

def fixture():
    plan={"round_id":"round-001","project_id":"kidney-ai","candidates":[{"candidate_id":"wsi-audit","expected_minutes":2,"predicted_value":3.0,"held":False},{"candidate_id":"fresh-holdout","expected_minutes":3,"predicted_value":9.0,"held":True}],"budget_minutes":10,"reserve_minutes":5,"recommendations":{"static-v30":["wsi-audit"]},"execution_authorized":False,"estimates_only":True,"source_refs":REF}
    e0=event(0,"0"*64,"plan",plan,T0)
    anchor={"round_id":"round-001","plan_sha256":e0["sha256"],"external_reference":"https://github.com/example/repo/issues/1#issuecomment-1","verification_status":"unverified_external_assertion"}
    e1=event(1,e0["sha256"],"anchor",anchor,T1)
    obs={"round_id":"round-001","project_id":"kidney-ai","candidate_id":"wsi-audit","observed_policy":"static-v30","started_at":T1,"finished_at":T2,"outcome":"blocked","resource_actuals":RES,"metrics":{"eligible_tiles":56,"sampled_tiles":2912},"evidence_refs":REF,"review_status":"pending","measured_information_gain":None,"counterfactual_utility":None}
    e2=event(2,e1["sha256"],"observation",obs,T2)
    return [e0,e1,e2]

class LedgerTests(unittest.TestCase):
    def setUp(self): self.rows=fixture()
    def rehash(self, rows):
        import hashlib, json
        prev="0"*64
        for i,e in enumerate(rows):
            e["seq"]=i; e["prev"]=prev
            raw=json.dumps({k:v for k,v in e.items() if k!="sha256"},sort_keys=True,separators=(",",":"),allow_nan=True).encode()
            e["sha256"]=hashlib.sha256(raw).hexdigest(); prev=e["sha256"]
        return rows
    def test_valid_chain(self): self.assertEqual(verify_events(self.rows),self.rows[-1]["sha256"])
    def test_tamper_detected(self):
        self.rows[0]["payload"]["budget_minutes"]=99
        with self.assertRaises(ValueError): verify_events(self.rows)
    def test_reorder_detected(self):
        with self.assertRaises(ValueError): verify_events(self.rows[::-1])
    def test_held_candidate_cannot_be_selected(self):
        r=copy.deepcopy(self.rows); r[0]["payload"]["recommendations"]["static-v30"]=["fresh-holdout"]; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_budget_reserve_enforced(self):
        r=copy.deepcopy(self.rows); r[0]["payload"]["candidates"][0]["expected_minutes"]=6; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_anchor_must_bind_plan(self):
        r=copy.deepcopy(self.rows); r[1]["payload"]["plan_sha256"]="0"*64; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_anchor_must_precede_execution(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["started_at"]="2026-12-13T09:59:00+00:00"; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_unselected_observation_rejected(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["candidate_id"]="fresh-holdout"; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_project_mismatch_rejected(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["project_id"]="earth-pulse"; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_missing_cost_is_not_zero(self):
        summary=portfolio_report(self.rows); self.assertIsNone(summary["projects"]["kidney-ai"]["prospective_resources"]["wall_seconds"])
    def test_negative_resource_rejected(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["resource_actuals"]["wall_seconds"]=-1; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_nonfinite_metric_rejected(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["metrics"]["bad"]=float("nan"); self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_unreviewed_information_gain_rejected(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["measured_information_gain"]=1.0; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_duplicate_observation_rejected(self):
        r=copy.deepcopy(self.rows); r.append(copy.deepcopy(r[-1])); self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_historical_import_never_prospective(self):
        p={"import_id":"kidney-002k","project_id":"kidney-ai","source_class":"owner_terminal_transcript","source_refs":REF,"occurred_at":None,"outcome":"blocked","metrics":{"eligible_tiles":56,"sampled_tiles":2912},"resource_actuals":RES,"prospective":False,"policy_learning_eligible":False,"review_status":"pending"}
        r=[event(0,"0"*64,"historical_import",p)]
        self.assertEqual(verify_events(r),r[0]["sha256"])
        p["policy_learning_eligible"]=True; r=[event(0,"0"*64,"historical_import",p)]
        with self.assertRaises(ValueError): verify_events(r)
    def test_review_binds_exact_observation(self):
        r=copy.deepcopy(self.rows); p={"round_id":"round-001","candidate_id":"wsi-audit","observation_sha256":"0"*64,"reviewer_id":"reviewer-1","reviewer_authentication":"unverified_identity_assertion","disposition":"accepted","review_reference":"https://example.org/review/1"}; r.append(event(3,r[-1]["sha256"],"review",p,T2))
        with self.assertRaises(ValueError): verify_events(r)
    def test_reviewer_authentication_not_overstated(self):
        r=copy.deepcopy(self.rows); p={"round_id":"round-001","candidate_id":"wsi-audit","observation_sha256":r[-1]["sha256"],"reviewer_id":"reviewer-1","reviewer_authentication":"authenticated","disposition":"accepted","review_reference":"https://example.org/review/1"}; r.append(event(3,r[-1]["sha256"],"review",p,T2))
        with self.assertRaises(ValueError): verify_events(r)
    def test_report_never_promotes_policy(self):
        x=portfolio_report(self.rows); self.assertFalse(x["automatic_training"]); self.assertFalse(x["policy_promotion"]); self.assertFalse(x["execution_authorized"])
    def test_append_and_read_private_file(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"ledger.jsonl"; p.parent.chmod(0o700)
            plan=append_event(p,"plan",self.rows[0]["payload"])
            anchor_p=dict(self.rows[1]["payload"]); anchor_p["plan_sha256"]=plan["sha256"]
            anchor=append_event(p,"anchor",anchor_p)
            obs=copy.deepcopy(self.rows[2]["payload"]); obs["started_at"]=anchor["recorded_at"]; obs["finished_at"]=anchor["recorded_at"]
            append_event(p,"observation",obs)
            self.assertEqual(len(read_events(p)),3); self.assertEqual(p.stat().st_mode & 0o777,0o600)
    def test_world_readable_ledger_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"ledger.jsonl"; p.write_text(""); p.chmod(0o644)
            with self.assertRaises(PermissionError): read_events(p)
    def test_unknown_provenance_rejected(self):
        r=copy.deepcopy(self.rows); r[2]["payload"]["evidence_refs"][0]["provenance"]="trust-me"; self.rehash(r)
        with self.assertRaises(ValueError): verify_events(r)
    def test_owner_history_seed_keeps_projects_separate(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"portfolio.jsonl"
            run=subprocess.run([sys.executable,str(Path(__file__).with_name("seed_owner_reports_v5.py")),str(p)],capture_output=True,text=True)
            self.assertEqual(run.returncode,0,run.stderr)
            rows=read_events(p); summary=portfolio_report(rows)
            self.assertEqual(len(rows),3); self.assertEqual(set(summary["projects"]),{"kidney-ai","next-discovery"})
            self.assertEqual(summary["projects"]["kidney-ai"]["historical_imports"],2)
            self.assertEqual(summary["projects"]["next-discovery"]["historical_imports"],1)
            self.assertEqual(summary["projects"]["kidney-ai"]["historical_outcomes"],{"blocked":2})
            self.assertEqual(summary["projects"]["next-discovery"]["historical_outcomes"],{"completed":1})
            self.assertFalse(summary["automatic_training"])
            self.assertIsNone(summary["projects"]["kidney-ai"]["historical_resources"]["wall_seconds"])
            self.assertEqual(summary["projects"]["next-discovery"]["historical_resources"]["wall_seconds"],1.633553)
            kidney=next(e["payload"] for e in rows if e["payload"].get("import_id")=="kidney-002kb-four-grid-feasibility")
            self.assertTrue(kidney["metrics"]["counts_must_not_be_summed_as_unique_observations"])
    def test_owner_history_seed_refuses_nonempty_ledger(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"portfolio.jsonl"; p.write_text("existing\n"); p.chmod(0o600)
            run=subprocess.run([sys.executable,str(Path(__file__).with_name("seed_owner_reports_v5.py")),str(p)],capture_output=True,text=True)
            self.assertNotEqual(run.returncode,0); self.assertEqual(p.read_text(),"existing\n")

if __name__ == "__main__": unittest.main(verbosity=2)
