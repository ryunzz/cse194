/*
 * Week calendar for scheduled program hours (data: docs/data-for-web/schedule.js).
 *
 *   ProgramCalendar.mount(rootEl, { onOpenProgram: fn(programId), onWeekChange: fn(isoOrNull) })
 *   ProgramCalendar.render(visibleProgramIds, weekIso?)   // call whenever filters change
 *
 * Plain JS, no library, works from file://. Day columns list sessions in time
 * order; on narrow screens the columns stack into a day-by-day agenda (CSS).
 */
(function () {
  var S = window.SCHEDULE || { slots: [], anytime: [] };
  var DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  var DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var KIND = { apply: "Help applying", food: "Get food" };

  var root, opts, weekStart, visible = null, byId = {};
  S.slots.forEach(function (s) { byId[s.id] = s; });

  // ---------- date helpers (local time, no time zone math needed) ----------
  function iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parse(isoStr) { var p = isoStr.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function monday(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(x, -((x.getDay() + 6) % 7)); }
  function fmtTime(t, withAmPm) {
    var h = +t.slice(0, 2), m = t.slice(3), ap = h >= 12 ? "pm" : "am", h12 = h % 12 || 12;
    return h12 + (m !== "00" ? ":" + m : "") + (withAmPm ? " " + ap : "");
  }
  function fmtRange(s, e) {
    var same = (+s.slice(0, 2) >= 12) === (+e.slice(0, 2) >= 12);
    return fmtTime(s, !same) + "–" + fmtTime(e, true);
  }
  function weekLabel(ws) {
    var we = addDays(ws, 6);
    return MONTHS[ws.getMonth()] + " " + ws.getDate() + " – " +
      (we.getMonth() !== ws.getMonth() ? MONTHS[we.getMonth()] + " " : "") + we.getDate() + ", " + we.getFullYear();
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function linkify(s) {
    return esc(s).replace(/(https?:\/\/[^\s,;)]+[^\s,;).])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }
  function place(s) {
    if (s.mode === "virtual") return "Virtual";
    var parts = s.location.split(",").map(function (x) { return x.trim(); });
    // "WIC Linda Vista (Scripps), 6973 Linda Vista Rd" -> show the street, the name repeats the title
    if (parts.length > 1 && parts[0].split(" ")[0] === s.short.split(" ")[0]) return parts[1];
    if (/^Feeding San Diego/.test(parts[0]) && parts[1]) return parts[1];
    return parts[0];
  }

  // ---------- which sessions fall on a given date ----------
  function sessionsOn(d) {
    var dIso = iso(d), code = DAY_CODES[(d.getDay() + 6) % 7], nth = Math.floor((d.getDate() - 1) / 7) + 1;
    return S.slots.filter(function (s) {
      if (visible && !visible.has(s.program_id)) return false;
      if (s.dates.length) return s.dates.indexOf(dIso) >= 0;
      if (dIso < s.start_date || dIso > s.end_date) return false;
      if (s.days.indexOf(code) < 0) return false;
      return !s.nth.length || s.nth.indexOf(nth) >= 0;
    }).map(function (s) {
      return { slot: s, date: d, iso: dIso, maybeClosed: s.maybe_closed.indexOf(dIso) >= 0 };
    }).sort(function (a, b) {
      function key(x) { return x.slot.start || (x.slot.when === "morning" ? "08:59" : "23:59"); }
      return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
    });
  }

  // ---------- render ----------
  function chip(o) {
    var s = o.slot;
    var time = s.start ? fmtRange(s.start, s.end) : (s.when.charAt(0).toUpperCase() + s.when.slice(1)) + " · time not published";
    return '<button type="button" class="session kind-' + s.kind + (s.mode === "virtual" ? " is-virtual" : "") +
      (o.maybeClosed ? " maybe-closed" : "") + (s.start ? "" : " untimed") + '" data-slot="' + esc(s.id) + '" data-date="' + o.iso + '">' +
      // The session type is written out (not only shown by color) so it reads with any kind of color vision.
      '<span class="session-kind">' + esc(KIND[s.kind] || "") + "</span>" +
      '<span class="session-time">' + esc(time) + "</span>" +
      '<span class="session-title">' + esc(s.title) + "</span>" +
      '<span class="session-place">' + esc(place(s)) + "</span>" +
      (o.maybeClosed ? '<span class="session-flag">May be closed (unconfirmed)</span>' : "") +
      "</button>";
  }

  function draw() {
    var today = iso(new Date());
    var days = [], total = 0;
    for (var i = 0; i < 7; i++) {
      var d = addDays(weekStart, i), list = sessionsOn(d);
      total += list.length;
      days.push({ d: d, list: list });
    }
    // Hide Sunday when it's empty (nothing in the data meets on Sundays).
    if (!days[6].list.length) days.pop();

    var board = days.map(function (x) {
      var isToday = iso(x.d) === today;
      return '<section class="day' + (isToday ? " is-today" : "") + (x.list.length ? "" : " is-empty") + '" aria-label="' +
        DAY_NAMES[(x.d.getDay() + 6) % 7] + " " + MONTHS[x.d.getMonth()] + " " + x.d.getDate() + '">' +
        '<h3 class="day-head"><span class="day-name">' + DAY_NAMES[(x.d.getDay() + 6) % 7] + '</span> <span class="day-date">' +
        MONTHS[x.d.getMonth()] + " " + x.d.getDate() + "</span>" + (isToday ? ' <span class="today-pill">Today</span>' : "") +
        '<span class="day-count">' + (x.list.length ? x.list.length + (x.list.length === 1 ? " session" : " sessions") : "") + "</span></h3>" +
        (x.list.length ? x.list.map(chip).join("") : '<p class="day-none">Nothing scheduled</p>') +
        "</section>";
    }).join("");

    root.querySelector(".cal-week-label").textContent = weekLabel(weekStart);
    root.querySelector(".cal-board").style.setProperty("--cols", days.length);
    root.querySelector(".cal-board").innerHTML = total ? board :
      '<div class="empty">Nothing scheduled this week for the programs shown. The hours we have cover Fall 2026 ' +
      "(through Dec 12). Try another week, or clear filters.</div>";
    root.querySelector(".cal-this-week").disabled = iso(weekStart) === iso(monday(new Date()));

    // Programs with no set hours (still filtered).
    var any = S.anytime.filter(function (a) { return !visible || visible.has(a.program_id); });
    root.querySelector(".cal-anytime").hidden = !any.length;
    root.querySelector(".cal-anytime-list").innerHTML = any.map(function (a) {
      var prog = (window.PROGRAMS || []).filter(function (p) { return p.id === a.program_id; })[0];
      return '<button type="button" class="chip anytime" data-program="' + esc(a.program_id) + '"' +
        (a.note ? ' title="' + esc(a.note) + '"' : "") + ">" + esc(prog ? prog.name : a.program) + "</button>";
    }).join("");
  }

  function openDetails(slotId, dIso) {
    var s = byId[slotId], d = parse(dIso), dlg = root.querySelector(".cal-dialog");
    var prog = (window.PROGRAMS || []).filter(function (p) { return p.id === s.program_id; })[0] || {};
    var when = DAY_NAMES[(d.getDay() + 6) % 7] + ", " + MONTHS[d.getMonth()] + " " + d.getDate() + " · " +
      (s.start ? fmtRange(s.start, s.end) : s.when + ", exact time not published");
    dlg.querySelector(".dlg-body").innerHTML =
      '<p class="dlg-kind"><span class="swatch kind-' + s.kind + '"></span>' + KIND[s.kind] + "</p>" +
      "<h3>" + esc(s.title) + "</h3>" +
      '<p class="dlg-when">' + esc(when) + "</p>" +
      (s.maybe_closed.indexOf(dIso) >= 0 ? '<p class="note">This date may be a holiday closure. The program hasn\'t confirmed it, so check before you go.</p>' : "") +
      '<div class="field"><h4>Where</h4><p>' + esc(s.mode === "virtual" ? "Virtual (link from the program)" : s.location) + "</p></div>" +
      (s.note ? '<div class="field"><h4>Good to know</h4><p>' + linkify(s.note) + "</p></div>" : "") +
      (prog.how_to_apply ? '<div class="field"><h4>How to apply</h4><p>' + linkify(prog.how_to_apply) + "</p></div>" : "") +
      '<p class="verified">Part of: ' + esc(s.program) + " · hours verified " + esc(S.verified) + "</p>";
    dlg.querySelector(".dlg-program").dataset.program = s.program_id;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }

  function subscribeLinks() {
    var box = root.querySelector(".cal-subscribe");
    var rel = "calendar/food-programs.ics";
    var base = location.href.split(/[?#]/)[0].replace(/[^/]*$/, "");
    var abs = base + rel;
    var live = /^https:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname);
    var webcal = abs.replace(/^https?:/, "webcal:");
    box.querySelector(".sub-download").href = rel;
    var g = box.querySelector(".sub-google"), a = box.querySelector(".sub-apple"), u = box.querySelector(".sub-url");
    if (live) {
      g.href = "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal);
      a.href = webcal;
      u.value = abs;
    } else {
      [g, a].forEach(function (x) { x.removeAttribute("href"); x.setAttribute("aria-disabled", "true"); });
      u.value = "";
      u.placeholder = "https://your-site.vercel.app/calendar/food-programs.ics";
      box.querySelector(".sub-local").hidden = false;
    }
    box.querySelector(".sub-copy").addEventListener("click", function () {
      u.select();
      try {
        if (navigator.clipboard && live) navigator.clipboard.writeText(abs); else document.execCommand("copy");
        this.textContent = "Copied";
      } catch (e) { /* the text is selected, so the user can copy it by hand */ }
    });
  }

  window.ProgramCalendar = {
    mount: function (el, options) {
      root = el; opts = options || {};
      weekStart = monday(new Date());
      root.querySelector(".cal-prev").addEventListener("click", function () { weekStart = addDays(weekStart, -7); changed(); });
      root.querySelector(".cal-next").addEventListener("click", function () { weekStart = addDays(weekStart, 7); changed(); });
      root.querySelector(".cal-this-week").addEventListener("click", function () { weekStart = monday(new Date()); changed(); });
      root.addEventListener("click", function (e) {
        var b = e.target.closest(".session");
        if (b) return openDetails(b.dataset.slot, b.dataset.date);
        var p = e.target.closest("[data-program]");
        if (p && opts.onOpenProgram) {
          var dlg = root.querySelector(".cal-dialog");
          if (dlg.open) dlg.close ? dlg.close() : dlg.removeAttribute("open");
          opts.onOpenProgram(p.dataset.program);
        }
      });
      root.querySelector(".dlg-close").addEventListener("click", function () {
        var dlg = root.querySelector(".cal-dialog"); dlg.close ? dlg.close() : dlg.removeAttribute("open");
      });
      subscribeLinks();
      function changed() {
        draw();
        if (opts.onWeekChange) opts.onWeekChange(iso(weekStart) === iso(monday(new Date())) ? null : iso(weekStart));
      }
    },
    render: function (visibleIds, weekIso) {
      visible = visibleIds ? new Set(visibleIds) : null;
      if (weekIso && /^\d{4}-\d{2}-\d{2}$/.test(weekIso)) weekStart = monday(parse(weekIso));
      draw();
    }
  };
})();
