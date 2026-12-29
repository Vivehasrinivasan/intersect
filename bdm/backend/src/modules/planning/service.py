from bisect import bisect_right
from datetime import date, timedelta
from math import radians, asin, sqrt, sin, cos, floor
from ...shared.config import settings


def distance(a, b):
    x, y = map(radians, a)
    u, v = map(radians, b)
    term = sin((x-u)/2)**2 + cos(x)*cos(u)*sin((y-v)/2)**2
    return 12742000 * asin(sqrt(min(1, term)))


def calendar(period):
    day = date.fromisoformat(period + "-01")
    months = []
    for _ in range(6):
        months.append(day.strftime("%Y-%m"))
        day = (day - timedelta(days=1)).replace(day=1)
    return months[::-1]


def eligible(shop):
    return shop["status"] not in ("hold", "inactive") and not shop["shared"] and shop["name"] != shop["code"]


def prioritize(shops, today, conversations):
    for shop in shops:
        months = calendar(shop["period"])
        history = shop["billing"]
        shop["current"] = history.get(months[-1], {}).get("value", 0)
        complete = set(months[-4:]).issubset(shop["months"]) and shop["onboarded"] <= months[-4] + "-01"
        mean = sum(history.get(m, {}).get("value", 0) for m in months[-4:-1]) / 3
        shop["gap"] = max(0, mean - shop["current"]) if complete else 0
        shop["recovery"] = bool(shop["gap"] and not shop["current"])
        last = conversations.get(shop["code"]) or next((h["day"] for h in shop["history"] if h["day"] <= today.isoformat()), None)
        shop["age"] = (today - date.fromisoformat(last)).days if last else None
        shop["eligible"] = eligible(shop) and shop["onboarded"] <= today.isoformat()
        shop["reason"] = reason(shop, complete)
    for key in ("current", "gap"):
        population = sorted(s[key] for s in shops if s[key] > 0)
        for shop in shops:
            shop[key + "_rank"] = bisect_right(population, shop[key]) / len(population) if population else 0
    for shop in shops:
        age = shop["age"] if shop["age"] is not None else 30
        shop["score"] = 45*shop["current_rank"] + 40*shop["gap_rank"] + 15*min(1, age/30)
    return sorted(shops, key=lambda s: (-s["score"], -s["gap"], -s["current"], s["code"]))


def reason(shop, complete):
    if not shop["eligible"]:
        return "Review account"
    if shop["recovery"]:
        return "Restart billing"
    if shop["gap"]:
        return "Below avg. value"
    if shop["current"]:
        return "Replenishment"
    return "Check demand" if complete else "New account"


def sequence(stops):
    # Anchor the highest priority. Only accept reversals that shorten the open path.
    if len(stops) < 3:
        return stops
    route = stops[:]
    def length(items):
        return sum(distance(a["pin"], b["pin"]) for a, b in zip(items, items[1:]))
    for _ in range(len(stops)):
        best = route
        for i in range(1, len(route)-1):
            for j in range(i+2, len(route)+1):
                candidate = route[:i] + route[i:j][::-1] + route[j:]
                if length(candidate) < length(best):
                    best = candidate
        if best is route:
            break
        route = best
    return route


def propose(shops, monday, today, used, reserved=None, excluded_months=None):
    pool = [s for s in shops if s["eligible"] and s["pin"] and s["code"] not in used]
    result = {}
    for offset in range(7):
        day = monday + timedelta(days=offset)
        day_str = day.isoformat()
        blocked = (excluded_months or {}).get(day_str[:7], set())
        day_pool = [s for s in pool if s["code"] not in blocked]
        capacity = max(0, settings.stops_per_day - (reserved or {}).get(day_str, 0))
        size = min(len(day_pool), capacity) if day >= today else 0
        selected = day_pool[:size]
        minimum = floor(settings.recovery_share * size + .5)
        missing = minimum - sum(s["recovery"] for s in selected)
        recovery = sorted((s for s in day_pool[size:] if s["recovery"]), key=lambda s: -s["gap"])
        for extra in recovery[:max(0, missing)]:
            replace = next(s for s in reversed(selected) if not s["recovery"])
            selected.remove(replace)
            selected.append(extra)
        result[day_str] = [s["code"] for s in sequence(selected)]
        pool = [s for s in pool if s not in selected]
    return result
