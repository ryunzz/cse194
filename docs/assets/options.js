/*
 * Find my options (options.html).
 * Reads window.PROGRAMS (food programs), window.SCHEDULE (dated events) and
 * window.RESOURCES (housing, money, clothing, 211), all built by
 * scripts/build_data.py. Edit the data there, not here.
 *
 * Privacy: choices live only in this page's memory. Nothing is saved,
 * sent, or written to the URL.
 */
(function () {
  var GROUPS = {
    need:   [["food", "Food"], ["housing", "Housing"], ["money", "Money for bills"], ["clothing", "Clothing"]],
    status: [["undergrad", "Undergrad"], ["grad", "Grad / professional"]],
    res:    [["citizen", "Citizen or permanent resident"], ["international", "International (F-1, J-1)"], ["undocumented", "Undocumented / AB540"]],
    sit:    [["parent", "Parent or pregnant"], ["mealplan", "On a dining plan"], ["atrisk", "Might lose my housing"], ["unhoused", "Unhoused"], ["senior", "60+ or disability"]],
    when:   [["today", "Today"], ["week", "This week"], ["ongoing", "Ongoing"]],
    access: [["relay", "Relay / TTY"], ["virtual", "Virtual option"], ["lang", "Other languages"]]
  };
  var SINGLE = { status: true, res: true };   // pick one: these can't both be true
  var LABEL = { special: "60+, disability, or unhoused", everyone: "Everyone" };
  Object.keys(GROUPS).forEach(function (g) { GROUPS[g].forEach(function (it) { LABEL[it[0]] = it[1]; }); });
  var ACCESS_LABEL = { relay: "Relay / TTY", virtual: "Virtual option", lang: "200+ languages" };
  var STEPS = [
    ["today", "Today", "Walk in, call, or use it right away."],
    ["week", "This week", "Apply or book. Most reply within days."],
    ["ongoing", "Ongoing", "Recurring help once you're set up."]
  ];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function any(list, set) { return (list || []).some(function (x) { return set.has(x); }); }
  function labels(list) { return list.map(function (x) { return LABEL[x] || x; }); }

  // ---- Next dated event (e.g. monthly distributions) from schedule.js ----
  function clock(t) {            // "14:30" -> {h:"2:30", ap:"pm"}
    var p = t.split(":"), h = +p[0], m = p[1];
    return { h: ((h + 11) % 12 + 1) + (m === "00" ? "" : ":" + m), ap: h < 12 ? "am" : "pm" };
  }
  function range(s, e) {
    var a = clock(s), b = clock(e);
    return a.ap === b.ap ? a.h + "–" + b.h + b.ap : a.h + a.ap + "–" + b.h + b.ap;
  }
  function nextDate(programId, today) {
    var slots = ((window.SCHEDULE || {}).slots || []).filter(function (s) { return s.program_id === programId && s.dates.length; });
    var best = null;
    slots.forEach(function (s) {
      s.dates.forEach(function (d) {
        if (d >= today && (!best || d < best.d)) best = { d: d, s: s };
      });
    });
    if (!best) return "No upcoming dates posted yet.";
    var dt = new Date(best.d + "T12:00:00");
    var day = dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    return "Next: " + day + (best.s.start ? ", " + range(best.s.start, best.s.end) : "") + ".";
  }
  function isoToday() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // ---- One list of everything, same shape for programs and resources ----
  function items(today) {
    var progs = (window.PROGRAMS || []).filter(function (p) { return p.options; }).map(function (p) {
      var o = p.options;
      return { id: p.id, name: p.name, hardship: p.food_insecure_flag, mentions: p.mentions || [],
               href: "programs.html?view=cards#" + p.id, linkText: "Full details", verified: p.verified,
               o: o, gist: o.gist.replace("{next}", nextDate(p.id, today)) };
    });
    var res = (window.RESOURCES || []).map(function (r) {
      return { id: r.id, name: r.name, hardship: r.food_insecure_flag, mentions: [],
               href: r.link, external: true, linkText: "Official page", verified: r.verified,
               o: r.options, gist: r.options.gist };
    });
    return progs.concat(res).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
  }

  // ---- Matching. Pure: same inputs, same output (tested in scripts). ----
  function classify(it, profile) {
    if (any(it.o.excludes, profile)) return "no";
    if (it.o.requires.length && !any(it.o.requires, profile)) return "check";
    return "fit";
  }
  function why(it, profile, kind, needs) {
    var bits = [];
    if (kind === "no") bits.push("Program rules exclude: " + labels(it.o.excludes.filter(function (x) { return profile.has(x); })).join(", "));
    else if (kind === "check") bits.push("Only for: " + labels(it.o.requires).join(" or "));
    else if (it.o.open_to === "everyone") bits.push("Open to everyone");
    else if (it.o.open_to === "students") bits.push("Open to enrolled UCSD students");
    else {
      var named = it.o.requires.concat(it.mentions).filter(function (x, i, a) { return x !== "everyone" && a.indexOf(x) === i; });
      var hits = named.filter(function (x) { return profile.has(x); });
      if (named.length) bits.push("Mentions: " + labels(hits.length ? hits : named).join(", "));
    }
    var n = it.o.needs.filter(function (x) { return needs.has(x); });
    if (n.length) bits.push("Covers " + labels(n).join(", ").toLowerCase());
    return bits.join(" · ");
  }
  function plan(all, state) {
    var profile = new Set([].concat(Array.from(state.status), Array.from(state.res), Array.from(state.sit)));
    var pool = all.filter(function (it) { return !state.need.size || any(it.o.needs, state.need); });
    var out = { profile: profile, fit: [], check: [], no: [] };
    pool.forEach(function (it) { out[classify(it, profile)].push(it); });
    // Access matches first; otherwise keep the data's alphabetical order (no ranking).
    out.fit.sort(function (a, b) { return (any(b.o.access, state.access) ? 1 : 0) - (any(a.o.access, state.access) ? 1 : 0); });
    out.steps = STEPS.filter(function (s) { return !state.when.size || state.when.has(s[0]); }).map(function (s) {
      return { key: s[0], title: s[1], sub: s[2], items: out.fit.filter(function (it) { return it.o.when === s[0]; }) };
    });
    return out;
  }

  // ---- Rendering ----
  function row(it, p, kind, state) {
    var tags = [];
    // Who it's open to is in the "why" line, so it isn't repeated as a tag.
    if (it.hardship) tags.push('<span class="tag hardship">Meant for students facing hardship</span>');
    it.o.access.forEach(function (a) {
      tags.push('<span class="tag access' + (state.access.has(a) ? " hit" : "") + '">' + esc(ACCESS_LABEL[a] || a) + "</span>");
    });
    if (it.external && !it.verified) tags.push('<span class="tag unverified">Not yet verified</span>');
    var cav = Object.keys(it.o.caveats).filter(function (k) { return p.profile.has(k); })
      .map(function (k) { return '<p class="note caveat">' + esc(it.o.caveats[k]) + "</p>"; }).join("");
    return '<li class="opt' + (kind === "fit" ? "" : " dim") + '">' +
      "<div><h3>" + esc(it.name) + '</h3><p class="gist">' + esc(it.gist) + "</p></div>" +
      '<a class="more" href="' + esc(it.href) + '"' + (it.external ? ' target="_blank" rel="noopener"' : "") + ">" + esc(it.linkText) + " →</a>" +
      '<div class="tags">' + tags.join("") + "</div>" + cav +
      '<p class="why">' + esc(why(it, p.profile, kind, state.need)) + "</p></li>";
  }

  function mount() {
    var $ = function (id) { return document.getElementById(id); };
    if (!$("plan")) return;
    var state = {};
    Object.keys(GROUPS).forEach(function (g) { state[g] = new Set(); });
    var all = items(isoToday());
    var last = null;

    Object.keys(GROUPS).forEach(function (g) {
      $(g).innerHTML = GROUPS[g].map(function (it) {
        return '<button type="button" class="chip" aria-pressed="false" data-g="' + g + '" data-k="' + it[0] + '">' + esc(it[1]) + "</button>";
      }).join("");
    });
    document.querySelector(".controls").addEventListener("click", function (e) {
      var b = e.target.closest(".chip"); if (!b) return;
      var g = b.dataset.g, k = b.dataset.k, set = state[g], on = !set.has(k);
      if (SINGLE[g]) set.clear();
      if (on) set.add(k); else set.delete(k);
      $(g).querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", String(set.has(c.dataset.k))); });
      render();
    });

    function render() {
      var p = plan(all, state);
      last = p;
      var shown = 0;
      $("plan").innerHTML = p.steps.map(function (s) {
        shown += s.items.length;
        return '<section class="step ' + s.key + '" aria-labelledby="h-' + s.key + '">' +
          '<div class="step-head"><h2 id="h-' + s.key + '">' + s.title + '</h2><span class="step-count">' +
          s.items.length + " option" + (s.items.length === 1 ? "" : "s") + "</span><p>" + s.sub + "</p></div>" +
          (s.items.length
            ? '<ul class="opts">' + s.items.map(function (it) { return row(it, p, "fit", state); }).join("") + "</ul>"
            : '<p class="empty">Nothing here for what you picked. Try clearing a filter.</p>') +
          "</section>";
      }).join("");
      $("check-box").hidden = !p.check.length;
      $("check-sum").textContent = "Only for certain students (" + p.check.length + ")";
      $("check-list").innerHTML = p.check.map(function (it) { return row(it, p, "check", state); }).join("");
      $("no-box").hidden = !p.no.length;
      $("no-sum").textContent = "Not open to you by the program's own rules (" + p.no.length + ")";
      $("no-list").innerHTML = p.no.map(function (it) { return row(it, p, "no", state); }).join("");
      $("access-box").hidden = !state.access.size;
      var picked = Object.keys(state).some(function (g) { return state[g].size; });
      $("summary").textContent = picked
        ? shown + " option" + (shown === 1 ? "" : "s") + " in your plan"
        : shown + " options open to most students" + (p.check.length ? ", plus " + p.check.length + " for specific groups below" : "") + ". Pick what applies to sort them into your plan.";
      $("copy-msg").textContent = "";
    }

    $("clear-all").addEventListener("click", function () {
      Object.keys(state).forEach(function (g) { state[g].clear(); });
      document.querySelectorAll(".controls .chip").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
      render();
    });
    $("copy").addEventListener("click", function () {
      var lines = ["My Full Plate options"];
      last.steps.forEach(function (s) {
        if (!s.items.length) return;
        lines.push("", s.title.toUpperCase());
        s.items.forEach(function (it) { lines.push("- " + it.name + ": " + it.gist, "  " + new URL(it.href, location.href).href); });
      });
      lines.push("", "Full Plate doesn't decide eligibility. Confirm with each program before you rely on it.");
      var msg = $("copy-msg");
      try {
        navigator.clipboard.writeText(lines.join("\n")).then(
          function () { msg.textContent = "Copied. Paste it into your notes."; },
          function () { msg.textContent = "Couldn't copy here. Select the text and copy it instead."; });
      } catch (err) { msg.textContent = "Couldn't copy here. Select the text and copy it instead."; }
    });

    render();
  }

  window.FindOptions = { items: items, plan: plan, classify: classify, why: why, nextDate: nextDate, GROUPS: GROUPS };
  mount();
})();
