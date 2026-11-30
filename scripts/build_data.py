#!/usr/bin/env python3
"""Turn the research CSVs in data/ into .js files the site can load.

Run from the repo root after editing any CSV:
    python3 scripts/build_data.py

Why .js instead of fetching the CSV: browsers block fetch() on pages opened
straight from disk (file://), so the downloaded site would show nothing.
A <script src="data-for-web/programs.js"> tag works everywhere.
"""
import csv
import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "docs" / "data-for-web"
ICS_OUT = ROOT / "docs" / "calendar" / "food-programs.ics"

# Who each program's own eligibility text mentions. This is a reading of the
# who_qualifies / student_rules columns, NOT an eligibility decision.
# Keys must match the `name` column exactly; the build fails if one is missing.
# Tag ids: undergrad, grad, international, undocumented, parent,
#          mealplan, special (60+ / disability / unhoused), everyone
MENTIONS = {
    "CalFresh (California SNAP / EBT)": ["undergrad", "grad", "parent"],
    "Restaurant Meals Program (RMP)": ["special"],
    "Yes! Food": ["undergrad", "grad", "undocumented"],
    "iTable": ["international"],
    # Open to any registered student, so it shows for every student group.
    "Basic Needs Emergency Grant": ["undergrad", "grad", "international", "undocumented", "parent"],
    "CSA Box Program (GPSA)": ["grad"],
    "Basic Needs Free Food Distributions": ["everyone"],
    "WIC": ["parent"],
    "Feeding San Diego": ["everyone"],
    "San Diego Food Bank": ["everyone"],
    "Swipe Out Hunger": ["mealplan"],
}

# Zips closest to campus, shown first in the restaurant table.
NEAR_ZIPS = ["92093", "92037", "92122", "92121", "92117"]

# Groups a program's text explicitly says are NOT eligible. Shown on the card
# so nobody wastes time on an application, and paired with the alternative.
EXCLUDES = {
    "CalFresh (California SNAP / EBT)": ["international", "undocumented"],
}

# ---------------------------------------------------------------------------
# "Find my options" page (docs/options.html). One entry per program, keyed by
# the CSV `name`; the build fails if a program is missing, so a new program
# can't silently drop off that page.
#
# needs:    food | housing | money | clothing
# when:     today (walk in / call now) | week (apply or book) | ongoing
# requires: at least one of these must be picked for the program to land in
#           the student's plan; otherwise it's listed under "Only for certain
#           students". Tags: undergrad, grad, citizen, international,
#           undocumented, parent, mealplan, atrisk, unhoused, senior
# excludes: picks that move it under "Not open to you by the program's own
#           rules" (on top of EXCLUDES above, which the Programs page also uses)
# open_to:  "everyone" | "students" | "" (then the page lists `mentions`)
# access:   virtual | relay | lang
# caveats:  {tag: text} shown on the row when that tag is picked
# gist:     ONE line for the plan. Keep it short: the full card on the
#           Programs page has the details, and the page links to it.
#           Write {next} where the next scheduled date (from SCHEDULE) goes.
# ---------------------------------------------------------------------------
OPTIONS = {
    "Basic Needs Emergency Grant": dict(
        needs=["money", "food", "housing"], when="week", open_to="students", access=["virtual"],
        gist="Emergency money for rent, deposits, food, or transportation. Amount decided case by case."),
    "Basic Needs Free Food Distributions": dict(
        needs=["food"], when="ongoing", open_to="everyone",
        gist="Walk-up produce and shelf-stable food at Malk Hall. {next}"),
    "CalFresh (California SNAP / EBT)": dict(
        needs=["food"], when="week", access=["virtual"],
        caveats={"mealplan": "Not eligible if your dining plan covers more than half your meals.",
                 "grad": "Grad students need to meet one exemption, like work-study or 20 hours a week of work."},
        gist="Monthly grocery money on an EBT card, up to $306 for one person. Decisions in up to 30 days, or 3 if expedited."),
    "CSA Box Program (GPSA)": dict(
        needs=["food"], when="ongoing", requires=["grad"],
        gist="A weekly box of 5–6 produce items, free or discounted based on your application."),
    "Feeding San Diego": dict(
        needs=["food"], when="today", open_to="everyone",
        gist="Free grocery marketplace on Waples St, once a month per household. Walk-ins welcome; reserving skips the wait."),
    "iTable": dict(
        needs=["food"], when="week", requires=["international"],
        gist="Grocery e-cards for short-term emergencies. First-time applicants get priority."),
    "Restaurant Meals Program (RMP)": dict(
        needs=["food"], when="ongoing", requires=["unhoused", "senior"], excludes=["international", "undocumented"],
        gist="Use CalFresh for prepared meals at participating restaurants. Every household member must qualify."),
    "San Diego Food Bank": dict(
        needs=["food"], when="today", open_to="everyone",
        gist="Find an emergency grocery site near you by zip, day, and distance."),
    "Swipe Out Hunger": dict(
        needs=["food"], when="ongoing", requires=["mealplan"],
        gist="Donated dining dollars for students running low. Fall 2026 status unconfirmed."),
    "WIC": dict(
        needs=["food"], when="week", requires=["parent"],
        gist="Free healthy foods and nutrition support during pregnancy and for kids under 5."),
    "Yes! Food": dict(
        needs=["food"], when="week", requires=["undocumented"],
        gist="$50–$200 a month in grocery e-gift cards. Doesn't affect financial aid."),
}
OPTION_TAGS = {"undergrad", "grad", "citizen", "international", "undocumented",
               "parent", "mealplan", "atrisk", "unhoused", "senior"}
OPTION_NEEDS = {"food", "housing", "money", "clothing"}
OPTION_WHEN = {"today", "week", "ongoing"}
OPTION_ACCESS = {"virtual", "relay", "lang"}


def check_option(name, o):
    """Fail the build on a typo instead of letting a program vanish from the page."""
    def bad(msg):
        raise SystemExit(f"Options for '{name}': {msg}")
    if not o.get("needs") or not set(o["needs"]) <= OPTION_NEEDS:
        bad(f"needs must be from {sorted(OPTION_NEEDS)}")
    if o.get("when") not in OPTION_WHEN:
        bad(f"when must be one of {sorted(OPTION_WHEN)}")
    for k in ("requires", "excludes"):
        if not set(o.get(k, [])) <= OPTION_TAGS:
            bad(f"{k} must be from {sorted(OPTION_TAGS)}")
    if not set(o.get("caveats", {})) <= OPTION_TAGS:
        bad(f"caveats keys must be from {sorted(OPTION_TAGS)}")
    if not set(o.get("access", [])) <= OPTION_ACCESS:
        bad(f"access must be from {sorted(OPTION_ACCESS)}")
    if o.get("open_to", "") not in ("everyone", "students", ""):
        bad("open_to must be 'everyone', 'students', or empty")
    if not o.get("gist"):
        bad("gist is required")


def option_fields(o, excludes):
    return {"needs": o["needs"], "when": o["when"], "requires": o.get("requires", []),
            "excludes": sorted(set(excludes) | set(o.get("excludes", []))),
            "open_to": o.get("open_to", ""), "access": o.get("access", []),
            "caveats": o.get("caveats", {}), "gist": o["gist"]}


def split_list(s):
    return [x.strip() for x in (s or "").split("|") if x.strip()]


# Non-food help (housing, money, clothing, 211) for the Find my options page.
def build_resources():
    with open(DATA / "basic-needs-resources.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    out = []
    for r in rows:
        r = {k: (v or "").strip() for k, v in r.items()}
        o = {"needs": split_list(r["needs"]), "when": r["when"], "requires": split_list(r["requires"]),
             "excludes": split_list(r["excludes"]), "open_to": r["open_to"], "access": split_list(r["access"]),
             "caveats": {}, "gist": r["gist"]}
        check_option(r["name"], o)
        out.append({"id": slug(r["name"]), "name": r["name"], "link": r["link"],
                    "source": split_list(r["source"]), "verified": r["verified"],
                    "food_insecure_flag": r["food_insecure_flag"].lower() == "yes",
                    "options": option_fields(o, [])})
    out.sort(key=lambda x: x["name"].lower())
    write_js("resources.js", "RESOURCES", out)
    return out


def write_js(name, var, rows):
    OUT.mkdir(parents=True, exist_ok=True)
    body = json.dumps(rows, indent=1, ensure_ascii=False)
    (OUT / name).write_text(
        "// GENERATED by scripts/build_data.py from data/*.csv - do not edit by hand.\n"
        f"window.{var} = {body};\n",
        encoding="utf-8",
    )

# This for the 11 food programs a UCSD student might qualify for
def build_programs():
    with open(DATA / "food-program-resources.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    programs = []
    for r in rows:
        name = r["name"].strip()
        if name not in MENTIONS:
            raise SystemExit(f"Add '{name}' to MENTIONS in scripts/build_data.py")
        p = {k: (v or "").strip() for k, v in r.items()}
        p["food_insecure_flag"] = p["food_insecure_flag"].lower() == "yes"
        p["source"] = [s.strip() for s in p["source"].split("|") if s.strip()]
        p["mentions"] = MENTIONS[name]
        p["excludes"] = EXCLUDES.get(name, [])
        p["id"] = slug(name)
        if name not in OPTIONS:
            raise SystemExit(f"Add '{name}' to OPTIONS in scripts/build_data.py (Find my options page)")
        check_option(name, OPTIONS[name])
        p["options"] = option_fields(OPTIONS[name], p["excludes"])
        programs.append(p)
    programs.sort(key=lambda p: p["name"].lower())  # alphabetical: no ranking
    write_js("programs.js", "PROGRAMS", programs)
    return programs


# This for the Restaurant Meal Program
def build_rmp():
    with open(DATA / "participating-RMP-sd-restaurants.csv", newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    out = []
    for r in rows:
        addr = " ".join(x for x in [r["Street Number"], r["Street Name"], r["Addl Addr"]] if x).strip()
        out.append({"name": r["Meal Site Name"].strip(), "address": addr,
                    "city": r["City"].strip(), "zip": r["Zip"].strip()})
    rank = {z: i for i, z in enumerate(NEAR_ZIPS)}
    out.sort(key=lambda x: (rank.get(x["zip"], len(rank)), x["zip"], x["name"]))
    write_js("rmp.js", "RMP", {"near_zips": NEAR_ZIPS, "as_of": "10/29/26", "restaurants": out})
    return out


# ---------------------------------------------------------------------------
# Schedule: the `hours` / `calendar` columns, encoded by hand so the site can
# draw a calendar and publish a subscribable .ics feed. Encode ONLY what the
# CSV says. If a time isn't published, leave start/end as None and give a
# rough `when` ("evening") - the calendar shows it as "time not published".
#
# days: two-letter weekdays (MO TU WE TH FR SA SU)
# nth:  for monthly patterns, which weeks of the month (e.g. [1, 3, 5])
# dates: one-off dates instead of days
# kind: "apply" = help applying / enrolling, "food" = pick up food
# ---------------------------------------------------------------------------
VERIFIED = date(2026, 10, 29)        # date the hours were checked
TERM_END = date(2026, 12, 12)        # Fall quarter ends; open-ended hours stop here
TZ = ZoneInfo("America/Los_Angeles")

MALK = "Malk Hall, Basic Needs Center (Ridgewalk North)"
SCA = "Student Center A"
FSD_MARKET = "Feeding San Diego Marketplace, 9477 Waples St, Ste 100, San Diego 92121"
WIC_LV = "WIC Linda Vista (Scripps), 6973 Linda Vista Rd, Bldg C, San Diego 92111"
CALFRESH_RANGE = dict(start_date=date(2026, 10, 12), end_date=date(2026, 12, 4),
                      maybe_closed=["2026-11-11", "2026-11-26", "2026-11-27"])
FSD_NOTE = "Reserve on the Feeding San Diego online calendar. Walk-ins are welcome, but expect a wait. Once a month per household."

SCHEDULE = {
    "CalFresh (California SNAP / EBT)": dict(short="CalFresh", kind="apply", **CALFRESH_RANGE, slots=[
        dict(days=["MO"], start="14:00", end="16:00", title="CalFresh drop-in", location=MALK),
        dict(days=["TU"], start="09:00", end="11:00", title="CalFresh drop-in", location=MALK),
        dict(days=["TU"], start="11:00", end="14:00", title="CalFresh drop-in", location=SCA),
        dict(days=["TU"], start="12:00", end="13:00", title="CalFresh drop-in (virtual)", mode="virtual"),
        dict(days=["WE"], start="09:00", end="15:00", title="CalFresh: county worker in person", location=MALK),
        dict(days=["WE"], start="13:00", end="15:00", title="CalFresh drop-in", location=SCA),
        dict(days=["WE"], start="18:00", end="19:00", title="CalFresh drop-in (virtual)", mode="virtual"),
        dict(days=["TH"], start="11:00", end="13:00", title="CalFresh drop-in", location=SCA),
        dict(days=["TH"], start="15:00", end="17:00", title="CalFresh drop-in", location=MALK),
        dict(days=["TH"], start="18:00", end="19:00", title="CalFresh drop-in (virtual)", mode="virtual"),
        dict(days=["FR"], start="12:00", end="13:00", title="CalFresh drop-in (virtual)", mode="virtual"),
        dict(days=["FR"], start="15:00", end="17:00", title="CalFresh drop-in", location=SCA),
    ]),
    "Feeding San Diego": dict(short="Feeding SD", kind="food", note=FSD_NOTE, slots=[
        dict(days=["TU", "WE"], start="09:00", end="13:00", title="Feeding SD Marketplace", location=FSD_MARKET),
        dict(days=["TU", "WE"], start="17:00", end="19:00", title="Feeding SD Marketplace", location=FSD_MARKET),
        dict(days=["TH", "FR"], start="09:00", end="13:00", title="Feeding SD Marketplace", location=FSD_MARKET),
        dict(days=["SA"], nth=[1, 3, 5], start="09:00", end="13:00", title="Feeding SD Marketplace",
             location=FSD_MARKET, note="1st, 3rd, and 5th Saturdays. Reservation required."),
    ]),
    "Basic Needs Free Food Distributions": dict(short="Basic Needs", kind="food", slots=[
        dict(dates=["2026-11-20", "2026-12-11"], start="12:00", end="14:30",
             title="Free food distribution (open to everyone)", location=MALK),
    ]),
    "CSA Box Program (GPSA)": dict(short="CSA box", kind="food",
        note="Pickup is limited, and exact hours are not published. To switch your pickup week, email basicneeds@ucsd.edu and FoodShed at least 2 days ahead.",
        slots=[
        dict(days=["TH"], start=None, end=None, when="evening", title="CSA box pickup", location="Graduate Student Lounge"),
        dict(days=["SA"], start=None, end=None, when="morning", title="CSA box pickup", location="OMS Food Pantry (Grad Housing)"),
    ]),
    "WIC": dict(short="WIC", kind="apply", note="Appointments: 619-260-3400. Only a WIC office can confirm eligibility.", slots=[
        dict(days=["MO", "TU"], start="08:00", end="12:00", title="WIC office open", location=WIC_LV),
        dict(days=["MO", "TU"], start="13:00", end="17:00", title="WIC office open", location=WIC_LV),
    ]),
}

DAY_NUM = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def build_schedule(programs):
    by_name = {p["name"]: p for p in programs}
    for name in SCHEDULE:
        if name not in by_name:
            raise SystemExit(f"SCHEDULE key '{name}' doesn't match a program name in the CSV")
    slots = []
    for name, prog in SCHEDULE.items():
        for i, sl in enumerate(prog["slots"]):
            s = {
                "id": f"{slug(prog['short'])}-{i + 1}",
                "program": name,
                "program_id": slug(name),
                "short": prog["short"],
                "kind": prog["kind"],
                "title": sl["title"],
                "mode": sl.get("mode", "in person"),
                "location": sl.get("location", "Online (link from the program)"),
                "start": sl["start"],
                "end": sl["end"],
                "when": sl.get("when"),
                "days": sl.get("days", []),
                "nth": sl.get("nth", []),
                "dates": sl.get("dates", []),
                "start_date": str(prog.get("start_date", VERIFIED)),
                "end_date": str(prog.get("end_date", TERM_END)),
                "maybe_closed": prog.get("maybe_closed", []),
                "note": " ".join(x for x in [sl.get("note"), prog.get("note")] if x),
            }
            slots.append(s)
    anytime = [{"program": p["name"], "program_id": p["id"], "note": p["calendar"]}
               for p in programs if p["name"] not in SCHEDULE]
    write_js("schedule.js", "SCHEDULE", {"verified": "10/29/26", "slots": slots, "anytime": anytime})
    write_ics(slots, by_name)
    return slots, anytime


# ---------------------------------------------------------------------------
# .ics feed (RFC 5545) for Google / Apple / Outlook calendar subscriptions.
# Output is deterministic (fixed DTSTAMP, stable UIDs) so CI can diff it.
# ---------------------------------------------------------------------------
VTIMEZONE = """BEGIN:VTIMEZONE
TZID:America/Los_Angeles
BEGIN:DAYLIGHT
TZOFFSETFROM:-0800
TZOFFSETTO:-0700
TZNAME:PDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0700
TZOFFSETTO:-0800
TZNAME:PST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE""".split("\n")


def ics_text(s):
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line):
    """Fold lines longer than 75 octets (RFC 5545 3.1)."""
    out, b = [], line.encode("utf-8")
    while len(b) > 75:
        cut = 75 if not out else 74
        while (b[cut] & 0xC0) == 0x80:  # don't split a UTF-8 character
            cut -= 1
        out.append(b[:cut].decode("utf-8"))
        b = b[cut:]
    out.append(b.decode("utf-8"))
    return "\r\n ".join(out)


def first_on_or_after(d, weekday):
    return d + timedelta(days=(weekday - d.weekday()) % 7)


def utc_until(d):
    """End of local day d, as UTC, for RRULE UNTIL."""
    end = datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=TZ)
    return end.astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")


def hhmm(t):
    return t.replace(":", "") + "00"


def write_ics(slots, by_name):
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Full Plate//UCSD food programs//EN",
             "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
             "X-WR-CALNAME:Full Plate · UCSD food programs",
             "X-WR-CALDESC:" + ics_text("Application help hours, food pickups, and distributions for UC San Diego "
                                        "students, from public program pages. Hours verified 10/29/26. "
                                        "Confirm with the program before you go."),
             "X-WR-TIMEZONE:America/Los_Angeles",
             "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H"] + VTIMEZONE
    stamp = VERIFIED.strftime("%Y%m%dT000000Z")
    for s in slots:
        prog = by_name[s["program"]]
        sd, ed = date.fromisoformat(s["start_date"]), date.fromisoformat(s["end_date"])
        desc = [s["program"], ("Virtual" if s["mode"] == "virtual" else "In person") + " · " + s["location"]]
        if s["start"] is None:
            desc.append(f"Exact time not published (usually {s['when']}).")
        if s["note"]:
            desc.append(s["note"])
        # Only mention closures that fall on this slot's weekday(s).
        mine = [date.fromisoformat(x) for x in s["maybe_closed"]
                if date.fromisoformat(x).weekday() in [DAY_NUM[d] for d in s["days"]]]
        if mine:
            closed = ", ".join(f"{x:%b} {x.day}" for x in mine)
            desc.append(f"May be closed {closed} (holiday closures unconfirmed).")
        if prog["how_to_apply"]:
            desc.append("How to apply: " + prog["how_to_apply"])
        if prog["source"]:
            desc.append("Source: " + prog["source"][0])
        desc.append("Hours verified 10/29/26 by Full Plate. Confirm with the program before you go.")

        def vevent(uid, dtstart_lines, rrule=None):
            ev = ["BEGIN:VEVENT", f"UID:{uid}@fullplate", f"DTSTAMP:{stamp}"] + dtstart_lines
            if rrule:
                ev.append("RRULE:" + rrule)
            summary = s["title"] + (f" ({s['when']}, time not published)" if s["start"] is None else "")
            ev += ["SUMMARY:" + ics_text(summary), "LOCATION:" + ics_text(s["location"]),
                   "DESCRIPTION:" + ics_text("\n".join(desc)),
                   "CATEGORIES:" + ("Help applying" if s["kind"] == "apply" else "Get food"),
                   "TRANSP:TRANSPARENT", "END:VEVENT"]
            return ev

        def times(d):
            if s["start"] is None:
                return [f"DTSTART;VALUE=DATE:{d:%Y%m%d}", f"DTEND;VALUE=DATE:{d + timedelta(days=1):%Y%m%d}"]
            return [f"DTSTART;TZID=America/Los_Angeles:{d:%Y%m%d}T{hhmm(s['start'])}",
                    f"DTEND;TZID=America/Los_Angeles:{d:%Y%m%d}T{hhmm(s['end'])}"]

        if s["dates"]:
            for d in s["dates"]:
                lines += vevent(f"{s['id']}-{d}", times(date.fromisoformat(d)))
            continue
        until = utc_until(ed) if s["start"] else f"{ed:%Y%m%d}"
        for day in s["days"]:
            uid = f"{s['id']}-{day.lower()}"
            if s["nth"]:
                # first matching nth-weekday on/after the start date
                d = first_on_or_after(sd, DAY_NUM[day])
                while (d.day - 1) // 7 + 1 not in s["nth"]:
                    d += timedelta(days=7)
                byday = ",".join(f"{n}{day}" for n in s["nth"])
                lines += vevent(uid, times(d), f"FREQ=MONTHLY;BYDAY={byday};UNTIL={until}")
            else:
                d = first_on_or_after(sd, DAY_NUM[day])
                lines += vevent(uid, times(d), f"FREQ=WEEKLY;BYDAY={day};UNTIL={until}")
    lines.append("END:VCALENDAR")
    ICS_OUT.parent.mkdir(parents=True, exist_ok=True)
    ICS_OUT.write_bytes(("\r\n".join(fold(l) for l in lines) + "\r\n").encode("utf-8"))


if __name__ == "__main__":
    p = build_programs()
    r = build_rmp()
    near = sum(1 for x in r if x["zip"] in NEAR_ZIPS)
    print(f"programs.js: {len(p)} programs")
    print(f"rmp.js: {len(r)} restaurants ({near} in campus-area zips)")
    slots, anytime = build_schedule(p)
    print(f"schedule.js: {len(slots)} time slots across {len(SCHEDULE)} programs; {len(anytime)} programs with no set hours")
    print(f"calendar/food-programs.ics: {ICS_OUT.read_text().count('BEGIN:VEVENT')} calendar events")
    res = build_resources()
    print(f"resources.js: {len(res)} non-food resources ({sum(1 for x in res if not x['verified'])} not yet verified)")
