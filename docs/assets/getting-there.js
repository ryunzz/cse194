/*
 * Getting there page. Data: window.TRANSIT from data-for-web/transit.js
 * (built by scripts/build_transit.py). Map: Leaflet + OpenStreetMap tiles.
 * If Leaflet can't load, the list still works.
 */
(function () {
  var T = window.TRANSIT;
  var list = document.getElementById("list");
  if (!T) {
    list.innerHTML = '<div class="empty">Transit data is missing. Run <code>python3 scripts/build_transit.py</code>.</div>';
    return;
  }
  var FARES = T.fares.kinds;
  var NEAR = new Set(T.near_zips);
  var PAGE = 40;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }

  // ---- route display helpers ---------------------------------------------
  var AGENCY_COLOR = { "Triton Transit": "#c69214" };
  function routeColor(r) { return r.color || AGENCY_COLOR[r.agency] || "#4a5568"; }
  // WCAG relative luminance of a #rrggbb color (0 = black, 1 = white).
  function luminance(h) {
    var chans = [0, 2, 4].map(function (i) {
      var c = parseInt(h.substr(i, 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * chans[0] + 0.7152 * chans[1] + 0.0722 * chans[2];
  }
  // Pick dark or white badge text, whichever has the higher WCAG contrast ratio on this background.
  function textOn(hex) {
    var h = hex.replace("#", "");
    if (h.length !== 6) {
      return "#fff";
    }
    var bg = luminance(h);
    // #111 has luminance of about 0.0056
    var onDark = (bg + 0.05) / (0.0056 + 0.05);
    var onWhite = 1.05 / (bg + 0.05);
    return onDark >= onWhite ? "#111" : "#fff";
  }
  function routeLabel(r) {
    if (r.short === "Blue") return "Blue";
    return r.short || r.long.split(" ")[0];
  }
  function badge(r) {
    var c = routeColor(r);
    return '<span class="gt-badge" style="background:' + c + ";color:" + textOn(c) + '">' + esc(routeLabel(r)) + "</span>";
  }
  function routeName(r) {
    var kind = r.type === "Trolley" ? "Trolley" : (r.agency === "Triton Transit" ? "Campus shuttle" : r.type);
    var name = r.short === "Blue" ? "UC San Diego Blue Line" : r.long;
    return name + " · " + kind + (r.agency === "Triton Transit" ? "" : " · " + r.agency);
  }
  function service(s) {
    if (!s || !s.trips) return '<span class="muted">No service</span>';
    return s.trips + " trips<span class=\"gt-sub\">" + esc(s.first) + "–" + esc(s.last) + "</span>";
  }
  function fareCell(r) {
    var f = FARES[r.fare] || {};
    var price = f.adult ? (f.adult === "$0" ? "Free" : f.adult + (f.reduced ? " · " + f.reduced + " reduced" : "")) : esc(f.label || "");
    var up = r.fare === "free" ? '<span class="gt-yes">Free for everyone</span>'
      : f.upass ? '<span class="gt-yes">✓ U-Pass</span>' : '<span class="gt-no">✗ Not on U-Pass</span>';
    return esc(price) + '<span class="gt-sub">' + up + "</span>";
  }
  function upassOk(r) { var f = FARES[r.fare]; return !!(f && f.upass); }

  // ---- fare summary --------------------------------------------------------
  (function fareBox() {
    var reg = FARES.regional, prem = FARES.premium;
    document.getElementById("fare-box").innerHTML =
      "<strong>What it costs</strong> (fares in effect since Oct 1, 2026)" +
      '<div class="gt-fares">' +
      '<div class="gt-fare"><b>Free</b><span>UCSD students with the Triton U-Pass, on regular bus and Trolley lines, fall to spring quarter</span></div>' +
      '<div class="gt-fare"><b>Free</b><span>Triton Transit campus shuttles, for everyone, no ID</span></div>' +
      '<div class="gt-fare"><b>Free</b><span>Riders 18 and under with a Youth Opportunity Pass</span></div>' +
      '<div class="gt-fare"><b>' + esc(reg.adult) + "</b><span>Adult one-way on MTS bus, Rapid and Trolley</span></div>" +
      '<div class="gt-fare"><b>' + esc(reg.reduced) + "</b><span>Reduced fare: seniors, disability, Medicare (ID required)</span></div>" +
      "</div>" +
      '<p class="muted" style="font-size:.88rem;margin:.4rem 0 0">' + esc(T.fares.upass_note) +
      " The U-Pass doesn't cover Rapid Express (" + esc(prem.adult) + "), Rural routes or the COASTER. " +
      "Fares verified " + esc(T.fares.verified) + ': <a href="https://www.sdmts.com/fares" target="_blank" rel="noopener">MTS fares</a> · ' +
      '<a href="https://transportation.ucsd.edu/commute/transit/u-pass.html" target="_blank" rel="noopener">Triton U-Pass</a>.</p>';
  })();

  // ---- locations, filters ------------------------------------------------
  var locs = T.locations.map(function (L) {
    L.group = L.kind === "program" ? "program" : (NEAR.has(L.zip) ? "rmp-near" : "rmp-far");
    var hay = [L.name, L.address, L.programs.join(" ")];
    L.lines.forEach(function (x) {
      var r = T.routes[x.route];
      hay.push(r.short, r.long, r.agency, r.type, T.stops[x.stop].name);
      if (r.short === "Blue") hay.push("blue line trolley");
    });
    L.hay = hay.join(" ").toLowerCase();
    return L;
  });
  var byId = {}; locs.forEach(function (L) { byId[L.id] = L; });

  var GROUPS = [
    ["program", "Food program sites"],
    ["rmp-near", "CalFresh restaurants near campus"],
    ["rmp-far", "CalFresh restaurants elsewhere in the county"]
  ];
  var OPTS = [
    ["walk10", "A line within a 10-min walk"],
    ["upass", "A free or U-Pass line nearby"],
    ["saturday", "Saturday service"],
    ["trolley", "Trolley nearby"]
  ];
  var state = { q: "", groups: new Set(["program", "rmp-near"]), opts: new Set(), shown: PAGE };

  function chipGroup(el, items, set) {
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.textContent = it[1];
      b.dataset.key = it[0];
      b.setAttribute("aria-pressed", String(set.has(it[0])));
      b.addEventListener("click", function () {
        if (set.has(it[0])) set.delete(it[0]); else set.add(it[0]);
        b.setAttribute("aria-pressed", String(set.has(it[0])));
        state.shown = PAGE;
        render(true);
      });
      el.appendChild(b);
    });
  }
  chipGroup(document.getElementById("kind"), GROUPS, state.groups);
  chipGroup(document.getElementById("opts"), OPTS, state.opts);
  function syncChips() {
    document.querySelectorAll("#kind .chip").forEach(function (b) { b.setAttribute("aria-pressed", String(state.groups.has(b.dataset.key))); });
    document.querySelectorAll("#opts .chip").forEach(function (b) { b.setAttribute("aria-pressed", String(state.opts.has(b.dataset.key))); });
  }

  function matches(L) {
    if (!state.groups.has(L.group)) return false;
    var lines = L.lines;
    if (state.opts.has("walk10") && !lines.some(function (x) { return x.walk <= 10; })) return false;
    if (state.opts.has("upass") && !lines.some(function (x) { return upassOk(T.routes[x.route]); })) return false;
    if (state.opts.has("saturday") && !lines.some(function (x) { return x.sa && x.sa.trips > 0; })) return false;
    if (state.opts.has("trolley") && !lines.some(function (x) { return T.routes[x.route].type === "Trolley"; })) return false;
    if (state.q && state.q.split(/\s+/).some(function (w) { return L.hay.indexOf(w) < 0; })) return false;
    return true;
  }

  // ---- cards ---------------------------------------------------------------
  function directions(L) {
    var dest = L.lat != null ? L.lat + "," + L.lon : L.address;
    return "https://www.google.com/maps/dir/?api=1&origin=" + encodeURIComponent("UC San Diego Central Campus Station") +
      "&destination=" + encodeURIComponent(dest) + "&travelmode=transit";
  }
  function card(L) {
    var tags = '<span class="tag provider">' + esc(L.kind === "program" ? (L.area === "campus" ? "On campus" : "Off campus") : "CalFresh restaurant (RMP)") + "</span>";
    L.programs.forEach(function (p) { if (L.kind === "program") tags += '<span class="tag">' + esc(p) + "</span>"; });
    var body;
    if (L.lat == null) {
      body = '<p class="gt-none muted">' + (L.kind === "program"
        ? "This building isn't on the map yet, so there are no transit details. Use the trip planner link below."
        : "We couldn't place this address on the map, so there are no transit details. Use the trip planner link below.") + "</p>";
    } else if (!L.lines.length) {
      var f = L.nearest_far;
      body = '<p class="gt-none">No bus, Trolley or shuttle stop within about a 10-minute walk.' +
        (f ? " The closest is <strong>" + esc(T.stops[f.stop].name) + "</strong>, about a " + f.walk + "-minute walk." : " No stop within 3 km.") + "</p>";
    } else {
      body = '<table class="gt-lines"><thead><tr><th>Line</th><th>Nearest stop</th><th class="hide-sm">Weekdays</th><th class="hide-sm">Saturdays</th><th>Fare</th></tr></thead><tbody>' +
        L.lines.map(function (x) {
          var r = T.routes[x.route];
          return "<tr><td>" + badge(r) + '<span class="gt-sub">' + esc(routeName(r)) + "</span></td>" +
            "<td>" + esc(T.stops[x.stop].name) + '<span class="gt-sub">~' + x.walk + " min walk</span></td>" +
            '<td class="hide-sm">' + service(x.wk) + "</td>" +
            '<td class="hide-sm">' + service(x.sa) + "</td>" +
            "<td>" + fareCell(r) + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    var progLink = L.kind === "rmp" ? "programs.html#rmp" : "programs.html";
    return '<article class="card" id="loc-' + esc(L.id) + '" tabindex="-1">' +
      '<div class="card-top"><h3>' + esc(L.name) + "</h3></div>" +
      '<p class="muted" style="margin:.15rem 0 .2rem">' + esc(L.address) + "</p>" +
      '<div class="tags">' + tags + "</div>" + body +
      '<div class="gt-actions">' +
      (L.lat != null && map ? '<button type="button" class="linkbtn" data-show="' + esc(L.id) + '">Show on map</button>' : "") +
      '<a href="' + directions(L) + '" target="_blank" rel="noopener">Transit directions from campus</a>' +
      '<a href="' + progLink + '">Program details</a>' +
      "</div></article>";
  }

  // ---- map -------------------------------------------------------------------
  // Color-blind-safe marker colors (Okabe-Ito orange here, blue for program squares in getting-there.css).
  // Shape differs too: squares for programs, circles for restaurants.
  var RMP_COLOR = "#E69F00";
  // Respect the "reduce motion" system setting when scrolling to a place.
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var scrollBehavior = reduceMotion ? "auto" : "smooth";

  var map = null, markerLayer, lineLayer, stopLayer, markers = {};
  if (window.L && L.map) {
    try {
      map = L.map("map", { scrollWheelZoom: false }).setView([32.8801, -117.234], 13);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(map);
      lineLayer = L.layerGroup().addTo(map);
      stopLayer = L.layerGroup();
      markerLayer = L.layerGroup().addTo(map);
      map.on("zoomend", function () {
        if (map.getZoom() >= 15) stopLayer.addTo(map); else map.removeLayer(stopLayer);
      });
      map.on("focus", function () { map.scrollWheelZoom.enable(); });
      map.on("blur", function () { map.scrollWheelZoom.disable(); });
    } catch (e) { map = null; }
  }
  if (!map) {
    document.getElementById("map").hidden = true;
    document.getElementById("map-fallback").hidden = false;
  } else {
    document.getElementById("legend").innerHTML =
      '<span><i class="gt-dot program" aria-hidden="true"></i>Food program site (blue square)</span>' +
      '<span><i class="gt-dot rmp" aria-hidden="true"></i>CalFresh restaurant (orange circle)</span>' +
      '<span><i class="gt-dot stop" aria-hidden="true"></i>Transit stop (zoom in)</span>' +
      "<span>Colored lines: bus, Trolley and shuttle routes that serve the places shown. Hover a line to see its name.</span>";
  }

  function popup(L) {
    var lines = L.lines.slice(0, 10).map(function (x) { return badge(T.routes[x.route]); }).join("");
    return "<h4>" + esc(L.name) + "</h4>" +
      (L.lines.length ? '<div class="gt-pop-lines">' + lines + "</div>" +
        '<div class="muted">Closest stop ~' + L.lines[0].walk + " min walk</div>"
        : '<div class="muted">No stop within ~10 min walk</div>') +
      '<a href="#loc-' + esc(L.id) + '" data-goto="' + esc(L.id) + '">See lines and fares ↓</a>';
  }

  function drawMap(shown, fit) {
    if (!map) return;
    markerLayer.clearLayers(); lineLayer.clearLayers(); stopLayer.clearLayers(); markers = {};
    var routes = {}, stops = {}, pts = [];
    shown.forEach(function (L) {
      if (L.lat == null) return;
      var m;
      if (L.kind === "program") {
        // Program sites: a larger blue square, so they differ from restaurants by shape, not only color.
        m = window.L.marker([L.lat, L.lon], {
          icon: window.L.divIcon({ className: "gt-marker-program", iconSize: [16, 16], iconAnchor: [8, 8], popupAnchor: [0, -8] }),
          title: L.name,
          alt: "Food program site: " + L.name,
          zIndexOffset: 1000
        });
      } else {
        m = window.L.circleMarker([L.lat, L.lon], {
          radius: 6,
          weight: 2,
          color: "#fff",
          fillColor: RMP_COLOR,
          fillOpacity: 0.95
        });
      }
      m.bindPopup(popup(L)).addTo(markerLayer);
      markers[L.id] = m;
      pts.push([L.lat, L.lon]);
      L.lines.forEach(function (x) { routes[x.route] = 1; });
      L.stops.forEach(function (s) { stops[s.stop] = 1; });
    });
    Object.keys(routes).forEach(function (rid) {
      var r = T.routes[rid];
      if (!r.shape) return;
      r.shape.forEach(function (seg) {
        window.L.polyline(seg, { color: routeColor(r), weight: r.type === "Trolley" ? 5 : 3, opacity: 0.7 })
          .bindTooltip(routeLabel(r) + " · " + (r.short === "Blue" ? "UC San Diego Blue Line" : r.long), { sticky: true })
          .addTo(lineLayer);
      });
    });
    Object.keys(stops).forEach(function (sid) {
      var s = T.stops[sid];
      window.L.circleMarker([s.lat, s.lon], { radius: 4, weight: 2, color: "#555", fillColor: "#fff", fillOpacity: 1 })
        .bindTooltip(s.name).addTo(stopLayer);
    });
    if (fit && pts.length) map.fitBounds(pts, { padding: [24, 24], maxZoom: 15 });
  }

  // ---- render ----------------------------------------------------------------
  function render(fit) {
    var shown = locs.filter(matches);
    var page = shown.slice(0, state.shown);
    list.innerHTML = page.length ? page.map(card).join("")
      : '<div class="empty">No places match these filters. Try turning one off.</div>';
    var more = document.getElementById("more");
    more.hidden = shown.length <= state.shown;
    more.textContent = "Show more (" + (shown.length - state.shown) + " left)";
    var filtered = state.q || state.opts.size || !(state.groups.size === 2 && state.groups.has("program") && state.groups.has("rmp-near"));
    document.getElementById("count").textContent = "Showing " + shown.length + " of " + locs.length + " places";
    document.getElementById("clear").hidden = !filtered;
    drawMap(shown, fit);
  }

  function focusLoc(id, openPopup) {
    var L = byId[id];
    if (!L) return;
    if (!state.groups.has(L.group) || !matches(L)) {
      state.groups.add(L.group); state.q = ""; state.opts.clear();
      document.getElementById("q").value = "";
      syncChips();
    }
    var shown = locs.filter(matches);
    var idx = shown.indexOf(L);
    if (idx >= state.shown) state.shown = idx + 1;
    render(false);
    if (openPopup && map && markers[id]) {
      map.setView([L.lat, L.lon], Math.max(map.getZoom(), 16));
      markers[id].openPopup();
      document.getElementById("map").scrollIntoView({ behavior: scrollBehavior, block: "center" });
    } else {
      var el = document.getElementById("loc-" + id);
      if (el) {
        el.scrollIntoView({ behavior: scrollBehavior, block: "start" });
        el.focus({ preventScroll: true });
        el.classList.add("flash");
        setTimeout(function () { el.classList.remove("flash"); }, 1600);
      }
    }
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-show],[data-goto]");
    if (!t) return;
    e.preventDefault();
    if (t.dataset.show) focusLoc(t.dataset.show, true);
    else { if (map) map.closePopup(); focusLoc(t.dataset.goto, false); }
  });
  document.getElementById("more").addEventListener("click", function () { state.shown += PAGE; render(false); });
  var timer;
  document.getElementById("q").addEventListener("input", function (e) {
    clearTimeout(timer);
    timer = setTimeout(function () { state.q = e.target.value.trim().toLowerCase(); state.shown = PAGE; render(true); }, 150);
  });
  document.getElementById("clear").addEventListener("click", function () {
    state.q = ""; state.opts.clear(); state.groups = new Set(["program", "rmp-near"]); state.shown = PAGE;
    document.getElementById("q").value = "";
    syncChips(); render(true);
  });

  // ---- method / sources ------------------------------------------------------
  (function method() {
    var w = T.walk;
    var feeds = T.feeds.map(function (f) {
      return "<li><strong>" + esc(f.agency) + "</strong> GTFS schedule (" + esc(f.file) + "), " +
        "trips counted on " + esc(fmtDate(f.sample_weekday)) + " and " + esc(fmtDate(f.sample_saturday)) + "</li>";
    }).join("");
    var hasNctd = T.feeds.some(function (f) { return /north county|nctd/i.test(f.agency); });
    var nm = T.not_mapped;
    document.getElementById("method-text").innerHTML =
      "<p><strong>Nearby stops.</strong> For each place we list every line that stops within " + w.radius_m +
      " m in a straight line (about a 10-minute walk), and for each line, the closest stop. Walk times are estimates: " +
      "straight-line distance × " + w.detour + " for streets, at " + w.m_per_min + " m per minute. Hills, stairs and crossings can make them longer.</p>" +
      "<p><strong>How often.</strong> “Trips” is how many times the line leaves that stop (usually one direction of travel) on a typical Wednesday or Saturday " +
      "in the published schedule, with the first and last departure. Holidays and finals week can differ. Check real-time arrivals before you go.</p>" +
      "<p><strong>Data used.</strong></p><ul>" + feeds +
      "<li>Restaurant and office coordinates: US Census Bureau batch geocoder. Campus building coordinates: entered by hand.</li>" +
      "<li>Fares: " + T.fares.sources.map(function (u) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(u.replace(/^https?:\/\/(www\.)?/, "")) + "</a>"; }).join(", ") +
      " (verified " + esc(T.fares.verified) + ")</li>" +
      "<li>Map tiles © OpenStreetMap contributors.</li></ul>" +
      (hasNctd ? "" : '<p class="note">North County Transit District (NCTD) lines are not included yet. The main one near campus is BREEZE 101, which runs along the coast from Oceanside to UTC Transit Center. See <a href="https://gonctd.com" target="_blank" rel="noopener">gonctd.com</a>.</p>') +
      (nm.programs.length ? '<p class="note">Not on the map yet (coordinates still needed): ' + esc(nm.programs.join("; ")) + ".</p>" : "") +
      (nm.rmp ? '<p class="muted">' + nm.rmp + " restaurant addresses couldn't be placed by the geocoder. They're still listed, without transit details.</p>" : "") +
      '<p class="muted">Data built ' + esc(T.built) + " by <code>scripts/build_transit.py</code>.</p>";
  })();

  // Links from the programs page: getting-there.html?q=wic  (&show=rmp adds all restaurants)
  try {
    var qs = new URLSearchParams(location.search);
    if (qs.get("q")) { state.q = qs.get("q").trim().toLowerCase(); document.getElementById("q").value = qs.get("q"); }
    if (qs.get("show") === "rmp") { state.groups = new Set(["rmp-near", "rmp-far"]); syncChips(); }
  } catch (e) { /* old browsers: ignore */ }
  render(true);
  // Deep links: getting-there.html#loc=<id> (ids are in data-for-web/transit.js)
  function fromHash() {
    var m = location.hash.match(/^#loc=([\w-]+)/);
    if (m) setTimeout(function () { focusLoc(m[1], false); }, 50);
  }
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();
