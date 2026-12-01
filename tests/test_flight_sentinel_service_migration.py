"""Independent offline tests for NextGen Systemia service retirement safety."""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] /
                       "systemia" / "organism"))
from flight_sentinel_service_migration import summarize_removal_history


class MigrationEvidenceTests(unittest.TestCase):
    def test_actual_owner_observation_is_release_hold(self):
        sample = [
            {"service_key": "rivet-session-freshness",
             "status": "disabled", "run_count": 0,
             "last_exit_code": None, "last_completed_at": None},
            {"service_key": "kaidance-public-demand-documents",
             "status": "idle", "run_count": 371,
             "last_exit_code": 0,
             "last_completed_at": "2026-12-01T01:31:54.680Z"},
        ]
        report = summarize_removal_history(
            ["kaidance-public-demand-documents", "rivet-session-freshness"],
            sample,
        )
        self.assertEqual(report["release_gate"], "HOLD_REMOVED_SERVICE_WITH_HISTORY")
        self.assertTrue(report["removed_service_with_run_history"])
        self.assertTrue(report["removed_service_currently_active_or_idle"])
        found = {s["service_key"]: s for s in report["removed_services"]}
        self.assertEqual(found["kaidance-public-demand-documents"]["run_count"], 371)
        self.assertEqual(found["kaidance-public-demand-documents"]["last_exit_code"], 0)
        self.assertFalse(found["rivet-session-freshness"]["scheduling_history_present"])
        self.assertFalse(any(s["retirement_automatically_authorized"] for s in found.values()))

    def test_disabled_without_history_still_needs_independent_review(self):
        r = summarize_removal_history(
            ["obsolete"], [{"service_key": "obsolete", "status": "disabled", "run_count": 0}])
        self.assertEqual(r["release_gate"], "HOLD_REMOVED_SERVICE_REVIEW_REQUIRED")
        self.assertFalse(r["removed_service_with_run_history"])

    def test_no_removals_only_exposes_no_removal_gate(self):
        r = summarize_removal_history([], [])
        self.assertEqual(r["release_gate"], "NO_REMOVED_SERVICES")
        self.assertEqual(r["removed_services"], [])

    def test_missing_supervisor_rows_fail_conservatively(self):
        r = summarize_removal_history(["important"], [])
        self.assertEqual(r["removed_services"][0]["supervisor_rows"], 0)
        self.assertEqual(r["removed_services"][0]["status"], "unknown")
        self.assertTrue(r["removed_services"][0]["migration_review_required"])
        self.assertNotEqual(r["release_gate"], "NO_REMOVED_SERVICES")

    def test_duplicate_supervisor_rows_are_not_trusted(self):
        r = summarize_removal_history(["important"], [
            {"service_key": "important", "status": "idle", "run_count": 4},
            {"service_key": "important", "status": "disabled", "run_count": 0},
        ])
        self.assertEqual(r["removed_services"][0]["supervisor_rows"], 2)
        self.assertEqual(r["removed_services"][0]["status"], "unknown")
        self.assertTrue(r["removed_services"][0]["migration_review_required"])

    def test_untrusted_unbounded_fields_never_leave_owner_machine(self):
        r = summarize_removal_history(["safe"], [
            {"service_key": "safe", "status": "secrets:/private/path",
             "run_count": -10, "last_exit_code": "TOKEN",
             "last_completed_at": "SECRET", "private_token": "SENSITIVE"}])
        s = str(r)
        self.assertNotIn("TOKEN", s)
        self.assertNotIn("SENSITIVE", s)
        self.assertNotIn("SECRET", s)
        self.assertNotIn("/private/path", s)
        self.assertEqual(r["removed_services"][0]["run_count"], None)

    def test_out_of_scope_row_discarded(self):
        r = summarize_removal_history(["safe"], [
            {"service_key": "unrelated", "status": "running", "run_count": 200,
             "private_token": "NEVER_DISPLAY"},
        ])
        self.assertNotIn("NEVER_DISPLAY", str(r))
        self.assertEqual(r["removed_services"][0]["supervisor_rows"], 0)

    def test_reject_unsafe_input_scope(self):
        with self.assertRaises(ValueError):
            summarize_removal_history(["repeat", "repeat"], [])
        with self.assertRaises(ValueError):
            summarize_removal_history(["safe"], {"status": "running"})

    def test_no_runtime_io_or_authority_claim(self):
        r = summarize_removal_history(["safe"], [])
        self.assertTrue(r["observational_only"])
        self.assertFalse(r["physical_or_network_action_performed"])
        self.assertTrue(r["no_unreviewed_service_removal_allowed"])


if __name__ == "__main__":
    unittest.main()
