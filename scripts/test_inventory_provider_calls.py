import json
import pathlib
import runpy
import subprocess
import tempfile
import unittest

inventory=runpy.run_path(str(pathlib.Path(__file__).with_name('inventory-provider-calls.py')))['inventory']

class InventoryTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=pathlib.Path(self.temp.name)
        self.git('init','-q')
        self.git('config','user.email','fixture@example.invalid')
        self.git('config','user.name','Synthetic test')

    def git(self,*args):
        return subprocess.check_output(['git','-C',str(self.root),*args],stderr=subprocess.DEVNULL).decode().strip()

    def commit(self):
        self.git('add','-A')
        self.git('commit','-qm','synthetic fixture')
        return self.git('rev-parse','HEAD')

    def test_immutable_revision_ignores_dirty_and_untracked_files(self):
        p=self.root/'adapter.js'
        p.write_text('fetch(\n  "https://api.groq.com/fixture"\n)\n',encoding='utf-8')
        old=self.commit()
        p.write_text('const local=1;\n',encoding='utf-8')
        self.commit()
        p.write_text('const dirty=2;\n',encoding='utf-8')
        (self.root/'untracked.js').write_text('fetch("https://example.invalid")',encoding='utf-8')
        report=inventory(self.root,old)
        self.assertEqual(report['commit'],old)
        self.assertEqual(report['scannedSourceFiles'],1)
        self.assertTrue(report['eligibleCoverageComplete'])
        self.assertIn({'file':'adapter.js','line':1,'categories':['generic_transport']},report['candidates'])
        self.assertIn({'file':'adapter.js','line':2,'categories':['external_url','groq']},report['candidates'])
        self.assertFalse(inventory(self.root)['candidates'])

    def test_browser_resource_and_config_detection_omits_values(self):
        (self.root/'Map.jsx').write_text('img.src = remoteValue;\nfetchImpl\n (url);\nconst x="https://tile.openstreetmap.org/fixture-secret";\n',encoding='utf-8')
        (self.root/'config.json').write_text('{"url":"https://places.googleapis.com/fixture"}',encoding='utf-8')
        self.commit()
        report=inventory(self.root)
        self.assertEqual(report['eligibleSourceFiles'],2)
        categories={c for hit in report['candidates'] for c in hit['categories']}
        self.assertTrue({'browser_resource','generic_transport','openstreetmap','google_places'}<=categories)
        self.assertNotIn('fixture-secret',json.dumps(report))

    def test_unreadable_and_lfs_sources_are_explicitly_incomplete(self):
        (self.root/'bad.js').write_bytes(b'\xff\xfe')
        (self.root/'pointer.js').write_text('version https://git-lfs.github.com/spec/v1\noid sha256:synthetic\n',encoding='utf-8')
        self.commit()
        report=inventory(self.root)
        self.assertEqual(report['eligibleSourceFiles'],2)
        self.assertEqual(report['scannedSourceFiles'],0)
        self.assertFalse(report['eligibleCoverageComplete'])
        self.assertEqual({x['file'] for x in report['uninspected']},{'bad.js','pointer.js'})

if __name__=='__main__':
    unittest.main()
