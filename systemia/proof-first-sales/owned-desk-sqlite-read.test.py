import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('desk_reader',Path(__file__).with_name('owned-desk-sqlite-read.py'))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class ReadTests(unittest.TestCase):
    def test_exact_schema_and_history(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'desk.sqlite3'
            with sqlite3.connect(p) as c:
                c.execute('CREATE TABLE opportunities(id INTEGER,external_id TEXT,body TEXT)')
                c.execute('CREATE TABLE sent(id INTEGER,opportunity_id INTEGER,body TEXT,recorded_at TEXT)')
                c.execute('INSERT INTO opportunities VALUES(1,?,?)',('x',json.dumps({'pain':'technical SEO request','contact':'private@example.test','draft':'do not export','opted_out':True})))
                c.execute('INSERT INTO sent VALUES(1,1,?,?)',('{"private":"secret"}','x'))
            before=p.read_bytes()
            r=m.read_snapshot(p)['opportunities'][0]
            self.assertTrue(r['sent'])
            self.assertTrue(r['opted_out'])
            self.assertEqual(r['contact'],'present')
            self.assertNotIn('draft',r)
            self.assertNotIn('private@example.test',json.dumps(r))
            self.assertEqual(p.read_bytes(),before)
    def test_history_targets_prefer_exact_sent_address(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'desk.sqlite3'
            with sqlite3.connect(p) as c:
                c.execute('CREATE TABLE opportunities(id INTEGER,external_id TEXT,body TEXT)')
                c.execute('CREATE TABLE sent(id INTEGER,opportunity_id INTEGER,body TEXT,recorded_at TEXT)')
                c.execute('INSERT INTO opportunities VALUES(1,?,?)',('x',json.dumps({'contact':'other@example.test','draft':'hidden@example.test'})))
                c.execute('INSERT INTO sent VALUES(1,1,?,?)',(json.dumps({'recipient':'Buyer <buyer@example.test>','body':'hidden@example.test'}),'x'))
            before=p.read_bytes()
            row=m.read_snapshot(p,history_targets=True)['opportunities'][0]
            self.assertEqual(row['targets'],['buyer@example.test'])
            self.assertEqual(row['basis'],'reported_sent_recipient')
            self.assertEqual(p.read_bytes(),before)
    def test_missing_schema(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'desk.sqlite3'
            sqlite3.connect(p).close()
            with self.assertRaisesRegex(ValueError,'desk_db_schema_hold'):
                m.read_snapshot(p)
if __name__=='__main__':
    unittest.main()
