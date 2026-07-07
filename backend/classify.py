"""Job classification helpers for /api/classify-job.

Splits the previously monolithic endpoint into:
- constants (SERVICE_INDUSTRIES, BUDGETS, TIMINGS)
- SYSTEM_PROMPT
- parse_llm_response(raw)  → normalized dict
"""
import json as _json

SERVICE_INDUSTRIES = [
    "plumbing", "electrical", "hvac", "roofing", "lawn",
    "painting", "cleaning", "handyman", "kitchen", "bathroom",
    "pest", "flooring",
]

BUDGETS = ["$0-$200", "$200-$500", "$500-$1,500", "$1,500-$5,000", "$5,000+"]
TIMINGS = ["ASAP", "This week", "This month", "Flexible"]

SYSTEM_PROMPT = """You are an expert home service intake assistant for a nationwide marketplace.

Given a homeowner's description of their home problem or job, respond with ONLY a valid JSON object (no markdown, no explanation) containing exactly these 5 keys:
{
  "industry": one of [plumbing, electrical, hvac, roofing, lawn, painting, cleaning, handyman, kitchen, bathroom, pest, flooring],
  "budget": one of ["$0-$200", "$200-$500", "$500-$1,500", "$1,500-$5,000", "$5,000+"],
  "timing": one of ["ASAP", "This week", "This month", "Flexible"],
  "details": a clear 1-2 sentence professional summary for the pro (3rd person, factual, no emotional language),
  "followUp": { "question": "one targeted clarifying question whose answer would help a pro give a more accurate quote", "options": ["option A", "option B", "option C"] }
}

Industry rules:
- plumbing: leaks, pipes, faucets, drains, water heater, toilet, sink, flooding from pipes
- electrical: outlets, wiring, breakers, fixtures, panels, lights, switches
- hvac: air conditioning, heating, furnace, ducts, thermostat, cooling
- roofing: roof leak, shingles, gutters, roof repair
- lawn: grass, mowing, landscaping, garden, yard, sod, trees
- painting: paint, walls, interior/exterior painting, staining
- cleaning: house cleaning, deep clean, maid, move-out clean, pressure washing
- handyman: small repairs, drywall, door, window, general fix, assembly
- kitchen: kitchen remodel, cabinets, countertops, kitchen renovation
- bathroom: bathroom remodel, tile, shower, vanity, bathtub
- pest: bugs, rodents, termites, cockroaches, ants, exterminator
- flooring: hardwood, carpet, tile floor, LVP, laminate, floor installation

Budget rules:
- Minor repair / quick service -> "$0-$200"
- Standard service / small job -> "$200-$500"
- Mid-size job / partial install -> "$500-$1,500"
- Major repair / significant install -> "$1,500-$5,000"
- Full remodel / large project -> "$5,000+"

Timing rules:
- Flooding, no heat/AC, sparking wires, emergency -> "ASAP"
- Mentions "soon", "this week", "few days" -> "This week"
- Mentions "next month", "planning", "when ready" -> "This month"
- No urgency signals -> "Flexible"

followUp rules:
- question: ask the single most useful clarifying question a pro would need answered before quoting
- options: exactly 3 short answer chips (each under 6 words) covering the realistic range, last option "Not sure yet"

Respond with ONLY valid JSON. No markdown fences. No extra keys."""


def _strip_fences(raw: str) -> str:
    return raw.strip().lstrip("```json").lstrip("```").rstrip("```").strip()


def _normalize_follow_up(raw_fu) -> dict | None:
    raw_fu = raw_fu or {}
    question = str(raw_fu.get("question", "")).strip()[:200]
    options = raw_fu.get("options", [])
    if not isinstance(options, list):
        options = []
    options = [str(o)[:60] for o in options[:3]]
    if question and options:
        return {"question": question, "options": options}
    return None


def parse_llm_response(raw: str, fallback_description: str = "") -> dict:
    """Parse the LLM JSON output and clamp every field to a known-good value.

    Always returns a dict with keys: industry, budget, timing, details, followUp.
    """
    cleaned = _strip_fences(raw)
    parsed = _json.loads(cleaned)

    industry = parsed.get("industry", "handyman").lower().strip()
    if industry not in SERVICE_INDUSTRIES:
        industry = "handyman"

    budget = parsed.get("budget", "$200-$500")
    if budget not in BUDGETS:
        budget = "$200-$500"

    timing = parsed.get("timing", "Flexible")
    if timing not in TIMINGS:
        timing = "Flexible"

    details = str(parsed.get("details", fallback_description))[:500]
    follow_up = _normalize_follow_up(parsed.get("followUp"))

    return {
        "industry": industry,
        "budget": budget,
        "timing": timing,
        "details": details,
        "followUp": follow_up,
    }
