# Week 7: Food Program Student Access Research 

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

### Prototype: Triton Plate (campus dining "open now" finder) 

This is a working prototype of a feature that answers one question: **what can I eat on campus right now?** It pulls UC San Diego's public dining menus once a day and shows only the stations that are open now and will stay open at least 30 more minutes. For each dish it shows the meal being served right now and when that station closes, plus the walk time, price, calories, fat, protein, diet tags (vegetarian, vegan) and allergens. You can filter by diet, maximum walk time, price, protein and low fat, and avoid specific allergens. Tapping "Log it" adds a dish to a daily log that totals calories, protein, fat and spending against your goals. Values HDH doesn't publish show as "unknown" instead of being guessed, and the app always shows how fresh the menu data is.

Prototype repo: https://github.com/a2patil/ucsd-dining

_Updated by Anika Patil, November 13, 2026_
