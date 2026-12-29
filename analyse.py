"""Read-only analysis for the supplied August 1, 2026 planning exercise."""
import argparse
import csv
import math
import re
from collections import Counter, defaultdict
from datetime import date, datetime
from functools import cache
from itertools import combinations
from pathlib import Path
from statistics import median

CSV_DIRECTORY = Path(__file__).resolve().parent / "csvs"
KEY = "Outlet Code"
AS_OF = date(2026, 8, 1)
MONTHS = [f"2026-{m:02}" for m in range(2, 8)]
ALIASES = {
    "madras": "Chennai", "mdu": "Madurai", "cbe": "Coimbatore",
    "tiruppur": "Tirupur", "tanjore": "Thanjavur",
    "tiruchirappalli": "Trichy", "nellai": "Tirunelveli",
}


def read(name):
    with (CSV_DIRECTORY / name).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def unique(rows, key):
    index = {row[key]: row for row in rows}
    if "" in index or len(rows) != len(index):
        raise ValueError(f"Missing or duplicate {key}")
    return index


def phone(row):
    digits = re.sub(r"\D", "", row["Phone"])
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits if re.fullmatch("[6-9][0-9]{9}", digits) else None


def distance(a, b):
    """Great-circle metres on a sphere, adequate for a local comparison."""
    lat, lon = map(math.radians, a)
    other_lat, other_lon = map(math.radians, b)
    term = (math.sin((lat - other_lat) / 2) ** 2
            + math.cos(lat) * math.cos(other_lat) * math.sin((lon - other_lon) / 2) ** 2)
    return 12_742_000 * math.asin(math.sqrt(min(1, term)))


def shortest_loop(stops, pins):
    """Exact subset DP for a small fixed set, starting at a synthetic centre."""
    centre = tuple(median(axis) for axis in zip(*(pins[i] for i in stops)))
    locations = {**pins, "start": centre}

    @cache
    def solve(here, remaining):
        if not remaining:
            return distance(locations[here], centre), ()
        options = []
        for nxt in remaining:
            rest = tuple(i for i in remaining if i != nxt)
            cost, route = solve(nxt, rest)
            options.append((distance(locations[here], pins[nxt]) + cost, (nxt,) + route))
        return min(options)

    original = [centre] + [pins[i] for i in stops] + [centre]
    baseline = sum(distance(a, b) for a, b in zip(original, original[1:]))
    best, order = solve("start", tuple(stops))
    return baseline, best, order


def percentile(value, population):
    positive = [x for x in population if x > 0]
    if value <= 0:
        return 0
    return sum(x <= value for x in positive) / len(positive)


def rank_region(codes, current, gap, age):
    scores = {}
    for i in codes:
        sales = percentile(current[i], [current[j] for j in codes])
        decline = percentile(gap[i], [gap[j] for j in codes])
        scores[i] = 45 * sales + 40 * decline + 15 * min(1, age[i] / 30)
    ranked = sorted(codes, key=lambda i: (-scores[i], -gap[i], -current[i], i))
    return ranked, scores


def replay(towns, values, visit_days):
    """Compare fixed attention budgets using only information before each cutoff."""
    for index in (4, 5):
        month = MONTHS[index]
        cutoff = date.fromisoformat(month + "-01")
        age, current, gap = {}, {}, {}
        for i, history in values.items():
            previous = [day for day in visit_days[i] if day < cutoff]
            age[i] = (cutoff - max(previous)).days if previous else math.inf
            current[i] = history.get(MONTHS[index - 1], 0)
            base = sum(history.get(m, 0) for m in MONTHS[index - 4:index - 1]) / 3
            gap[i] = max(0, base - current[i])
        selected = defaultdict(list)
        for territory in sorted(set(towns.values())):
            codes = [i for i in towns if towns[i] == territory]
            ranked, _ = rank_region(codes, current, gap, age)
            selected["mixed"].extend(ranked[:6])
            for label, metric in [("latest", current), ("gap", gap), ("oldest", age)]:
                selected[label].extend(sorted(codes, key=lambda i: (-metric[i], i))[:6])
        print(month, "method, prior declines, prior non-billers, billed in test month, test value")
        for label, codes in selected.items():
            actual = [values[i].get(month, 0) for i in codes]
            print(label, sum(gap[i] > 0 for i in codes), sum(not current[i] for i in codes),
                  sum(x > 0 for x in actual), sum(actual))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--territory", help="Show the complete ranked list for one territory")
    outlets = unique(read("outlets.csv"), KEY)
    bdms = unique(read("bdms.csv"), "BDM Code")
    bills = read("billing-monthly.csv")
    visits = read("visit-log.csv")
    unique(visits, "Visit ID")
    territories = [row["Territory"] for row in bdms.values()]
    chosen = parser.parse_args().territory
    if chosen and chosen not in territories:
        parser.error("Choose one of " + ", ".join(territories))

    towns, pins, flags = {}, {}, defaultdict(list)
    contacts = Counter(phone(row) for row in outlets.values())
    for code, row in outlets.items():
        town = row["Town"].strip().lower()
        towns[code] = ALIASES.get(town, town.title())
        if towns[code] not in territories:
            raise ValueError(f"Unmapped town for {code}")
        if row["Latitude"] and row["Longitude"]:
            pins[code] = float(row["Latitude"]), float(row["Longitude"])
        else:
            flags[code].append("no-pin")
        if not row["Outlet Name"].strip():
            flags[code].append("no-name")
        if not phone(row) or contacts[phone(row)] > 1:
            flags[code].append("contact-review")
        state = row["Status"].strip().lower()
        if state in {"hold", "inactive"}:
            flags[code].append("restricted")
        elif not state:
            flags[code].append("unknown-status")

    pairs = [(distance(pins[a], pins[b]), a, b) for a, b in combinations(pins, 2)]
    for metres, a, b in pairs:
        if metres == 0:
            flags[a].append("same-pin")
            flags[b].append("same-pin")
    print("Rows (outlets, BDMs, bills, visits)", len(outlets), len(bdms), len(bills), len(visits))
    print("Contact format failures, shared numbers, BDM format failures",
          contacts[None], sum(n > 1 for p, n in contacts.items() if p),
          sum(not phone(row) for row in bdms.values()))
    print("Flags", Counter(flag for group in flags.values() for flag in group))
    for radius in [0, 50, 100, 250, 500]:
        near = [(a, b) for metres, a, b in pairs if metres <= radius]
        print(radius, "m pairs / distinct codes", len(near), len({i for pair in near for i in pair}))

    values = {i: {} for i in outlets}
    for row in bills:
        code, month = row[KEY], row["Month"]
        units, amount = int(row["Units"]), int(row["Value"])
        if month not in MONTHS or month in values[code] or min(units, amount) < 0:
            raise ValueError(f"Check billing key or amount {code} {month}")
        if (units > 0) != (amount > 0):
            raise ValueError(f"Conflicting activity for {code} {month}")
        values[code][month] = amount
    for month in MONTHS:
        rows = [r for r in bills if r["Month"] == month]
        print(month, "rows, positive, units, value", len(rows),
              sum(int(r["Units"]) > 0 for r in rows), sum(int(r["Units"]) for r in rows),
              sum(int(r["Value"]) for r in rows))

    last, july, starts = {}, Counter(), Counter()
    cross = 0
    intervals, visit_days = defaultdict(list), defaultdict(list)
    for row in visits:
        code, rep = row[KEY], row["BDM Code"]
        raw = row["Visit Date"]
        day = datetime.strptime(raw, "%d/%m/%Y" if "/" in raw else "%Y-%m-%d").date()
        if not date(2026, 5, 1) <= day < AS_OF:
            raise ValueError(f"Unexpected visit day {day}")
        cross += towns[code] != bdms[rep]["Territory"]
        visit_days[code].append(day)
        last[code] = max(last.get(code, day), day)
        if day.month == 7:
            july[code] += 1
        if row["Check In"]:
            clock = datetime.strptime(row["Check In"], "%H:%M")
            start = clock.hour * 60 + clock.minute
            starts[rep, day, start] += 1
            if row["Duration (mins)"]:
                intervals[rep, day].append((start, start + int(row["Duration (mins)"])))
    overlaps = sum(a < d and c < b for group in intervals.values()
                   for (a, b), (c, d) in combinations(group, 2))
    print("Visited codes, July logs, July codes, cross-territory logs",
          len(last), july.total(), len(july), cross)
    print("Extra simultaneous starts, overlapping interval pairs",
          sum(n - 1 for n in starts.values()), overlaps)
    print("Visit blanks", {k: sum(not row[k].strip() for row in visits)
                            for k in ("Check In", "Duration (mins)", "Purpose", "Remarks")})
    print("Reported closed or unavailable",
          sum(r["Remarks"] in {"shop closed", "owner not available"} for r in visits))

    current, base, gap, age, cohort = {}, {}, {}, {}, {}
    for code, history in values.items():
        current[code] = history.get(MONTHS[-1], 0)
        base[code] = sum(history.get(m, 0) for m in MONTHS[-4:-1]) / 3
        gap[code] = max(0, base[code] - current[code])
        age[code] = (AS_OF - last[code]).days if code in last else math.inf
        if current[code]:
            cohort[code] = "billing"
        elif base[code]:
            cohort[code] = "recent-stop"
        elif any(history.values()):
            cohort[code] = "older-stop"
        else:
            cohort[code] = "no-positive"
    print("Cohorts", Counter(cohort.values()))
    print("July visits by cohort", Counter(cohort[i] for i in july.elements()))
    print("Positive July by status", Counter(outlets[i]["Status"].lower() or "blank"
                                            for i in outlets if current[i]))
    print("July positive with no July log", sum(current[i] > 0 and i not in july for i in outlets))
    print("No billing rows", sum(not history for history in values.values()))
    if not chosen:
        replay(towns, values, visit_days)
    print("Region | total | billing | recent-stop | no-pin | July reached | July logs | "
          "billing missed | top attention | six-stop loop km")
    total_before = total_after = 0
    for region in territories:
        codes = [i for i in outlets if towns[i] == region]
        ranked, scores = rank_region(codes, current, gap, age)
        blocked = {"same-pin", "restricted", "no-pin", "no-name"}
        stops = [i for i in ranked if not blocked.intersection(flags[i])][:6]
        if len(stops) < 6:
            raise ValueError(f"Insufficient stops for {region} benchmark")
        before, after, route = shortest_loop(stops, pins)
        total_before += before
        total_after += after
        if chosen and chosen != region:
            continue
        print(region, len(codes), sum(current[i] > 0 for i in codes),
              sum(cohort[i] == "recent-stop" for i in codes), sum(i not in pins for i in codes),
              sum(i in july for i in codes), sum(july[i] for i in codes),
              sum(current[i] > 0 and i not in july for i in codes),
              ranked[0], f"{before/1000:.2f} -> {after/1000:.2f}", sep=" | ")
        if chosen:
            print("Test stops", *stops, "\nShortest synthetic loop", *route)
            print("Code | score | Apr-Jun mean | July | gap | last log | cohort | flags")
            for i in ranked:
                print(i, f"{scores[i]:.2f}", round(base[i]), values[i].get(MONTHS[-1], "absent"),
                      round(gap[i]), last.get(i, "none"), cohort[i], ",".join(flags[i]), sep=" | ")
    if not chosen:
        print(f"Total loop km {total_before/1000:.3f} -> {total_after/1000:.3f}",
              f"({1-total_after/total_before:.1%} reduction in proxy)")


if __name__ == "__main__":
    main()
