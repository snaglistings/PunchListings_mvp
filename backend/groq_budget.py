"""Owner-attested conservative per-attempt spending reservation for Groq.

Amounts are integer USD millionths. The approved upper bound must include
all potentially billed input, output, and other applicable charges. This is
an application reservation, not proof of provider pricing or billed spend.
"""
import re

MAX_MICROUSD = 1_000_000_000

def approved_budget(env):
    if env.get("GROQ_BUDGET_BOUND_APPROVED") != "true":
        raise ValueError("AI_BUDGET_NOT_APPROVED")
    def amount(name):
        value = env.get(name)
        if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,9}", value):
            raise ValueError("AI_BUDGET_INVALID")
        n = int(value)
        if n > MAX_MICROUSD:
            raise ValueError("AI_BUDGET_INVALID")
        return n
    per_attempt = amount("GROQ_MAX_ATTEMPT_COST_MICROUSD")
    daily = amount("GROQ_DAILY_BUDGET_MICROUSD")
    if per_attempt > daily:
        raise ValueError("AI_BUDGET_INVALID")
    return {"max_attempt_cost_microusd": per_attempt, "daily_budget_microusd": daily}

def add_global_budget_reservation(query, inc, cfg):
    # The mock-only internal entry point intentionally has no monetary budget.
    # Public runtime obtains cfg exclusively through the mandatory approved_budget.
    if "max_attempt_cost_microusd" not in cfg and "daily_budget_microusd" not in cfg:
        return
    cost, daily = cfg["max_attempt_cost_microusd"], cfg["daily_budget_microusd"]
    if type(cost) is not int or type(daily) is not int or not 1 <= cost <= daily <= MAX_MICROUSD:
        raise ValueError("AI_BUDGET_INVALID")
    # Refuse pre-existing unaccounted attempts. Only a fresh zero-attempt row
    # can initialize an absent monetary reservation. Accumulated estimates are
    # never reset when a rate/budget setting changes within the UTC day.
    query["$or"] = [
        {"reserved_cost_microusd": {"$type": ["int", "long"], "$gte": 0, "$lte": daily-cost}},
        {"reserved_cost_microusd": {"$exists": False}, "attempts": 0}
    ]
    inc["reserved_cost_microusd"] = cost
