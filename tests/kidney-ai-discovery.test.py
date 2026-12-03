import csv
import hashlib
import importlib.util
import json
import sys
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


MODULE_PATH = Path(__file__).parents[1] / "systemia/research/kidney-ai/pipeline.py"
SPEC = importlib.util.spec_from_file_location("kidney_ai_pipeline", MODULE_PATH)
PIPELINE = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
sys.modules[SPEC.name] = PIPELINE
SPEC.loader.exec_module(PIPELINE)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class KidneyAiDiscoveryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.input_dir = self.root / "input"
        self.output_dir = self.root / "output"
        self.input_dir.mkdir()
        rows = []
        for index, participant in enumerate(("P-A", "P-B", "P-C")):
            rng = np.random.default_rng(index + 41)
            base = np.full((768, 768, 3), (228, 190, 205), dtype=np.uint8)
            noise = rng.normal(0, 17 + index * 2, base.shape).astype(np.int16)
            image = Image.fromarray(np.clip(base.astype(np.int16) + noise, 0, 255).astype(np.uint8), "RGB")
            draw = ImageDraw.Draw(image)
            for offset in range(70, 700, 110):
                draw.ellipse((offset, 120 + index * 20, offset + 65, 185 + index * 20), outline=(95, 45, 110), width=8)
            if participant == "P-C":
                draw.rectangle((520, 520, 720, 720), fill=(95, 55, 125))
            name = f"{participant}.png"
            path = self.input_dir / name
            image.save(path)
            rows.append({
                "participant_id": participant,
                "file_name": name,
                "access": "open",
                "stain": "Frozen H&E",
                "split": "holdout" if participant == "P-C" else "development",
                "package_id": "fixture-" + participant,
                "source_url": f"https://atlas.kpmp.org/api/v1/file/download/fixture-{participant}/{name}",
                "sha256": digest(path),
            })
        self.manifest = self.input_dir / "manifest.csv"
        with self.manifest.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)

    def tearDown(self):
        self.temp.cleanup()

    def args(self):
        return Namespace(
            input_dir=str(self.input_dir),
            manifest=str(self.manifest),
            output_dir=str(self.output_dir),
            patch_size=128,
            stride=128,
            top_k=6,
        )

    def test_end_to_end_outputs_are_traceable_and_holdout_only(self):
        summary = PIPELINE.run(self.args())
        self.assertEqual(summary["status"], "completed_baseline_no_biological_claim")
        self.assertFalse(summary["claims_boundary"]["novel_biological_finding_claimed"])
        self.assertEqual(summary["data"]["development_participants"], 2)
        self.assertEqual(summary["data"]["holdout_participants"], 1)
        for name in ("summary.json", "provenance.json", "ranked_patches.csv", "holdout_top_candidates.png"):
            self.assertTrue((self.output_dir / name).is_file(), name)
        with (self.output_dir / "ranked_patches.csv").open(newline="", encoding="utf-8") as handle:
            ranked = list(csv.DictReader(handle))
        scored_holdout = [row for row in ranked if row["split"] == "holdout" and row["anomaly_score"]]
        self.assertTrue(scored_holdout)
        self.assertTrue(all(row["participant_id"] == "P-C" for row in scored_holdout))
        self.assertTrue(all(not row["artifact_reasons"] for row in scored_holdout))
        provenance = json.loads((self.output_dir / "provenance.json").read_text())
        self.assertTrue(all(row["access"] == "open" for row in provenance["slides"]))

    def test_controlled_data_is_refused(self):
        with self.manifest.open(encoding="utf-8") as handle:
            rows = list(csv.DictReader(handle))
        rows[0]["access"] = "controlled"
        with self.manifest.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)
        with self.assertRaisesRegex(ValueError, "controlled_or_unverified_data_refused"):
            PIPELINE.load_manifest(self.manifest, self.input_dir)

    def test_participant_leakage_is_refused(self):
        with self.manifest.open(encoding="utf-8") as handle:
            rows = list(csv.DictReader(handle))
        rows[2]["participant_id"] = rows[0]["participant_id"]
        with self.manifest.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=rows[0].keys())
            writer.writeheader()
            writer.writerows(rows)
        with self.assertRaisesRegex(ValueError, "participant_split_leakage"):
            PIPELINE.load_manifest(self.manifest, self.input_dir)


if __name__ == "__main__":
    unittest.main()
