import hashlib
import importlib.util
import io
import pathlib
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location("preview", pathlib.Path(__file__).with_name("wa-county-preview.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class MaterialPreviewProof(unittest.TestCase):
    def test_exact_cells_notes_and_missingness(self):
        key = "wa-generation-recovery-2024"
        names = ["1-Waste Gen Recovery Data", "3-Info-Notes"]
        buffer = io.BytesIO()
        ns = module.NS[1:-1]
        rel = module.REL[1:-1]
        pkg = module.PKG[1:-1]
        with zipfile.ZipFile(buffer, "w") as z:
            sheets = "".join(f'<sheet name="{n}" sheetId="{i}" r:id="rId{i}"/>' for i,n in enumerate(names,1))
            z.writestr("xl/workbook.xml", f'<workbook xmlns="{ns}" xmlns:r="{rel}"><sheets>{sheets}</sheets></workbook>')
            refs = "".join(f'<Relationship Id="rId{i}" Type="{rel}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in (1,2))
            z.writestr("xl/_rels/workbook.xml.rels", f'<Relationships xmlns="{pkg}">{refs}</Relationships>')
            z.writestr("xl/sharedStrings.xml", f'<sst xmlns="{ns}"><si><t>Plastic</t></si></sst>')
            z.writestr("xl/worksheets/sheet1.xml", f'<worksheet xmlns="{ns}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>0</v></c><c r="C1"/><c r="D1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>')
            z.writestr("xl/worksheets/sheet2.xml", f'<worksheet xmlns="{ns}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Reported tons, missing is unknown.</t></is></c></row></sheetData></worksheet>')
        raw = buffer.getvalue()
        digest = hashlib.sha256(raw).hexdigest()
        with tempfile.TemporaryDirectory() as tmp:
            file = pathlib.Path(tmp) / (key + "-" + digest + ".xlsx")
            file.write_bytes(raw)
            file.chmod(0o600)
            result = module.preview(tmp, digest, key)
            cells = result["sheets"][0]["preview"][0]["cells"]
            self.assertEqual([x["cell"] for x in cells], ["A1","B1","D1"])
            self.assertEqual([x["value"] for x in cells], ["Plastic","0","2"])
            self.assertTrue(cells[2]["formulaCached"])
            self.assertIn("missing is unknown", result["sheets"][1]["preview"][0]["cells"][0]["value"])
            self.assertFalse(result["formulasEvaluated"])
            self.assertFalse(result["unitsVerified"])
            self.assertEqual(result["rowsVerified"], 0)
            self.assertFalse(result["availableSupplyVerified"])
            with self.assertRaisesRegex(ValueError, "allowlisted"):
                module.preview(tmp, digest, "../other")
            file.write_bytes(raw + b"tampered")
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                module.preview(tmp, digest, key)

if __name__ == "__main__":
    unittest.main()
