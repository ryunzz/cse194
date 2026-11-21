#!/usr/bin/env python3
"""Match every food location on the site to the transit stops and lines near it.

Run from the repo root after updating any input:
    python3 scripts/build_transit.py

Inputs
  data/transit/*.zip              GTFS feeds (MTS, NCTD, Triton Transit). Any
                                  number; the agency comes from agency.txt.
  data/locations.csv              Program sites (campus + off campus). lat/lon
                                  filled by hand, or taken from the geocoder
                                  file through geocode_id.
  data/participating-RMP-sd-restaurants.csv
  data/geocoded-addresses.csv     Output of the US Census batch geocoder
                                  (https://geocoding.geo.census.gov), run on
                                  the file made by --geocoder-input.

Output
  docs/data-for-web/transit.js    window.TRANSIT = {...}

Distances are straight-line ("as the crow flies") times WALK_DETOUR to allow
for streets, at WALK_M_PER_MIN. They are estimates, and the page says so.
"""
import csv
import io
import json
import math
import sys
import zipfile
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "docs" / "data-for-web" / "transit.js"

NEAR_M = 600            # straight-line radius for "nearby" stops (~10 min walk)
MAX_STOPS = 6           # nearby stops kept per location
WALK_DETOUR = 1.3       # streets are not straight lines
WALK_M_PER_MIN = 80     # ~3 mph
# Zips whose restaurants get their route lines drawn on the map (same list the
# programs page uses for "campus-area"). Lines for all other restaurants are
# listed in text only, to keep the page light.
NEAR_ZIPS = ["92093", "92037", "92122", "92121", "92117"]

# ---------------------------------------------------------------------------
# Fares, effective Oct 1, 2026. Encoded by hand from the agencies' pages.
# Update here when fares change; the page shows `verified`.
# ---------------------------------------------------------------------------
FARES = {
    "verified": "11/21/26",
    "sources": [
        "https://gonctd.com/alerts/fare-change/",
        "https://www.sdmts.com/fares",
        "https://transportation.ucsd.edu/commute/transit/u-pass.html",
        "https://transportation.ucsd.edu/campus/shuttles/",
    ],
    "kinds": {
        "regional": {"label": "Regional fare", "adult": "$3", "reduced": "$1.50",
                     "upass": True,
                     "note": "MTS bus, Rapid, Trolley and NCTD BREEZE. Reduced fare is for seniors, people with disabilities and Medicare cardholders (ID required). Riders 18 and under ride free with a Youth Opportunity Pass."},
        "premium": {"label": "Premium fare", "adult": "$6", "reduced": "$3", "upass": False,
                    "note": "MTS Rapid Express (280, 290). Not covered by the Triton U-Pass."},
        "rural": {"label": "Rural fare", "adult": "$10", "reduced": None, "upass": False,
                  "note": "MTS Rural routes (888, 891, 892, 894). Not covered by the Triton U-Pass."},
        "coaster": {"label": "COASTER fare", "adult": "$6.50", "reduced": "$3.25", "upass": False,
                    "note": "NCTD COASTER train. Not covered by the Triton U-Pass."},
        "nctd-other": {"label": "See NCTD", "adult": None, "reduced": None, "upass": False,
                       "note": "COASTER Connection and FLEX are not covered by the Triton U-Pass. Check gonctd.com for the fare."},
        "other": {"label": "See operator", "adult": None, "reduced": None, "upass": False,
                  "note": "Run by another operator (for example, the San Diego airport). Check their site for the fare."},
        "free": {"label": "Free", "adult": "$0", "reduced": "$0", "upass": True,
                 "note": "Triton Transit campus shuttles are free for everyone. No fare or ID needed."},
    },
    "upass_note": "UC San Diego students are automatically enrolled in the Triton U-Pass: unlimited rides on regular MTS and NCTD bus and Trolley routes during fall, winter and spring quarters. Summer needs a separate Summer U-Pass.",
}

RAPID_EXPRESS = {"280", "290"}
MTS_RURAL = {"888", "891", "892", "894"}

GTFS_TYPE = {"0": "Trolley", "1": "Subway", "2": "Train", "3": "Bus", "4": "Ferry"}


def fare_kind(agency, route):
    short = (route.get("route_short_name") or "").strip()
    long_ = (route.get("route_long_name") or "").lower()
    a = agency.lower()
    if "triton" in a or "uc san diego" in a or "ucsd" in a:
        return "free"
    if "airport" in a:
        return "other"
    if "north county" in a or "nctd" in a:
        if route.get("route_type") == "2" or "coaster" in long_ or short.lower() == "398":
            return "coaster"
        if "connection" in long_ or "flex" in long_:
            return "nctd-other"
        return "regional"
    if short in RAPID_EXPRESS:
        return "premium"
    if short in MTS_RURAL:
        return "rural"
    return "regional"


def hav(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def walk_min(m):
    return max(1, round(m * WALK_DETOUR / WALK_M_PER_MIN))


def read_table(z, name):
    try:
        with z.open(name) as f:
            yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))
    except KeyError:
        return


def simplify(pts, tol=0.00008):
    """Douglas-Peucker on [lat, lon] lists (tol in degrees, ~8 m)."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (y1, x1), (y2, x2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        norm = math.hypot(dx, dy) or 1e-12
        best, idx = 0.0, None
        for i in range(a + 1, b):
            y0, x0 = pts[i]
            d = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / norm
            if d > best:
                best, idx = d, i
        if idx is not None and best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [[round(p[0], 5), round(p[1], 5)] for p, k in zip(pts, keep) if k]


def sample_day(cal_rows, cal_dates, weekday):
    """A typical day of the given weekday (0=Mon) inside the feed's service
    period: of the next 8 such days, the one with the fewest holiday
    exceptions in calendar_dates.txt (so we don't count Thanksgiving week)."""
    starts = [r["start_date"] for r in cal_rows] + [r["date"] for r in cal_dates]
    ends = [r["end_date"] for r in cal_rows] + [r["date"] for r in cal_dates]
    if not starts:
        return None
    lo = max(min(starts), date.today().strftime("%Y%m%d"))
    hi = max(ends)
    d = date(int(lo[:4]), int(lo[4:6]), int(lo[6:]))
    d += timedelta(days=(weekday - d.weekday()) % 7)
    exc = defaultdict(int)
    for r in cal_dates:
        exc[r["date"]] += 1
    cands = []
    for _ in range(8):
        ds = d.strftime("%Y%m%d")
        if ds > hi:
            break
        # also penalise exceptions in the same week (holiday weeks)
        week = sum(exc[(d + timedelta(days=k)).strftime("%Y%m%d")] for k in range(-3, 4))
        cands.append((exc[ds] > 0, week > 5, d))  # earliest ordinary day
        d += timedelta(days=7)
    return min(cands)[2] if cands else None


def active_services(day, cal_rows, cal_dates):
    ds = day.strftime("%Y%m%d")
    wd = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"][day.weekday()]
    on = {r["service_id"] for r in cal_rows
          if r["start_date"] <= ds <= r["end_date"] and r.get(wd) == "1"}
    for r in cal_dates:
        if r["date"] == ds:
            (on.add if r["exception_type"] == "1" else on.discard)(r["service_id"])
    return on


def load_feed(path, prefix):
    z = zipfile.ZipFile(path)
    agencies = {r.get("agency_id", ""): r["agency_name"] for r in read_table(z, "agency.txt")}
    default_agency = next(iter(agencies.values()), path.stem)
    feed_info = next(read_table(z, "feed_info.txt"), {})

    routes = {}
    for r in read_table(z, "routes.txt"):
        agency = agencies.get(r.get("agency_id", ""), default_agency)
        rid = prefix + r["route_id"]
        routes[rid] = {
            "agency": agency,
            "short": (r.get("route_short_name") or "").strip(),
            "long": (r.get("route_long_name") or "").strip(),
            "type": GTFS_TYPE.get(r.get("route_type", "3"), "Bus"),
            "color": "#" + (r.get("route_color") or "").strip() if r.get("route_color") else None,
            "fare": fare_kind(agency, r),
            "url": (r.get("route_url") or "").strip() or None,
        }

    stops = {}
    for s in read_table(z, "stops.txt"):
        if s.get("location_type", "0") not in ("", "0"):
            continue  # stations/entrances: riders board at the platforms
        try:
            stops[prefix + s["stop_id"]] = {"name": s["stop_name"].strip(),
                                            "lat": float(s["stop_lat"]), "lon": float(s["stop_lon"])}
        except (ValueError, KeyError):
            continue

    cal_rows = list(read_table(z, "calendar.txt"))
    cal_dates = list(read_table(z, "calendar_dates.txt"))
    days = {"wk": sample_day(cal_rows, cal_dates, 2), "sa": sample_day(cal_rows, cal_dates, 5)}
    services = {k: (active_services(d, cal_rows, cal_dates) if d else set()) for k, d in days.items()}

    trips, trip_shape, route_shapes = {}, {}, defaultdict(lambda: defaultdict(int))
    for t in read_table(z, "trips.txt"):
        tid = prefix + t["trip_id"]
        rid = prefix + t["route_id"]
        trips[tid] = (rid, [k for k, sv in services.items() if t["service_id"] in sv])
        if t.get("shape_id"):
            route_shapes[rid][prefix + t["shape_id"]] += 1

    stop_routes = defaultdict(set)
    # (stop, route, "wk"|"sa") -> departure minutes on the sample Wednesday / Saturday
    deps = defaultdict(list)
    for st in read_table(z, "stop_times.txt"):
        tr = trips.get(prefix + st["trip_id"])
        if not tr:
            continue
        sid = prefix + st["stop_id"]
        stop_routes[sid].add(tr[0])
        if tr[1]:
            t = (st.get("departure_time") or st.get("arrival_time") or "").strip()
            if t:
                h, m = t.split(":")[:2]
                for k in tr[1]:
                    deps[(sid, tr[0], k)].append(int(h) * 60 + int(m))

    # Up to two most-used shapes per route (usually one per direction).
    wanted = {}
    for rid, counts in route_shapes.items():
        for shp, _ in sorted(counts.items(), key=lambda kv: -kv[1])[:2]:
            wanted[shp] = rid
    shape_pts = defaultdict(list)
    for p in read_table(z, "shapes.txt"):
        sid = prefix + p["shape_id"]
        if sid in wanted:
            shape_pts[sid].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lat"]), float(p["shape_pt_lon"])))
    shapes = defaultdict(list)
    for sid, pts in shape_pts.items():
        pts.sort()
        shapes[wanted[sid]].append(simplify([[a, b] for _, a, b in pts]))

    info = {"file": path.name, "agency": default_agency,
            "start": feed_info.get("feed_start_date"), "end": feed_info.get("feed_end_date"),
            "version": feed_info.get("feed_version"),
            "sample_weekday": days["wk"].isoformat() if days["wk"] else None,
            "sample_saturday": days["sa"].isoformat() if days["sa"] else None}
    return info, routes, stops, stop_routes, deps, shapes


def fmt_time(mins):
    h, m = divmod(mins, 60)
    h %= 24
    return f"{(h % 12) or 12}:{m:02d}{'am' if h < 12 else 'pm'}"


def load_geocoded():
    path = DATA / "geocoded-addresses.csv"
    out = {}
    if not path.exists():
        return out
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.reader(f):
            # Census columns: id, input, Match/No_Match/Tie, Exact/Non_Exact, matched address, "lon,lat", ...
            if len(row) < 6 or row[2] != "Match":
                continue
            try:
                lon, lat = (float(x) for x in row[5].split(","))
            except ValueError:
                continue
            out[row[0].strip()] = {"lat": lat, "lon": lon, "exact": row[3] == "Exact", "matched": row[4]}
    return out


def geocoder_input():
    """Write the address list to upload to the Census batch geocoder."""
    path = DATA / "addresses-for-census-geocoder.csv"
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        for i, r in enumerate(read_rmp(), 1):
            w.writerow([f"rmp-{i}", r["street"], r["city"], "CA", r["zip"]])
        for loc in read_locations():
            if loc["geocode_id"]:
                # address looks like "9477 Waples St, Ste 100, San Diego 92121"
                parts = [p.strip() for p in loc["address"].split(",")]
                city, zip_ = parts[-1].rsplit(" ", 1)
                w.writerow([loc["geocode_id"], parts[0], city, "CA", zip_])
    print("wrote", path)


def read_rmp():
    with open(DATA / "participating-RMP-sd-restaurants.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            street = " ".join(x for x in [r["Street Number"], r["Street Name"]] if x).strip()
            addr = " ".join(x for x in [street, r["Addl Addr"]] if x).strip()
            yield {"name": r["Meal Site Name"].strip(), "street": street, "address": addr,
                   "city": r["City"].strip(), "zip": r["Zip"].strip()}


def read_locations():
    with open(DATA / "locations.csv", newline="", encoding="utf-8") as f:
        return [{k: (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]


def main():
    if "--geocoder-input" in sys.argv:
        return geocoder_input()

    feeds = sorted((DATA / "transit").glob("*.zip"))
    if not feeds:
        raise SystemExit("Put GTFS zips in data/transit/ (see README)")
    feed_info, routes, stops, stop_routes, deps, shapes = [], {}, {}, defaultdict(set), {}, {}
    for i, p in enumerate(feeds):
        info, r, s, sr, d, sh = load_feed(p, f"f{i}:")
        feed_info.append(info)
        routes.update(r); stops.update(s); deps.update(d); shapes.update(sh)
        for k, v in sr.items():
            stop_routes[k] |= v
        print(f"{p.name}: {info['agency']} - {len(r)} routes, {len(s)} stops, "
              f"sample days {info['sample_weekday']} / {info['sample_saturday']}")

    geo = load_geocoded()

    # ---- all locations -----------------------------------------------------
    locs, missing = [], []
    for l in read_locations():
        lat = lon = None
        src = l["coord_source"]
        if l["lat"] and l["lon"]:
            lat, lon = float(l["lat"]), float(l["lon"])
        elif l["geocode_id"] in geo:
            g = geo[l["geocode_id"]]
            lat, lon, src = g["lat"], g["lon"], "US Census geocoder" + ("" if g["exact"] else " (approximate match)")
        if lat is None:
            missing.append(l["name"])
            locs.append({"id": l["id"], "name": l["name"], "kind": "program", "area": l["area"],
                         "programs": [x for x in l["programs"].split("|") if x], "address": l["address"],
                         "lat": None, "lon": None, "coord_source": "coordinates not entered yet",
                         "draw": False, "stops": [], "lines": [], "nearest_far": None})
            continue
        locs.append({"id": l["id"], "name": l["name"], "kind": "program", "area": l["area"],
                     "programs": [x for x in l["programs"].split("|") if x], "address": l["address"],
                     "lat": lat, "lon": lon, "coord_source": src, "draw": True})
    rmp_missing = 0
    for i, r in enumerate(read_rmp(), 1):
        g = geo.get(f"rmp-{i}")
        if not g:
            # still listed on the page, just not on the map
            rmp_missing += 1
            locs.append({"id": f"rmp-{i}", "name": r["name"], "kind": "rmp", "area": "off campus",
                         "programs": ["Restaurant Meals Program (RMP)"],
                         "address": f'{r["address"]}, {r["city"]} {r["zip"]}', "zip": r["zip"],
                         "lat": None, "lon": None, "coord_source": "not found by the geocoder",
                         "draw": False, "stops": [], "lines": [], "nearest_far": None})
            continue
        locs.append({"id": f"rmp-{i}", "name": r["name"], "kind": "rmp", "area": "off campus",
                     "programs": ["Restaurant Meals Program (RMP)"],
                     "address": f'{r["address"]}, {r["city"]} {r["zip"]}', "zip": r["zip"],
                     "lat": g["lat"], "lon": g["lon"],
                     "coord_source": "US Census geocoder" + ("" if g["exact"] else " (approximate match)"),
                     "draw": r["zip"] in NEAR_ZIPS})

    # ---- grid index for stop lookup ----------------------------------------
    cell = 0.01
    grid = defaultdict(list)
    for sid, s in stops.items():
        if stop_routes.get(sid):
            grid[(int(s["lat"] / cell), int(s["lon"] / cell))].append(sid)

    def near(lat, lon, radius):
        gy, gx = int(lat / cell), int(lon / cell)
        span = int(radius / 1000 / cell) + 1
        out = []
        for y in range(gy - span, gy + span + 1):
            for x in range(gx - span, gx + span + 1):
                for sid in grid.get((y, x), ()):
                    d = hav(lat, lon, stops[sid]["lat"], stops[sid]["lon"])
                    if d <= radius:
                        out.append((d, sid))
        return sorted(out)

    used_stops, drawn_routes, used_routes = set(), set(), set()
    for L in locs:
        if L["lat"] is None:
            continue
        cand = near(L["lat"], L["lon"], NEAR_M)
        L["nearest_far"] = None
        if not cand:
            # nothing within the radius: report the closest stop up to 3 km
            far = near(L["lat"], L["lon"], 3000)[:1]
            if far:
                d, sid = far[0]
                L["nearest_far"] = {"stop": sid, "m": round(d), "walk": walk_min(d)}
                used_stops.add(sid)
        # nearest stop for each route
        best = {}
        for d, sid in cand:
            for rid in stop_routes[sid]:
                if rid not in best:
                    best[rid] = (d, sid)
        kept_stops = []
        for d, sid in cand:
            if len(kept_stops) >= MAX_STOPS:
                break
            # keep a stop only if it is the nearest stop for at least one route
            if any(v[1] == sid for v in best.values()):
                kept_stops.append({"stop": sid, "m": round(d), "walk": walk_min(d),
                                   "routes": sorted(stop_routes[sid])})
                used_stops.add(sid)
        L["stops"] = kept_stops
        lines = []
        for rid, (d, sid) in best.items():
            line = {"route": rid, "stop": sid, "m": round(d), "walk": walk_min(d)}
            used_stops.add(sid)
            for k in ("wk", "sa"):
                times = sorted(deps.get((sid, rid, k), []))
                line[k] = {"trips": len(times), "first": fmt_time(times[0]) if times else None,
                           "last": fmt_time(times[-1]) if times else None}
            lines.append(line)
            used_routes.add(rid)
            if L["draw"]:
                drawn_routes.add(rid)
        lines.sort(key=lambda x: (x["walk"], -(x["wk"]["trips"] + x["sa"]["trips"])))
        L["lines"] = lines
        L["lat"], L["lon"] = round(L["lat"], 6), round(L["lon"], 6)

    out_routes = {}
    for rid in used_routes:
        r = dict(routes[rid])
        r["shape"] = shapes.get(rid) if rid in drawn_routes else None
        out_routes[rid] = r
    out_stops = {sid: {"name": stops[sid]["name"], "lat": round(stops[sid]["lat"], 6),
                       "lon": round(stops[sid]["lon"], 6)} for sid in used_stops}

    payload = {"built": date.today().isoformat(), "feeds": feed_info, "fares": FARES,
               "walk": {"radius_m": NEAR_M, "detour": WALK_DETOUR, "m_per_min": WALK_M_PER_MIN},
               "near_zips": NEAR_ZIPS, "locations": locs, "routes": out_routes, "stops": out_stops,
               "not_mapped": {"programs": missing, "rmp": rmp_missing}}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("// GENERATED by scripts/build_transit.py - do not edit by hand.\n"
                   "window.TRANSIT = " + json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + ";\n",
                   encoding="utf-8")
    no_stop = sum(1 for L in locs if L["lat"] is not None and not L["lines"])
    print(f"{sum(1 for L in locs if L['lat'] is not None)} locations mapped ({no_stop} with no stop within {NEAR_M} m); "
          f"{len(out_routes)} lines, {len(drawn_routes)} drawn; {len(out_stops)} stops")
    if missing:
        print("No coordinates yet (fill lat/lon in data/locations.csv):", ", ".join(missing))
    if rmp_missing:
        print(f"{rmp_missing} RMP restaurants had no geocoder match")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()