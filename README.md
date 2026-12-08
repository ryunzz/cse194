# Full Plate

Full Plate gathers food programs, program hours, CalFresh restaurants, and transit directions for UC San Diego students in one place. It reports what each program's own pages say, such as who it serves, how to apply, where to use it, and when it's open, so students can decide what fits them. It does not decide eligibility.

**Live site:** https://full-plate-mu.vercel.app (no login, works on phones)
**Repo/Github link**: https://github.com/ryunzz/cse194

## Run it yourself

You need a web browser. Python 3.9 or newer is only needed for options B and C. Nothing needs to be installed.

**A. Open the files directly**
1. Download or clone this repository: `git clone https://github.com/ryunzz/cse194.git`
2. Open `cse194/docs/index.html` in your browser (double-click it).

Everything works this way except the map tiles on "Getting there", which need an internet connection, and the Google/Apple calendar subscribe buttons, which only work on the live site. You can still use "Download .ics".

**B. Run a local server (closest to the live site)**
```
cd cse194
python3 -m http.server -d docs 8000
```
Then open http://localhost:8000 in your browser. Press Ctrl+C in the terminal to stop the server.

**C. Rebuild the data after editing a CSV in `data/`**
```
cd cse194
python3 scripts/build_data.py
python3 scripts/build_transit.py
```
`build_data.py` writes `docs/data-for-web/programs.js`, `rmp.js`, `schedule.js` and `docs/calendar/food-programs.ics`. `build_transit.py` writes `docs/data-for-web/transit.js`. Reload the page to see the changes.

## What's on the site

| Page | What it shows |
|---|---|
| Food programs (`docs/programs.html`) | 11 programs as cards with search and filters, a weekly calendar of program hours, a subscribable calendar feed, and a searchable list of 555 San Diego CalFresh restaurants |
| Getting there (`docs/getting-there.html`) | Bus, Trolley and shuttle lines near each program site and restaurant, with walk times, trips per day, and fares, plus a map |
| About & sources (`docs/about.html`) | How we present information, limitations, all sources, accessibility, AI use, and maintenance |

## Limitations

- Program information was checked on 10/29/26 and reflects Fall 2026. Hours, amounts, and rules change.
- The calendar covers Fall 2026 hours through Dec 12. When a program doesn't publish exact times, the site says so instead of guessing. Possible holiday closures are marked unconfirmed.
- The 11 programs are the ones a UCSD student is most likely to qualify for. This is not a complete list.
- The "mentions" filters are our reading of each program's eligibility text, not an eligibility decision.
- The restaurant list comes from the state's published list, covers San Diego County only, and changes as restaurants join and leave.
- Transit walk times are estimates (straight-line distance × 1.3). NCTD lines are not included. A few restaurant addresses couldn't be placed on the map, so they have no transit details.
- Not all MTS lines have been displayed on the 'Getting There' map, but should be visible as a potential route for students to take to a desired resource, once searched. 

## Accessibility

Color is never the only way information is shown. Calendar sessions are labeled in words, map markers differ by shape and use a color-blind-safe palette, selected filters show a ✓, and campus-area restaurants are tagged "Near campus". The site also has a skip link, visible focus outlines, light and dark mode, and support for the "reduce motion" setting. See the About page for details.

## Sources

The full list (30+ sources, grouped by section) is on the [About & sources page](https://full-plate-mu.vercel.app/about). Each program's sources are also in the `source` column of `data/food-program-resources.csv`.

## Maintenance

- **Last updated:** November 26, 2026
- **After the course:** Full plate will take a pause in maintainence for the holidays, and Emily will resume to maintain it after Fall 2026.
- **Questions or issues:** open an issue at https://github.com/ryunzz/cse194/issues

## Designated contact for course staff

- **Name:** Emily Chen 
- **Email:** emc001@ucsd.edu

## AI disclosure

We used AI tools (Claude) to help write and debug the site's code, convert and organize the data files, and edit text for clarity. The team checked program details, hours, and eligibility wording against each program's official source. A copy of an AI conversation is included with our final submission.

---

# Section notes

# Week 8: Food Program Student Access Research 

Here I'm trying to find every food program a UCSD student might qualify for, how they can enroll, and where it can be used.

Live site: https://full-plate-mu.vercel.app (no login, works on phones).

Some highlights:
- Found CalFresh Restaurant Meal Program, for people to buy prepared meals at approved participating restuarants via RMP ([source](https://www.cdss.ca.gov/rmp)).
    - What I did: filtered the csv to San Diego county for the targeted scope and saved as participating-RMP-sd-restaurants.csv inside the ```data``` directory.
    <!-- - Nice to have to add later: confirm if these restaurants are still participating or open as of ```today's date```. -->
- Compiled 11 food programs a UCSD student might qualify for, including CalFresh/EBT, Yes! Food, iTable, WIC, and off-campus options like Feeding San Diego (sources are listed per program in the csv).
    - What I did: organized who qualifies, how to apply, where each program can be used, hours, contact info, and sources into food-program-resources.csv inside the ```data``` directory, with a yes/no flag for programs meant for students facing food insecurity or homelessness.
- Built the Food programs page so students can browse the 11 programs without reading the CSV (`docs/programs.html`).
    - What I did: turned each program into a card showing who qualifies, how to apply, where to use it, hours, contact info, sources, and the date it was last verified. Added search plus filters for who a program mentions and provider type.
- Added a weekly calendar view of program hours
    - What I did: turned the hours in the csv into a week-by-week calendar, color-coded by ```help applying``` vs. ```get food```. Possible holiday closures are marked as unconfirmed, and times that aren't published are never guessed.
    - Also added a calendar file students can subscribe to in Google or Apple Calendar to track these hours on their own (`docs/calendar/food-programs.ics`).
- Added a searchable table of the 555 San Diego restaurants that accept CalFresh through RMP, with campus-area zip codes listed first.
<!-- Nice to have: Maybe some kind of interactive map, hoovering which restaurant and a google map to it for easy transportaion?-->
- Wrote an About page explaining how we present the data.
- Set up potential shared site structure so each section of the project can add its own page (`docs/index.html`, `docs/_template.html`, `docs/assets/site.js`).
- Deployed the site on Vercel so anyone can open it from one link: https://full-plate-mu.vercel.app
    - This also turns on the Google/Apple Calendar subscribe links, which need a public https URL.
    - To deploy after pushing changes: ```npx vercel --prod ```

*Last Updated 11/22/2026 by Emily Chen*

---
### Prototype: Triton Plate (campus dining "open now" finder) 

This is a working prototype of a feature that answers one question: **what can I eat on campus right now?** It pulls UC San Diego's public dining menus once a day and shows only the stations that are open now and will stay open at least 30 more minutes. For each dish it shows the meal being served right now and when that station closes, plus the walk time, price, calories, fat, protein, diet tags (vegetarian, vegan) and allergens. You can filter by diet, maximum walk time, price, protein and low fat, and avoid specific allergens. Tapping "Log it" adds a dish to a daily log that totals calories, protein, fat and spending against your goals. Values HDH doesn't publish show as "unknown" instead of being guessed, and the app always shows how fresh the menu data is.

Prototype repo: https://github.com/a2patil/ucsd-dining

_Updated by Anika Patil, November 13, 2026_

---

## Getting there: transit access (`docs/getting-there.html`)

For every place on the site (13 food program sites and the 555 CalFresh RMP restaurants), this page lists the bus, Trolley and campus shuttle lines that stop within about a 10-minute walk. For each line it shows the closest stop, the walk time, how many trips leave that stop on a typical weekday and Saturday (with first and last times), the fare, and whether the Triton U-Pass covers it. A map shows the places, the stops and the route lines near campus. Each program card on the Food programs page links to its places here.

What I did:
- Used the GTFS schedule feeds from MTS (bus, Rapid, Trolley) and Triton Transit (UCSD shuttles, including the free weekend Grocery Shuttle to Convoy), saved in `data/transit/`.
- Got coordinates for restaurant and office addresses from the US Census batch geocoder (`data/geocoded-addresses.csv`). 538 of 555 restaurants matched; the 21 that didn't are listed without transit details.
- Put the program sites in `data/locations.csv`. Campus buildings have no street address, so their `lat`/`lon` get entered by hand.
- Encoded the fares in effect since Oct 1, 2026 in `FARES` at the top of `scripts/build_transit.py`.
- Not included yet: **NCTD** (BREEZE 101 reaches UTC). To add it, drop its GTFS zip in `data/transit/` and rebuild.

To update: replace a zip in `data/transit/` or edit `data/locations.csv`, then run
```
python3 scripts/build_transit.py
```
It writes `docs/data-for-web/transit.js`. Walk times are estimates (straight-line distance × 1.3, at 80 m per minute), and the page says so.

_Updated by Luisa Lubbers Gonzalez, November 21, 2026_
---

## Find my options (`docs/options.html`)

A filter page that sorts everything on the site, food programs plus housing, money, clothing, and 211, into a plan: **Today**, **This week**, and **Ongoing**. Students pick what they need, their status, and their situation. Each option shows one line on what it is, why it's listed ("Mentions: Grad / professional"), and a link to the full card on the Food programs page (or the official page). Options that only serve a specific group, or that a program's own rules exclude (e.g. CalFresh for international students), are listed separately rather than hidden.

What I did:
- The page reads the same data as the rest of the site (`programs.js`, `schedule.js`), so program changes show up after a rebuild. Dated events, like the next free food distribution, come from `SCHEDULE`.
- Added `OPTIONS` in `scripts/build_data.py`: per program, what it helps with, when to act, who it requires or excludes, access options, caveats, and a one-line summary. **The build fails if a program in the CSV has no `OPTIONS` entry**, so a new program can't silently drop off this page.
- Added `data/basic-needs-resources.csv` for non-food help (built into `docs/data-for-web/resources.js`). Rows with an empty `verified` column show "Not yet verified" on the page.
- Privacy: choices live only in the page. Nothing is saved, sent, or put in the URL.

To update: edit `OPTIONS` or `data/basic-needs-resources.csv`, then run
```
python3 scripts/build_data.py
```

_Updated by Cielo Smith
---

November 30, 2026
added information and details about CalFresh snap EBT qualifications and process. Verified Basic needs assistance information.
to review/edit: school food programs

December 7, 2026
verify and compare up to date information of each resource, and organization of site
