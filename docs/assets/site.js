/*
 * Shared header, nav, and footer for every Full Plate page.
 *
 * TO ADD YOUR PAGE: add (or edit) one entry in SECTIONS below.
 *   href: your page file (e.g. "events.html"), or a full URL if your page
 *         lives somewhere else for now. Leave it null until your page exists;
 *         it then shows as "Coming soon" on the home page and stays out of the nav.
 * Nothing else in this file needs to change.
 */
window.SECTIONS = [
  { title: "Food programs", href: "programs.html",
    blurb: "CalFresh, Yes! Food, iTable, WIC and more: who each one mentions, how to apply, and where to use it." },
  { title: "Free food events", href: null,
    blurb: "Campus events with free food, gathered from club and org posts." },
  { title: "Food resources", href: null,
    blurb: "Pantries and other places to get food on and near campus." },
  { title: "Nutrition & dietary info", href: null,
    blurb: "What's actually served: dietary and allergen notes for events." },
  { title: "Getting there", href: "getting-there.html",
    blurb: "Bus routes, cost, and distance to each food location." },
  { title: "Find my options", href: "options.html",
    blurb: "Pick what applies to you and get a plan across food, housing, money, and clothing: what to do today, this week, and ongoing." },
];

// Pages that appear in the nav but not as cards on the home page.
var EXTRA_NAV = [{ title: "About & sources", href: "about.html" }];

(function () {
  // Vercel serves "programs.html" as "/programs", so compare names without ".html".
  function bare(p) { return (p.split("/").pop() || "index").replace(/\.html$/, ""); }
  var here = bare(location.pathname);

  function link(item) {
    var a = document.createElement("a");
    a.href = item.href;
    a.textContent = item.title;
    if (bare(item.href) === here) a.setAttribute("aria-current", "page");
    if (/^https?:/.test(item.href)) { a.target = "_blank"; a.rel = "noopener"; }
    return a;
  }

  // "Skip to content" link: the first thing a keyboard user reaches on every page.
  var main = document.querySelector("main");
  if (main) {
    if (!main.id) {
      main.id = "main";
    }
    var skip = document.createElement("a");
    skip.className = "skip-link";
    skip.href = "#" + main.id;
    skip.textContent = "Skip to content";
    document.body.insertBefore(skip, document.body.firstChild);
  }

  var header = document.getElementById("site-header");
  if (header) {
    header.className = "site-header";
    var inner = document.createElement("div");
    inner.className = "wrap header-inner";
    var brand = document.createElement("a");
    brand.href = "index.html";
    brand.className = "brand";
    brand.innerHTML = '<span class="brand-mark" aria-hidden="true"></span>Full Plate';
    var nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Site");
    window.SECTIONS.concat(EXTRA_NAV).forEach(function (s) {
      if (s.href) nav.appendChild(link(s));
    });
    inner.appendChild(brand);
    inner.appendChild(nav);
    header.appendChild(inner);
  }

  var footer = document.getElementById("site-footer");
  if (footer) {
    footer.className = "site-footer";
    footer.innerHTML =
       '<div class="wrap">' +
       "<p><strong>Full Plate</strong> is a CSE 194 student project at UC San Diego. " +
       "It summarizes public information and does not determine eligibility for any program. " +
       "Always confirm with the program before you rely on it.</p>" +
       "<p>AI disclosure: we used AI tools (Claude) to help write code, organize data, and edit text. " +
       "The team checked every program detail against its official source.</p>" +
       // added this so that this hyperlink isn't redundant
       (here === "about" ? "" :
         '<p><a href="about.html">See how we presented our data, the limitations, and the sources we used.</a></p>') +
       "</div>";
  }

  // Home page: render one card per section.
  var grid = document.getElementById("section-cards");
  if (grid) {
    window.SECTIONS.forEach(function (s) {
      var el = document.createElement(s.href ? "a" : "div");
      el.className = "section-card" + (s.href ? "" : " is-soon");
      if (s.href) el.href = s.href;
      el.innerHTML =
        "<h3></h3><p></p><span class=\"meta\"></span>";
      el.querySelector("h3").textContent = s.title;
      el.querySelector("p").textContent = s.blurb;
      el.querySelector(".meta").textContent = s.href ? "Open →" : "Coming soon";
      grid.appendChild(el);
    });
  }
})();