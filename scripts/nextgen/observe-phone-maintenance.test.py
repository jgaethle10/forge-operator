import copy
import datetime as dt
import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location("observe",Path(__file__).with_name("observe-phone-maintenance.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class Gate(unittest.TestCase):
    def setUp(self):
        self.now=dt.datetime(2026,12,31,2,0,0,tzinfo=dt.timezone.utc)
        stamp=self.now.isoformat()
        tick=int(self.now.timestamp()//300)
        self.core={"schema":m.SCHEMA,"running":True,"observed_at":stamp,
            "service_count":3,"failed_count":1,"held_count":0,
            "services":[{"service_key":m.SENTINEL,"status":"failed"},
                        {"service_key":m.COMPANY,"status":"healthy"},
                        {"service_key":"compute","status":"running"}]}
        self.sentinel={"schema":"evercraft.portfolio-sentinel.cycle.v1","observed_at":stamp,
            "summary":{"blocking_findings":1},"findings":[{"severity":"high"}]}
        self.company={"tick":tick}
        self.latest={"tick":tick}
        self.worker={"schema":"evercraft.node002.persistent-outbound-worker-status.v1",
            "node_id":"evercraft-node002-nextgen","ready":True,"state":"registered",
            "last_error_code":None,"command_policy":"content-hash-only",
            "workload_allowlist":["systemia.content-hash.v1"],"no_remote_exec":True,
            "no_remote_fs":True,"no_service_lifecycle":True,"observed_at":stamp,
            "last_successful_poll_at":stamp}
    def assess(self):
        return m.assess(self.core,self.sentinel,self.company,self.latest,self.worker,self.now)
    def test_documented_hold_does_not_authorize_release(self):
        a=self.assess()
        self.assertEqual(a["failed"],[m.SENTINEL])
        self.assertFalse(a["activation_authorized"])
        self.assertFalse(a["portfolio_release_health_waived"])
    def test_unexplained_sentinel_failure(self):
        self.sentinel["summary"]["blocking_findings"]=0
        with self.assertRaises(ValueError): self.assess()
    def test_stale_sentinel(self):
        self.sentinel["observed_at"]=(self.now-dt.timedelta(minutes=16)).isoformat()
        with self.assertRaises(ValueError): self.assess()
    def test_other_failure(self):
        self.core["services"][2]["status"]="failed"
        self.core["failed_count"]=2
        with self.assertRaises(ValueError): self.assess()
    def test_held_lane(self):
        self.core["services"][2]["status"]="held"
        self.core["held_count"]=1
        with self.assertRaises(ValueError): self.assess()
    def test_bad_counts(self):
        self.core["failed_count"]=0
        with self.assertRaises(ValueError): self.assess()
    def test_duplicate_inventory(self):
        self.core["services"][2]["service_key"]=m.COMPANY
        with self.assertRaises(ValueError): self.assess()
    def test_uncommitted_tick(self):
        self.latest["tick"]+=1
        with self.assertRaises(ValueError): self.assess()
    def test_stale_worker(self):
        self.worker["last_successful_poll_at"]=(self.now-dt.timedelta(seconds=36)).isoformat()
        with self.assertRaises(ValueError): self.assess()
    def test_scope_widened(self):
        self.worker["no_remote_exec"]=False
        with self.assertRaises(ValueError): self.assess()
    def test_new_tick_no_new_failure(self):
        a=self.assess()
        b=copy.deepcopy(a);b["tick"]+=1
        self.assertEqual(m.compare(a,b)["state"],"maintenance_continuity_observed")
    def test_no_tick_no_pass(self):
        a=self.assess()
        with self.assertRaises(ValueError):m.compare(a,a)
    def test_new_failure_not_allowed(self):
        a=self.assess();a["failed"]=[]
        b=self.assess();b["tick"]+=1
        with self.assertRaises(ValueError):m.compare(a,b)
    def test_inventory_change_not_allowed(self):
        a=self.assess();b=copy.deepcopy(a);b["service_keys"].append("extra");b["tick"]+=1
        with self.assertRaises(ValueError):m.compare(a,b)

if __name__=="__main__":
    unittest.main()
