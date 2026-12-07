import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from groq_budget import approved_budget,add_global_budget_reservation

ENV={"GROQ_BUDGET_BOUND_APPROVED":"true","GROQ_MAX_ATTEMPT_COST_MICROUSD":"1000","GROQ_DAILY_BUDGET_MICROUSD":"2500"}

class BudgetTests(unittest.TestCase):
    def test_requires_owner_approved_bounds(self):
        for patch in ({"GROQ_BUDGET_BOUND_APPROVED":"false"},{"GROQ_MAX_ATTEMPT_COST_MICROUSD":"0"},
                      {"GROQ_MAX_ATTEMPT_COST_MICROUSD":"2501"},{"GROQ_DAILY_BUDGET_MICROUSD":"2.5"},
                      {"GROQ_DAILY_BUDGET_MICROUSD":"1000000001"}):
            with self.assertRaises(ValueError): approved_budget({**ENV,**patch})
        self.assertEqual(approved_budget(ENV),{"max_attempt_cost_microusd":1000,"daily_budget_microusd":2500})
    def test_reservation_is_in_same_atomic_update(self):
        query={"_id":"2026-12-07:global","attempts":{"$lt":200}}
        inc={"attempts":1}
        add_global_budget_reservation(query,inc,approved_budget(ENV))
        self.assertEqual(query["$or"],[
            {"reserved_cost_microusd":{"$type":["int","long"],"$gte":0,"$lte":1500}},
            {"reserved_cost_microusd":{"$exists":False},"attempts":0}])
        self.assertEqual(inc,{"attempts":1,"reserved_cost_microusd":1000})
        self.assertEqual(query["attempts"],{"$lt":200})
    def test_mock_does_not_create_financial_reservation(self):
        query,inc={},{"attempts":1}
        add_global_budget_reservation(query,inc,{})
        self.assertEqual(query,{})
        self.assertEqual(inc,{"attempts":1})
    def test_invalid_internal_cost_rejected(self):
        for cfg in ({"max_attempt_cost_microusd":0,"daily_budget_microusd":5},
                    {"max_attempt_cost_microusd":6,"daily_budget_microusd":5}):
            with self.assertRaises(ValueError): add_global_budget_reservation({}, {}, cfg)

if __name__=="__main__":
    unittest.main()
