#!/usr/bin/env python3
"""Reconcile selected reviewed observations against the exact owner-exported packet, offline."""
import hashlib
import json
from decimal import Decimal
from pathlib import Path
import sys

def verify(packet_bytes, registry):
    if hashlib.sha256(packet_bytes).hexdigest() != registry["packetSha256"]:
        raise ValueError("review packet digest mismatch")
    packet = json.loads(packet_bytes)
    if packet["schema"] != "evercraft.circular-recovery.research-packet.v1" or packet["sources_integrity_checked"] != 4:
        raise ValueError("unexpected review packet")
    sources = {p["sourceKey"]: p for p in packet["previews"]}
    def cell(key, sheet, ref):
        matches = [c for s in sources[key]["sheets"] if s["sheet"] == sheet
                   for r in s["preview"] for c in r["cells"] if c["cell"] == ref]
        if len(matches) != 1 or matches[0]["textTruncated"]:
            raise ValueError("missing, ambiguous or truncated cell: " + ref)
        return matches[0]
    seen = set()
    for r in registry["observations"]:
        key, sheet = r["sourceKey"], r["sheet"]
        identity = (key, sheet, r["valueCell"])
        if identity in seen:
            raise ValueError("duplicate observation")
        seen.add(identity)
        if sources[key]["sha256"] != r["workbookSha256"]:
            raise ValueError("workbook reference mismatch")
        value = cell(key, sheet, r["valueCell"])
        label = cell(key, sheet, r["labelCell"])
        year = cell(key, sheet, r["yearCell"])
        unit_sheet, unit_cell = r["unitRef"].rsplit("!", 1)
        unit = cell(key, unit_sheet, unit_cell)
        if (value["type"] != "n" or value["value"] != r["reportedValue"]
            or value["formulaCached"] != r["formulaCached"] or label["value"] != r["material"]
            or year["value"] != str(r["year"]) or r["unitAsPrinted"] not in unit["value"]
            or r["availableSupplyVerified"] is not False):
            raise ValueError("observation mismatch: " + r["valueCell"])
        if not Decimal(value["value"]).is_finite() or Decimal(value["value"]) < 0:
            raise ValueError("invalid numeric observation")
    for d in registry["derived"]:
        if d["operation"] != "decimal_sum" or len(set(d["inputCells"])) != len(d["inputCells"]):
            raise ValueError("invalid derived operation")
        values = [Decimal(cell(d["sourceKey"], d["sheet"], ref)["value"]) for ref in d["inputCells"]]
        if sum(values) != Decimal(d["value"]):
            raise ValueError("derived value mismatch")
    return {"schema": "evercraft.circular-recovery.observation-reconciliation.v1",
            "packetSha256": registry["packetSha256"], "selectedCellsMatched": len(seen),
            "derivedValuesMatched": len(registry["derived"]), "rawWorkbookReadByThisTool": False,
            "wholeDatasetVerified": False, "availableSupplyVerified": False,
            "commercialCommitment": False, "productionChanged": False}

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: wa-material-reconcile.py OWNER_REVIEW_PACKET")
    path = Path(sys.argv[1])
    with path.open("rb") as f:
        raw = f.read(4 * 1024 * 1024 + 1)
    if len(raw) > 4 * 1024 * 1024:
        sys.exit("review packet size limit")
    registry = json.loads(Path(__file__).with_name("wa-material-observations.v1.json").read_text())
    print(json.dumps(verify(raw, registry)))
