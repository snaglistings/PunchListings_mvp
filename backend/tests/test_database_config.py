import json
from pathlib import Path
import unittest
from database_config import database_config

class ConfigParity(unittest.TestCase):
    def test_shared_cases(self):
        cases=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())
        for case in cases:
            with self.subTest(case=case['label']):
                if case['valid']:
                    self.assertIsNotNone(database_config(case['env']))
                else:
                    with self.assertRaises(RuntimeError):
                        database_config(case['env'])

if __name__=='__main__':
    unittest.main()
