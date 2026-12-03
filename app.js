/* University Picker — vanilla JS, no dependencies. */
(function () {
  "use strict";

  var SCHOOLS = Array.isArray(window.SCHOOLS) ? window.SCHOOLS.filter(function (s) { return s && s.id; }) : [];
  var BY_ID = {};
  SCHOOLS.forEach(function (s) { BY_ID[s.id] = s; });
  var STR = window.I18N || { zh: {}, en: {} };

  var USD_TO_RMB = 7.2;
  var MAX_COMPARE = 4;
  var STORE_KEY = "unipicker.v1";
  var FLAGS = { US: "🇺🇸", UK: "🇬🇧", HK: "🇭🇰", CA: "🇨🇦", SG: "🇸🇬" };
  var ROUNDS = ["ea", "ed", "ed2", "rd"];

  /* ---------- Fit rules: edit here ---------- */
  // Applicant profile: top-of-class GPA, no SAT, TOEFL 5.5 on new 1–6 scale.
  var FIT_RULES = {
    reachBelow: 0.15,     // acceptance_rate < 0.15 → Reach
    likelyAbove: 0.45,    // acceptance_rate > 0.45 → Likely; otherwise Target
    unknownTag: "Target?",
    topRankReach: 30,     // no acceptance rate + US News or QS rank <= 30 → Reach
    englishToeflHint: 105 // english.toefl_min > this → "check English req"
  };
  function fitFor(s) {
    var r = s ? s.acceptance_rate : null;
    var tag;
    if (typeof r !== "number" || isNaN(r)) {
      // No published rate: very highly ranked schools are Reach for everyone; otherwise unknown
      var top = (s && typeof s.us_news_rank === "number" && s.us_news_rank <= FIT_RULES.topRankReach) ||
                (s && typeof s.qs_world_rank === "number" && s.qs_world_rank <= FIT_RULES.topRankReach);
      tag = top ? "Reach" : FIT_RULES.unknownTag;
    }
    else if (r < FIT_RULES.reachBelow) tag = "Reach";
    else if (r > FIT_RULES.likelyAbove) tag = "Likely";
    else tag = "Target";
    var toefl = s && s.english ? s.english.toefl_min : null;
    return {
      tag: tag,                           // "Reach" | "Target" | "Likely" | "Target?"
      group: tag === "Target?" ? "Target" : tag,
      satRequired: !!s && s.test_policy === "test-required",
      checkEnglish: typeof toefl === "number" && toefl > FIT_RULES.englishToeflHint,
      // UK-style entry: Chinese high-school diploma usually not accepted for direct first-year entry
      foundation: !!s && /foundation|A-level|gaokao/i.test(s.cs_note || "") && s.country === "UK",
      // HK: mainland Chinese-curriculum students usually apply through the school's gaokao admission scheme
      gaokaoRoute: !!s && s.country === "HK" && /gaokao/i.test(s.cs_note || "")
    };
  }

  /* ---------- Storage ---------- */
  function load() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) || {} : {};
    } catch (e) { return {}; }
  }
  var saved = load();
  var state = {
    lang: saved.lang === "en" ? "en" : "zh",
    stars: Array.isArray(saved.stars) ? saved.stars.filter(function (id) { return BY_ID[id]; }) : [],
    notes: saved.notes && typeof saved.notes === "object" ? saved.notes : {},
    compare: Array.isArray(saved.compare) ? saved.compare.filter(function (id) { return BY_ID[id]; }).slice(0, MAX_COMPARE) : [],
    name: typeof saved.name === "string" ? saved.name : "",
    nameAsked: !!saved.nameAsked,
    view: "browse",
    drawerId: null,
    shared: null,
    filters: { q: "", countries: [], fit: "", maxCost: null, test: "", cs: false, aid: false, open: false },
    sort: "rank"
  };
  function persist() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({
        lang: state.lang, stars: state.stars, notes: state.notes, compare: state.compare,
        name: state.name, nameAsked: state.nameAsked
      }));
    } catch (e) { /* storage unavailable (private mode): keep working in memory */ }
  }

  /* ---------- Helpers ---------- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  function t(key, vars) {
    var table = STR[state.lang] || {};
    var s = table[key];
    if (s == null) s = (STR.en && STR.en[key]) != null ? STR.en[key] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return s;
  }
  function esc(v) {
    return String(v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var DASH = "—";
  function show(v) { return v == null || v === "" ? DASH : esc(v); }
  function isNum(v) { return typeof v === "number" && !isNaN(v); }
  function pct(v) {
    if (!isNum(v)) return DASH;
    var p = v * 100;
    return (p < 10 ? p.toFixed(1).replace(/\.0$/, "") : Math.round(p)) + "%";
  }
  function intFmt(v) { return isNum(v) ? Math.round(v).toLocaleString(state.lang === "zh" ? "zh-CN" : "en-US") : DASH; }
  function rmbOf(s) { return s && s.cost && isNum(s.cost.total_usd) ? s.cost.total_usd * USD_TO_RMB : null; }
  function costParts(rmb) {
    if (!isNum(rmb)) return null;
    if (state.lang === "zh") {
      var w = rmb / 10000;
      return { num: "¥" + (w < 10 ? w.toFixed(1).replace(/\.0$/, "") : Math.round(w)), unit: "万/年" };
    }
    return { num: "¥" + Math.round(rmb / 1000) + "k", unit: "/yr" };
  }
  function costText(rmb) { var p = costParts(rmb); return p ? p.num + p.unit : DASH; }
  function costHtml(rmb) {
    var p = costParts(rmb);
    return p ? esc(p.num) + '<span class="unit">' + esc(p.unit) + "</span>" : DASH;
  }
  function money(v, cur) { return isNum(v) ? esc((cur || "") + " " + intFmt(v)).trim() : DASH; }

  function todayMid() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function parseISO(iso) {
    if (typeof iso !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3]);
  }
  function daysUntil(iso) {
    var d = parseISO(iso);
    return d ? Math.round((d - todayMid()) / 86400000) : null;
  }
  function fmtDate(iso, withYear) {
    var d = parseISO(iso);
    if (!d) return DASH;
    if (state.lang === "zh") return (withYear ? d.getFullYear() + "年" : "") + (d.getMonth() + 1) + "月" + d.getDate() + "日";
    var opts = { month: "short", day: "numeric" };
    if (withYear) opts.year = "numeric";
    return d.toLocaleDateString("en-US", opts);
  }
  function daysLabel(n) {
    if (n == null) return "";
    if (n < 0) return t("passed");
    if (n === 0) return t("today");
    return t("days_left", { n: n });
  }
  function roundsOf(s) {
    var d = (s && s.deadlines) || {};
    var out = [];
    ROUNDS.forEach(function (r) { if (parseISO(d[r])) out.push({ round: r, date: d[r], days: daysUntil(d[r]) }); });
    out.sort(function (a, b) { return a.days - b.days; });
    return out;
  }
  function nextDeadline(s) {
    var rs = roundsOf(s);
    for (var i = 0; i < rs.length; i++) if (rs[i].days >= 0) return rs[i];
    return null;
  }
  function names(s) {
    var en = s.name || s.name_zh || s.id;
    var zh = s.name_zh || s.name || s.id;
    return state.lang === "zh" ? { primary: zh, secondary: s.name_zh && s.name ? s.name : "" }
                               : { primary: en, secondary: s.name && s.name_zh ? s.name_zh : "" };
  }
  function place(s) {
    var bits = [s.city, s.country ? t("country_" + s.country) : null].filter(Boolean);
    return (FLAGS[s.country] ? FLAGS[s.country] + " " : "") + (bits.length ? bits.join(", ") : DASH);
  }
  function hasCS(s) {
    return (s.majors_fit || []).some(function (m) { return /comput|software|informatic|artificial intelligence|data science/i.test(m || ""); });
  }
  function aidAvailable(s) { return !!s.intl_aid && s.intl_aid !== "none"; }
  function isStarred(id) { return state.stars.indexOf(id) !== -1; }
  function inCompare(id) { return state.compare.indexOf(id) !== -1; }

  function fitChip(s) {
    var f = fitFor(s);
    return '<span class="fit fit-' + f.group.toLowerCase() + '">' + esc(t("fit_" + f.tag)) + "</span>";
  }
  function badges(s) {
    var f = fitFor(s), h = fitChip(s);
    if (f.satRequired) h += '<span class="badge badge-warn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>' + esc(t("badge_sat")) + "</span>";
    if (f.checkEnglish) h += '<span class="badge badge-hint">' + esc(t("hint_english")) + "</span>";
    if (f.foundation) h += '<span class="badge badge-warn">' + esc(t("badge_foundation")) + "</span>";
    if (f.gaokaoRoute) h += '<span class="badge badge-hint">' + esc(t("badge_gaokao")) + "</span>";
    return h;
  }
  var STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8l2.5 5.1 5.6.8-4 4 1 5.5-5.1-2.7-5 2.7 1-5.5-4.1-4 5.6-.8z"/></svg>';
  function starBtn(s, cls) {
    var on = isStarred(s.id), n = names(s).primary;
    return '<button type="button" class="star ' + (cls || "") + '" data-action="star" data-id="' + esc(s.id) + '" aria-pressed="' + on +
      '" aria-label="' + esc(t(on ? "unstar_n" : "star_n", { name: n })) + '" title="' + esc(t(on ? "unstar" : "star")) + '">' + STAR_SVG + "</button>";
  }
  function compareBtn(s, cls) {
    var on = inCompare(s.id);
    return '<button type="button" class="btn btn-small ' + (on ? "btn-on " : "btn-quiet ") + (cls || "") + '" data-action="compare" data-id="' + esc(s.id) +
      '" aria-pressed="' + on + '">' + '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="7" height="16" rx="2"/><rect x="13.5" y="4" width="7" height="16" rx="2"/></svg>' +
      esc(t(on ? "compare_remove" : "compare_add")) + "</button>";
  }

  var toastTimer;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("on"); }, 1600);
  }

  /* ---------- Static text ---------- */
  function renderStatic() {
    document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
    document.title = t("app_title") + (state.lang === "zh" ? " University Picker" : "");
    document.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    document.querySelectorAll("[data-i18n-ph]").forEach(function (el) { el.placeholder = t(el.getAttribute("data-i18n-ph")); });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria"))); });
    var lb = $("#lang-btn");
    lb.textContent = t("lang_toggle");
    lb.setAttribute("aria-label", t("lang_toggle_label"));
    lb.setAttribute("lang", state.lang === "zh" ? "en" : "zh-CN");
    var sort = $("#sort");
    sort.innerHTML = ["rank", "usnews", "cost", "accept", "deadline"].map(function (k) {
      return '<option value="' + k + '"' + (state.sort === k ? " selected" : "") + ">" + esc(t("sort_" + k)) + "</option>";
    }).join("");
  }

  /* ---------- Filters ---------- */
  var COST_RANGE = (function () {
    var vals = SCHOOLS.map(rmbOf).filter(isNum).map(function (v) { return v / 10000; });
    if (!vals.length) return { min: 0, max: 100 };
    return { min: Math.max(0, Math.floor(Math.min.apply(null, vals) / 5) * 5), max: Math.ceil(Math.max.apply(null, vals) / 5) * 5 };
  })();
  var COUNTRIES = ["US", "UK", "HK", "CA", "SG"].filter(function (c) { return SCHOOLS.some(function (s) { return s.country === c; }); });
  var TESTS = ["test-optional", "test-required", "test-blind", "not-applicable"].filter(function (p) { return SCHOOLS.some(function (s) { return s.test_policy === p; }); });

  function costLimitLabel() {
    var f = state.filters;
    if (f.maxCost == null) return t("f_cost_any");
    return costText(f.maxCost * 10000);
  }
  function renderFilters() {
    var f = state.filters;
    var h = '<div class="filters-head"><h2 id="h-filters">' + esc(t("filters")) + '</h2>' +
      '<button type="button" class="icon-btn sheet-close" data-action="filters-close" aria-label="' + esc(t("close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>';
    h += '<fieldset><legend>' + esc(t("f_country")) + '</legend><div class="chips">' + COUNTRIES.map(function (c) {
      return '<label class="chip"><input type="checkbox" data-filter="country" value="' + c + '"' + (f.countries.indexOf(c) !== -1 ? " checked" : "") + "><span>" + (FLAGS[c] || "") + " " + esc(t("country_" + c)) + "</span></label>";
    }).join("") + "</div></fieldset>";
    h += '<fieldset><legend>' + esc(t("f_fit")) + '</legend><div class="chips">' + ["", "Reach", "Target", "Likely"].map(function (k) {
      return '<label class="chip"><input type="radio" name="fit" data-filter="fit" value="' + k + '"' + (f.fit === k ? " checked" : "") + "><span>" + esc(k ? t("fit_" + k) : t("f_fit_any")) + "</span></label>";
    }).join("") + "</div></fieldset>";
    var cur = f.maxCost == null ? COST_RANGE.max : f.maxCost;
    h += '<div class="field"><div class="field-row"><label for="f-cost">' + esc(t("f_cost")) + '</label><output id="f-cost-out" for="f-cost">' + esc(costLimitLabel()) + "</output></div>" +
      '<input type="range" id="f-cost" data-filter="cost" min="' + COST_RANGE.min + '" max="' + COST_RANGE.max + '" step="5" value="' + cur + '"></div>';
    h += '<div class="field"><label for="f-test">' + esc(t("f_test")) + '</label><select id="f-test" data-filter="test"><option value="">' + esc(t("f_test_any")) + "</option>" +
      TESTS.map(function (p) { return '<option value="' + p + '"' + (f.test === p ? " selected" : "") + ">" + esc(t("test_" + p)) + "</option>"; }).join("") + "</select></div>";
    h += '<div class="toggles">' + [["cs", "f_cs"], ["aid", "f_aid"], ["open", "f_open"]].map(function (p) {
      return '<label class="toggle"><input type="checkbox" data-filter="' + p[0] + '"' + (f[p[0]] ? " checked" : "") + "><span>" + esc(t(p[1])) + "</span></label>";
    }).join("") + "</div>";
    h += '<div class="filters-foot"><button type="button" class="btn btn-quiet" data-action="filters-reset">' + esc(t("filters_reset")) + '</button>' +
      '<button type="button" class="btn btn-primary sheet-done" data-action="filters-close" id="filters-done"></button></div>';
    $("#filters").innerHTML = h;
  }
  function activeFilterCount() {
    var f = state.filters, n = 0;
    if (f.countries.length) n++;
    if (f.fit) n++;
    if (f.maxCost != null) n++;
    if (f.test) n++;
    if (f.cs) n++;
    if (f.aid) n++;
    if (f.open) n++;
    return n;
  }
  function filtered() {
    var f = state.filters, q = f.q.trim().toLowerCase();
    var list = SCHOOLS.filter(function (s) {
      if (q) {
        var hay = [s.name, s.name_zh, s.city, s.state, s.id].filter(Boolean).join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      if (f.countries.length && f.countries.indexOf(s.country) === -1) return false;
      if (f.fit && fitFor(s).group !== f.fit) return false;
      if (f.maxCost != null) { var c = rmbOf(s); if (isNum(c) && c > f.maxCost * 10000) return false; }
      if (f.test && s.test_policy !== f.test) return false;
      if (f.cs && !hasCS(s)) return false;
      if (f.aid && !aidAvailable(s)) return false;
      if (f.open && !nextDeadline(s)) return false;
      return true;
    });
    var key = {
      rank: function (s) { return isNum(s.qs_world_rank) ? s.qs_world_rank : null; },
      usnews: function (s) { return isNum(s.us_news_rank) ? s.us_news_rank : null; },
      cost: function (s) { return rmbOf(s); },
      accept: function (s) { return isNum(s.acceptance_rate) ? -s.acceptance_rate : null; },
      deadline: function (s) { var d = nextDeadline(s); return d ? d.days : null; }
    }[state.sort] || function () { return 0; };
    return list.slice().sort(function (a, b) {
      var x = key(a), y = key(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return x - y;
    });
  }

  /* ---------- Browse ---------- */
  function qsRank(s) { return isNum(s.qs_world_rank) ? "#" + s.qs_world_rank : DASH; }
  function qsHtml(s, cls) {
    return '<span class="' + (cls || "qs-rank") + '"><span class="qs-l">' + esc(t("qs")) + "</span> " + qsRank(s) + "</span>";
  }
  function cardHtml(s) {
    var n = names(s), rd = s.deadlines ? s.deadlines.rd : null, days = daysUntil(rd);
    var dueCls = days == null ? "" : days < 0 ? " is-past" : days <= 14 ? " is-soon" : "";
    return '<li class="card" data-id="' + esc(s.id) + '"><article>' +
      '<div class="card-top"><span class="place">' + esc(place(s)) + "</span>" + starBtn(s) + "</div>" +
      '<h3 class="card-name"><button type="button" class="card-open" data-action="open" data-id="' + esc(s.id) + '">' + esc(n.primary) + "</button></h3>" +
      (n.secondary ? '<p class="card-alt">' + esc(n.secondary) + "</p>" : "") +
      '<div class="tags">' + badges(s) + "</div>" +
      '<p class="price">' + costHtml(rmbOf(s)) + "</p>" +
      '<dl class="stats">' +
        '<div><dt>' + esc(t("qs")) + "</dt><dd>" + (isNum(s.qs_world_rank) ? "#" + s.qs_world_rank : DASH) + "</dd></div>" +
        '<div><dt>' + esc(t("accept")) + "</dt><dd>" + pct(s.acceptance_rate) + "</dd></div>" +
        '<div class="' + dueCls.trim() + '"><dt>' + esc(t("rd")) + "</dt><dd>" + fmtDate(rd) + (days != null ? '<span class="due">' + esc(daysLabel(days)) + "</span>" : "") + "</dd></div>" +
      "</dl>" +
      '<div class="card-actions">' + compareBtn(s) + "</div>" +
      "</article></li>";
  }
  function renderBrowse() {
    var list = filtered();
    $("#grid").innerHTML = list.length ? list.map(cardHtml).join("") : '<li class="empty">' + esc(t("no_results")) + "</li>";
    $("#result-count").textContent = t("results", { n: list.length }) + (SCHOOLS.length && SCHOOLS.length <= 6 ? "" : "");
    var c = activeFilterCount();
    $("#filter-count").textContent = c ? String(c) : "";
    var done = $("#filters-done");
    if (done) done.textContent = t("filters_done", { n: list.length });
    var out = $("#f-cost-out");
    if (out) out.textContent = costLimitLabel();
  }

  /* ---------- My list ---------- */
  function fitCounts(ids) {
    var c = { Reach: 0, Target: 0, Likely: 0 };
    ids.forEach(function (id) { var s = BY_ID[id]; if (s) c[fitFor(s).group]++; });
    return c;
  }
  function countsHtml(ids) {
    var c = fitCounts(ids);
    var h = '<div class="counts" aria-label="' + esc(t("list_counts")) + '">' + ["Reach", "Target", "Likely"].map(function (k) {
      return '<div class="count count-' + k.toLowerCase() + '"><span class="count-n">' + c[k] + '</span><span class="count-l">' + esc(t("fit_" + k)) + "</span></div>";
    }).join("") + "</div>";
    if (ids.length && !c.Likely) h += '<p class="warn" role="note"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>' + esc(t("list_no_likely")) + "</p>";
    return h;
  }
  function rowMeta(s) {
    var nd = nextDeadline(s);
    return '<div class="row-meta"><span class="tags">' + badges(s) + '</span><span class="row-cost">' + costHtml(rmbOf(s)) + "</span>" + qsHtml(s, "qs-rank row-qs") +
      '<span class="row-dl">' + (nd ? esc(t("round_" + nd.round)) + " " + fmtDate(nd.date) + ' <span class="due">' + esc(daysLabel(nd.days)) + "</span>" : esc(t("dl_all_passed"))) + "</span></div>";
  }
  function printHead(name) {
    return '<div class="print-head"><h2>' + esc(name ? t("print_header", { name: name }) : t("print_header_anon")) + "</h2><p>" +
      esc(t("print_date", { date: fmtDate((function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })(new Date()), true) })) + "</p></div>";
  }
  function renderList() {
    var el = $("#view-list"), ids = state.stars;
    var h = printHead(state.name) + '<div class="view-head"><div><h1>' + esc(t("list_title")) + "</h1><p>" + esc(t("list_sub")) + "</p></div>";
    if (ids.length) h += '<div class="head-actions"><button type="button" class="btn btn-primary" data-action="share"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/></svg>' + esc(t("share")) + '</button>' +
      '<button type="button" class="btn btn-quiet" data-action="print"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a1 1 0 01-1-1v-6a1 1 0 011-1h14a1 1 0 011 1v6a1 1 0 01-1 1h-2"/><rect x="7" y="14" width="10" height="6"/></svg>' + esc(t("print")) + "</button></div>";
    h += "</div>";
    if (!ids.length) {
      h += '<div class="empty-state"><p>' + esc(t("list_empty")) + '</p><button type="button" class="btn btn-primary" data-action="go" data-view="browse">' + esc(t("list_go_browse")) + "</button></div>";
      el.innerHTML = h;
      return;
    }
    h += '<div class="name-field"><label for="student-name">' + esc(t("name_label")) + '</label><input id="student-name" type="text" maxlength="40" autocomplete="nickname" value="' + esc(state.name) + '" placeholder="' + esc(t("name_ph")) + '"></div>';
    h += countsHtml(ids);
    h += '<ol class="ranked" id="ranked">' + ids.map(function (id, i) {
      var s = BY_ID[id], n = names(s), note = state.notes[id] || "";
      return '<li class="rank-row" data-id="' + esc(id) + '">' +
        '<div class="rank-side"><span class="rank-n">' + (i + 1) + '</span><span class="drag" data-drag aria-hidden="true" title="' + esc(t("drag_handle")) + '"><svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="1.3"/><circle cx="15" cy="7" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="9" cy="17" r="1.3"/><circle cx="15" cy="17" r="1.3"/></svg></span>' +
        '<div class="rank-ctrl">' +
          '<button type="button" class="icon-btn" data-action="up" data-id="' + esc(id) + '" aria-label="' + esc(t("move_up_n", { name: n.primary })) + '"' + (i === 0 ? " disabled" : "") + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14l6-6 6 6"/></svg></button>' +
          '<button type="button" class="icon-btn" data-action="down" data-id="' + esc(id) + '" aria-label="' + esc(t("move_down_n", { name: n.primary })) + '"' + (i === ids.length - 1 ? " disabled" : "") + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg></button>' +
          '<button type="button" class="icon-btn icon-remove" data-action="star" data-id="' + esc(id) + '" aria-label="' + esc(t("remove_n", { name: n.primary })) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
        "</div></div>" +
        '<div class="rank-body"><div class="rank-title"><h3><button type="button" class="link-btn" data-action="open" data-id="' + esc(id) + '">' + esc(n.primary) + "</button></h3>" +
        (n.secondary ? '<span class="rank-alt">' + esc(n.secondary) + "</span>" : "") + "</div>" + rowMeta(s) +
        '<label class="sr-only" for="note-' + esc(id) + '">' + esc(t("note_label", { name: n.primary })) + "</label>" +
        '<textarea class="note" id="note-' + esc(id) + '" data-note="' + esc(id) + '" rows="2" placeholder="' + esc(t("d_note_ph")) + '">' + esc(note) + "</textarea>" +
        '<p class="print-note" data-print-note="' + esc(id) + '">' + esc(note) + "</p></div></li>";
    }).join("") + "</ol>";
    el.innerHTML = h;
  }

  /* ---------- Deadlines ---------- */
  function renderDeadlines() {
    var el = $("#view-deadlines");
    var h = '<div class="view-head"><div><h1>' + esc(t("dl_title")) + "</h1><p>" + esc(t("dl_sub")) + "</p></div></div>";
    if (!state.stars.length) {
      el.innerHTML = h + '<div class="empty-state"><p>' + esc(t("dl_empty")) + '</p><button type="button" class="btn btn-primary" data-action="go" data-view="browse">' + esc(t("list_go_browse")) + "</button></div>";
      return;
    }
    var rows = state.stars.map(function (id) { var s = BY_ID[id]; return { s: s, next: nextDeadline(s), rounds: roundsOf(s) }; });
    rows.sort(function (a, b) {
      if (a.next && b.next) return a.next.days - b.next.days;
      if (a.next) return -1;
      if (b.next) return 1;
      return 0;
    });
    h += '<ul class="timeline" role="list">' + rows.map(function (r) {
      var s = r.s, n = names(s), nx = r.next, d = nx ? parseISO(nx.date) : null;
      var cls = !nx ? " is-past" : nx.days <= 14 ? " is-soon" : "";
      var dateBlock = d ? '<div class="cal"><span class="cal-m">' + esc(state.lang === "zh" ? (d.getMonth() + 1) + "月" : d.toLocaleDateString("en-US", { month: "short" })) + '</span><span class="cal-d">' + d.getDate() + "</span></div>"
                        : '<div class="cal cal-none"><span class="cal-d">' + DASH + "</span></div>";
      return '<li class="tl-row' + cls + '">' + dateBlock + '<div class="tl-body"><h3><button type="button" class="link-btn" data-action="open" data-id="' + esc(s.id) + '">' + esc(n.primary) + "</button></h3>" +
        '<p class="tl-next">' + (nx ? esc(t("round_" + nx.round)) + ' <strong class="due">' + esc(daysLabel(nx.days)) + "</strong>" : esc(t("dl_all_passed"))) + " · " + qsHtml(s) + "</p>" +
        '<ul class="rounds" role="list">' + r.rounds.map(function (x) {
          return '<li class="' + (x.days < 0 ? "past" : "") + '">' + esc(t("round_" + x.round)) + " " + fmtDate(x.date, true) + (x.days < 0 ? '<span class="sr-only"> (' + esc(t("passed")) + ")</span>" : "") + "</li>";
        }).join("") + "</ul></div></li>";
    }).join("") + "</ul>";
    el.innerHTML = h;
  }

  /* ---------- Compare ---------- */
  function renderCompare() {
    var el = $("#view-compare"), ids = state.compare;
    var h = '<div class="view-head"><div><h1>' + esc(t("cmp_title")) + "</h1><p>" + esc(t("cmp_sub")) + "</p></div>" +
      (ids.length ? '<div class="head-actions"><button type="button" class="btn btn-quiet" data-action="cmp-clear">' + esc(t("cmp_clear")) + "</button></div>" : "") + "</div>";
    if (!ids.length) {
      el.innerHTML = h + '<div class="empty-state"><p>' + esc(t("cmp_empty")) + '</p><button type="button" class="btn btn-primary" data-action="go" data-view="browse">' + esc(t("list_go_browse")) + "</button></div>";
      return;
    }
    var ss = ids.map(function (id) { return BY_ID[id]; });
    var rows = [
      { label: t("f_fit"), html: function (s) { return '<span class="tags">' + badges(s) + "</span>"; } },
      { label: t("d_total"), num: rmbOf, best: "min", html: function (s) { return costHtml(rmbOf(s)); } },
      { label: t("qs"), num: function (s) { return s.qs_world_rank; }, best: "min", html: function (s) { return isNum(s.qs_world_rank) ? "#" + s.qs_world_rank : DASH; } },
      { label: t("usnews"), num: function (s) { return s.us_news_rank; }, best: "min", html: function (s) { return isNum(s.us_news_rank) ? "#" + s.us_news_rank : DASH; } },
      { label: t("accept"), num: function (s) { return s.acceptance_rate; }, best: "max", html: function (s) { return pct(s.acceptance_rate); } },
      { label: t("rd"), html: function (s) { var rd = s.deadlines && s.deadlines.rd; var d = daysUntil(rd); return fmtDate(rd, true) + (d != null ? '<span class="due">' + esc(daysLabel(d)) + "</span>" : ""); } },
      { label: t("d_aid"), html: function (s) { return s.intl_aid ? esc(t("aid_" + s.intl_aid)) : DASH; } },
      { label: t("d_test"), html: function (s) { return s.test_policy ? esc(t("test_" + s.test_policy)) : DASH; } },
      { label: t("d_toefl"), html: function (s) { return show(s.english && s.english.toefl_min); } },
      { label: t("d_ielts"), html: function (s) { return show(s.english && s.english.ielts_min); } },
      { label: t("d_intl"), html: function (s) { return pct(s.intl_student_pct); } },
      { label: t("d_size"), html: function (s) { return intFmt(s.undergrad_size); } },
      { label: t("d_location"), html: function (s) { return esc(place(s)); } },
      { label: t("d_setting"), html: function (s) { return s.setting ? esc(t("setting_" + s.setting)) : DASH; } },
      { label: t("d_climate"), html: function (s) { return show(s.climate); } },
      { label: t("d_cs"), html: function (s) { return show(s.cs_note); } },
      { label: t("d_watch"), html: function (s) { return show(s.watch_out); } }
    ];
    h += '<div class="cmp-wrap" tabindex="0" role="region" aria-label="' + esc(t("cmp_title")) + '"><table class="cmp"><thead><tr><th scope="col" class="cmp-field">' + esc(t("cmp_field")) + "</th>" +
      ss.map(function (s) {
        var n = names(s);
        return '<th scope="col"><div class="cmp-head"><button type="button" class="link-btn" data-action="open" data-id="' + esc(s.id) + '">' + esc(n.primary) + "</button>" +
          '<button type="button" class="icon-btn icon-sm" data-action="compare" data-id="' + esc(s.id) + '" aria-label="' + esc(t("cmp_remove_n", { name: n.primary })) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></th>';
      }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      var bestVal = null;
      if (r.num) {
        var vals = ss.map(r.num).filter(isNum);
        if (vals.length >= 2) {
          var b = r.best === "min" ? Math.min.apply(null, vals) : Math.max.apply(null, vals);
          if (vals.some(function (v) { return v !== b; })) bestVal = b;
        }
      }
      h += '<tr><th scope="row" class="cmp-field">' + esc(r.label) + "</th>" + ss.map(function (s) {
        var isBest = bestVal != null && r.num(s) === bestVal;
        return "<td" + (isBest ? ' class="best"' : "") + ">" + r.html(s) + (isBest ? '<span class="best-tag">' + esc(t("cmp_best")) + "</span>" : "") + "</td>";
      }).join("") + "</tr>";
    });
    h += "</tbody></table></div>";
    el.innerHTML = h;
  }

  /* ---------- Share ---------- */
  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function shareUrl() {
    var payload = { v: 1, s: state.stars.map(function (id) { var n = (state.notes[id] || "").trim(); return n ? [id, n] : id; }) };
    if (state.name.trim()) payload.n = state.name.trim();
    return location.href.split("#")[0] + "#share=" + b64urlEncode(JSON.stringify(payload));
  }
  function parseShareHash() {
    var m = /^#share=([A-Za-z0-9_-]+)$/.exec(location.hash || "");
    if (!m) return null;
    try {
      var p = JSON.parse(b64urlDecode(m[1]));
      if (!p || !Array.isArray(p.s)) throw new Error("bad");
      var items = [], missing = 0;
      p.s.forEach(function (x) {
        var id = Array.isArray(x) ? x[0] : x, note = Array.isArray(x) ? String(x[1] || "") : "";
        if (typeof id === "string" && BY_ID[id]) items.push({ id: id, note: note }); else missing++;
      });
      return { name: typeof p.n === "string" ? p.n.slice(0, 40) : "", items: items, missing: missing };
    } catch (e) { return { error: true }; }
  }
  function renderShared() {
    var el = $("#view-shared"), sh = state.shared;
    if (!sh || sh.error) {
      el.innerHTML = '<div class="empty-state"><p>' + esc(t("shared_bad")) + '</p><button type="button" class="btn btn-primary" data-action="exit-shared">' + esc(t("shared_exit")) + "</button></div>";
      return;
    }
    var title = sh.name ? t("shared_from", { name: sh.name }) : t("shared_from_anon");
    var ids = sh.items.map(function (x) { return x.id; });
    var h = printHead(sh.name) + '<div class="shared-banner"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></svg><p>' + esc(t("shared_readonly")) + "</p></div>";
    h += '<div class="view-head"><div><h1>' + esc(title) + "</h1>" + (sh.missing ? "<p>" + esc(t("shared_missing", { n: sh.missing })) + "</p>" : "") + "</div>" +
      '<div class="head-actions"><button type="button" class="btn btn-primary" data-action="import">' + esc(t("shared_import")) + '</button>' +
      '<button type="button" class="btn btn-quiet" data-action="print">' + esc(t("print")) + '</button>' +
      '<button type="button" class="btn btn-quiet" data-action="exit-shared">' + esc(t("shared_exit")) + "</button></div></div>";
    h += countsHtml(ids);
    h += '<ol class="ranked is-readonly">' + sh.items.map(function (x, i) {
      var s = BY_ID[x.id], n = names(s);
      return '<li class="rank-row"><div class="rank-side"><span class="rank-n">' + (i + 1) + "</span></div>" +
        '<div class="rank-body"><div class="rank-title"><h3><button type="button" class="link-btn" data-action="open" data-id="' + esc(s.id) + '">' + esc(n.primary) + "</button></h3>" +
        (n.secondary ? '<span class="rank-alt">' + esc(n.secondary) + "</span>" : "") + "</div>" + rowMeta(s) +
        (x.note ? '<blockquote class="shared-note">' + esc(x.note) + "</blockquote>" : "") + "</div></li>";
    }).join("") + "</ol>";
    el.innerHTML = h;
  }
  function openShareDialog(step) {
    var dlg = $("#share-dialog");
    var h = '<div class="modal-head"><h2 id="share-title">' + esc(t("share_title")) + '</h2><button type="button" class="icon-btn" data-action="dlg-close" aria-label="' + esc(t("close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>';
    if (step === "name") {
      h += '<form method="dialog" id="name-form"><label for="dlg-name">' + esc(t("share_ask_name")) + '</label><input id="dlg-name" type="text" maxlength="40" autocomplete="nickname" placeholder="' + esc(t("name_ph")) + '" value="' + esc(state.name) + '">' +
        '<div class="modal-foot"><button type="button" class="btn btn-quiet" data-action="share-skip">' + esc(t("share_skip")) + '</button><button type="submit" class="btn btn-primary">' + esc(t("share_continue")) + "</button></div></form>";
    } else {
      var url = shareUrl();
      h += "<p>" + esc(t("share_ready")) + '</p><label class="sr-only" for="share-url">URL</label><textarea id="share-url" class="share-url" rows="3" readonly>' + esc(url) + "</textarea>" +
        '<div class="modal-foot"><a class="btn btn-quiet" href="' + esc(url) + '" target="_blank" rel="noopener" id="share-open">' + esc(t("share_open")) + '</a><button type="button" class="btn btn-primary" data-action="copy-link">' + esc(t("share_copy")) + "</button></div>" +
        '<p class="modal-tip">' + esc(t("share_tip")) + "</p>";
    }
    dlg.innerHTML = h;
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); }
    var f = step === "name" ? $("#dlg-name") : $("#share-url");
    if (f) f.focus();
    var form = $("#name-form");
    if (form) form.addEventListener("submit", function (e) {
      e.preventDefault();
      state.name = $("#dlg-name").value.trim();
      state.nameAsked = true;
      persist();
      var nf = $("#student-name"); if (nf) nf.value = state.name;
      openShareDialog("link");
    });
  }
  function closeDialog() { var d = $("#share-dialog"); if (d.open) { if (d.close) d.close(); else d.removeAttribute("open"); } }
  function copyLink() {
    var ta = $("#share-url"), btn = $('[data-action="copy-link"]'), url = ta.value;
    function ok() { if (btn) btn.textContent = t("share_copied"); toast(t("share_copied")); }
    function fallback() {
      ta.focus(); ta.select();
      var done = false;
      try { done = document.execCommand("copy"); } catch (e) { done = false; }
      if (done) ok(); else toast(t("share_copy_fail"));
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(ok, fallback);
    else fallback();
  }
  function importShared() {
    var sh = state.shared; if (!sh || sh.error) return;
    var n = 0;
    sh.items.forEach(function (x) {
      if (!isStarred(x.id)) { state.stars.push(x.id); n++; }
      if (x.note && !(state.notes[x.id] || "").trim()) state.notes[x.id] = x.note;
    });
    persist();
    toast(t("shared_imported", { n: n }));
    exitShared("list");
  }
  function exitShared(view) {
    state.shared = null;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { location.hash = ""; }
    setView(view || "browse");
  }

  /* ---------- Drawer ---------- */
  var lastFocus = null;
  function section(title, body) { return '<section class="d-sec"><h3>' + esc(title) + "</h3>" + body + "</section>"; }
  function kv(pairs) {
    return '<dl class="kv">' + pairs.map(function (p) { return "<div><dt>" + esc(p[0]) + "</dt><dd>" + p[1] + "</dd></div>"; }).join("") + "</dl>";
  }
  function renderDrawer() {
    var s = BY_ID[state.drawerId], el = $("#drawer");
    if (!s) return;
    var n = names(s), f = fitFor(s), cur = s.cost && s.cost.currency, eng = s.english || {}, dl = s.deadlines || {};
    var h = '<div class="d-head"><div class="d-grip" aria-hidden="true"></div><div class="d-headrow"><span class="place">' + esc(place(s)) + '</span><div class="d-head-actions">' + starBtn(s) +
      '<button type="button" class="icon-btn" data-action="close-drawer" aria-label="' + esc(t("d_close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></div>' +
      '<h2 id="drawer-title">' + esc(n.primary) + "</h2>" + (n.secondary ? '<p class="d-alt">' + esc(n.secondary) + "</p>" : "") + "</div>";
    h += '<div class="d-body">';
    h += '<div class="d-summary"><p class="price">' + costHtml(rmbOf(s)) + '</p><div class="tags">' + badges(s) + "</div>" +
      '<p class="d-fit-why">' + esc(isNum(s.acceptance_rate) ? t("d_fit_reason", { rate: pct(s.acceptance_rate) }) : t("d_fit_reason_null")) + ". " + esc(t("fit_guide_title")) + "</p>" +
      '<div class="d-actions">' + compareBtn(s) + (s.website ? '<a class="btn btn-small btn-quiet" href="' + esc(s.website) + '" target="_blank" rel="noopener">' + esc(t("d_website")) + "</a>" : "") + "</div></div>";
    if (Array.isArray(s.highlights) && s.highlights.length)
      h += section(t("d_highlights"), '<ul class="hl">' + s.highlights.map(function (x) { return "<li>" + show(x) + "</li>"; }).join("") + "</ul>");
    if (s.watch_out) h += '<div class="watch"><strong>' + esc(t("d_watch")) + "</strong><p>" + esc(s.watch_out) + "</p></div>";
    h += section(t("d_overview"), kv([
      [t("d_location"), esc(place(s)) + (s.state ? ", " + esc(s.state) : "")],
      [t("d_setting"), s.setting ? esc(t("setting_" + s.setting)) : DASH],
      [t("d_climate"), show(s.climate)],
      [t("d_environment"), show(s.environment)],
      [t("d_size"), intFmt(s.undergrad_size)],
      [t("d_intl"), pct(s.intl_student_pct)],
      [t("qs"), isNum(s.qs_world_rank) ? "#" + s.qs_world_rank : DASH],
      [t("usnews"), isNum(s.us_news_rank) ? "#" + s.us_news_rank : DASH],
      [t("accept"), pct(s.acceptance_rate)]
    ]));
    h += section(t("d_admission"), kv([
      [t("d_test"), s.test_policy ? esc(t("test_" + s.test_policy)) : DASH],
      [t("d_platform"), show(s.app_platform)]
    ]) + '<h4>' + esc(t("d_deadlines")) + '</h4><ul class="d-rounds">' + ROUNDS.map(function (r) {
      var v = dl[r], d = daysUntil(v);
      return '<li class="' + (d != null && d < 0 ? "past" : "") + '"><span>' + esc(t("round_" + r)) + "</span><span>" + fmtDate(v, true) + (d != null ? ' <span class="due">' + esc(daysLabel(d)) + "</span>" : "") + "</span></li>";
    }).join("") + "</ul>");
    h += section(t("d_english"), kv([[t("d_toefl"), show(eng.toefl_min)], [t("d_ielts"), show(eng.ielts_min)]]) + (eng.note ? '<p class="d-note">' + esc(eng.note) + "</p>" : ""));
    h += section(t("d_cost"), kv([
      [t("d_tuition"), money(s.cost && s.cost.tuition_local, cur)],
      [t("d_living"), money(s.cost && s.cost.living_local, cur)],
      [t("d_total"), money(s.cost && s.cost.total_usd, "USD") + (isNum(rmbOf(s)) ? " ≈ " + esc(costText(rmbOf(s))) : "")]
    ]));
    h += section(t("d_aid"), "<p><strong>" + (s.intl_aid ? esc(t("aid_" + s.intl_aid)) : DASH) + "</strong></p>" + (s.intl_aid_note ? '<p class="d-note">' + esc(s.intl_aid_note) + "</p>" : ""));
    h += section(t("d_majors"), (Array.isArray(s.majors_fit) && s.majors_fit.length ? '<ul class="majors">' + s.majors_fit.map(function (m) { return "<li>" + show(m) + "</li>"; }).join("") + "</ul>" : "<p>" + DASH + "</p>") +
      '<h4>' + esc(t("d_cs")) + '</h4><p class="d-note">' + show(s.cs_note) + "</p>");
    var links = [];
    if (s.website) links.push('<li><a href="' + esc(s.website) + '" target="_blank" rel="noopener">' + esc(t("d_website")) + "</a></li>");
    (s.sources || []).forEach(function (u, i) { if (u) links.push('<li><a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t("d_source", { n: i + 1 })) + '</a> <span class="url">' + esc(String(u).replace(/^https?:\/\//, "")) + "</span></li>"); });
    h += section(t("d_links"), (links.length ? '<ul class="links">' + links.join("") + "</ul>" : "<p>" + DASH + "</p>") + '<p class="verified">' + esc(t("d_verified", { date: s.verified ? fmtDate(s.verified, true) : DASH })) + "</p>");
    h += '<section class="d-sec"><h3><label for="d-note">' + esc(t("d_note")) + '</label></h3><textarea class="note" id="d-note" data-note="' + esc(s.id) + '" rows="4" placeholder="' + esc(t("d_note_ph")) + '">' + esc(state.notes[s.id] || "") + "</textarea></section>";
    h += "</div>";
    el.innerHTML = h;
  }
  function openDrawer(id) {
    if (!BY_ID[id]) return;
    if (!state.drawerId) lastFocus = document.activeElement;
    state.drawerId = id;
    renderDrawer();
    var el = $("#drawer");
    el.hidden = false; $("#drawer-backdrop").hidden = false;
    document.body.classList.add("drawer-open");
    requestAnimationFrame(function () { el.classList.add("on"); $("#drawer-backdrop").classList.add("on"); });
    el.scrollTop = 0;
    var c = $('[data-action="close-drawer"]', el); if (c) c.focus();
  }
  function closeDrawer() {
    if (!state.drawerId) return;
    state.drawerId = null;
    var el = $("#drawer");
    el.classList.remove("on"); $("#drawer-backdrop").classList.remove("on");
    document.body.classList.remove("drawer-open");
    setTimeout(function () { if (!state.drawerId) { el.hidden = true; $("#drawer-backdrop").hidden = true; } }, 220);
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }

  /* ---------- Filters sheet (mobile) ---------- */
  function setFiltersOpen(open) {
    var f = $("#filters"), b = $("#filter-backdrop"), btn = $("#filter-open");
    f.classList.toggle("on", open);
    b.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("sheet-open", open);
    if (open) { var first = f.querySelector("input,select,button"); if (first) first.focus(); }
    else if (window.getComputedStyle(btn).display !== "none") btn.focus();
  }

  /* ---------- Views ---------- */
  function renderTray() {
    var tray = $("#compare-tray"), n = state.compare.length;
    var showIt = n > 0 && state.view !== "compare" && state.view !== "shared";
    tray.hidden = !showIt;
    if (!showIt) return;
    tray.innerHTML = '<span>' + esc(t("cmp_tray", { n: n })) + '</span><button type="button" class="btn btn-small btn-primary" data-action="go" data-view="compare">' + esc(t("cmp_open")) + "</button>";
  }
  function renderCounts() {
    $("#count-list").textContent = state.stars.length ? String(state.stars.length) : "";
    $("#count-compare").textContent = state.compare.length ? String(state.compare.length) : "";
  }
  function renderView() {
    ({ browse: renderBrowse, map: renderMap, list: renderList, deadlines: renderDeadlines, compare: renderCompare, shared: renderShared }[state.view] || renderBrowse)();
    renderCounts();
    renderTray();
  }
  function setView(v, focus) {
    state.view = v;
    document.querySelectorAll(".view").forEach(function (s) { s.hidden = s.id !== "view-" + v; });
    document.querySelectorAll(".tab").forEach(function (b) {
      if (b.getAttribute("data-view") === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    document.body.setAttribute("data-view", v);
    renderView();
    if (focus) { var h = $("#view-" + v + " h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus(); } }
    window.scrollTo(0, 0);
  }
  function rerenderAll() {
    renderStatic();
    renderFilters();
    renderView();
    if (state.drawerId) renderDrawer();
  }
  function refocus(sel) {
    var el = document.querySelector(sel);
    if (el) el.focus();
  }

  /* ---------- Actions ---------- */
  function toggleStar(id) {
    var i = state.stars.indexOf(id);
    if (i === -1) state.stars.push(id); else state.stars.splice(i, 1);
    persist();
    toast(t(i === -1 ? "toast_starred" : "toast_unstarred"));
  }
  function toggleCompare(id) {
    var i = state.compare.indexOf(id);
    if (i !== -1) state.compare.splice(i, 1);
    else if (state.compare.length >= MAX_COMPARE) { toast(t("compare_full")); return false; }
    else state.compare.push(id);
    persist();
    return true;
  }
  function move(id, delta) {
    var i = state.stars.indexOf(id), j = i + delta;
    if (i === -1 || j < 0 || j >= state.stars.length) return;
    state.stars.splice(i, 1); state.stars.splice(j, 0, id);
    persist();
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-action]");
    if (!a) {
      var card = e.target.closest(".card");
      if (card && !e.target.closest("a,button,input,label")) openDrawer(card.getAttribute("data-id"));
      return;
    }
    var act = a.getAttribute("data-action"), id = a.getAttribute("data-id");
    var inDrawer = !!a.closest("#drawer");
    switch (act) {
      case "star":
        toggleStar(id);
        renderView();
        if (state.drawerId) renderDrawer();
        if (inDrawer) refocus('#drawer [data-action="star"]');
        else if (state.view === "list") refocus('#ranked [data-action="star"]') || null;
        else refocus('#view-' + state.view + ' [data-action="star"][data-id="' + id + '"]');
        break;
      case "compare":
        toggleCompare(id);
        renderView();
        if (state.drawerId) renderDrawer();
        refocus((inDrawer ? "#drawer " : "#view-" + state.view + " ") + '[data-action="compare"][data-id="' + id + '"]');
        break;
      case "open": openDrawer(id); break;
      case "close-drawer": closeDrawer(); break;
      case "up": case "down":
        move(id, act === "up" ? -1 : 1);
        renderView();
        refocus('#ranked [data-action="' + act + '"][data-id="' + id + '"]:not([disabled])') ;
        if (document.activeElement === document.body) refocus('#ranked [data-id="' + id + '"] .icon-btn:not([disabled])');
        break;
      case "go": closeDrawer(); if (state.shared) exitShared(a.getAttribute("data-view")); else setView(a.getAttribute("data-view"), true); break;
      case "filters-open": setFiltersOpen(true); break;
      case "filters-close": setFiltersOpen(false); break;
      case "filters-reset":
        state.filters = { q: state.filters.q, countries: [], fit: "", maxCost: null, test: "", cs: false, aid: false, open: false };
        renderFilters(); renderBrowse();
        break;
      case "cmp-clear": state.compare = []; persist(); renderView(); break;
      case "share": openShareDialog(state.nameAsked || state.name ? "link" : "name"); break;
      case "share-skip": state.nameAsked = true; persist(); openShareDialog("link"); break;
      case "dlg-close": closeDialog(); break;
      case "copy-link": copyLink(); break;
      case "print": window.print(); break;
      case "import": importShared(); break;
      case "exit-shared": exitShared("browse"); break;
    }
  });

  $("#tabs").addEventListener("click", function (e) {
    var b = e.target.closest(".tab"); if (!b) return;
    closeDrawer();
    if (state.shared) exitShared(b.getAttribute("data-view")); else setView(b.getAttribute("data-view"));
  });
  $("#lang-btn").addEventListener("click", function () {
    state.lang = state.lang === "zh" ? "en" : "zh";
    persist();
    rerenderAll();
  });
  $("#filter-open").addEventListener("click", function () { setFiltersOpen(true); });
  $("#filter-backdrop").addEventListener("click", function () { setFiltersOpen(false); });
  $("#drawer-backdrop").addEventListener("click", closeDrawer);
  $("#q").addEventListener("input", function (e) { state.filters.q = e.target.value; renderBrowse(); });
  $("#sort").addEventListener("change", function (e) { state.sort = e.target.value; renderBrowse(); });

  document.addEventListener("input", function (e) {
    var el = e.target, f = state.filters;
    var fk = el.getAttribute("data-filter");
    if (fk) {
      if (fk === "country") {
        f.countries = Array.prototype.map.call(document.querySelectorAll('[data-filter="country"]:checked'), function (x) { return x.value; });
      } else if (fk === "fit") f.fit = el.value;
      else if (fk === "cost") f.maxCost = +el.value >= COST_RANGE.max ? null : +el.value;
      else if (fk === "test") f.test = el.value;
      else f[fk] = el.checked;
      renderBrowse();
      return;
    }
    var nid = el.getAttribute("data-note");
    if (nid) {
      state.notes[nid] = el.value;
      if (!el.value.trim()) delete state.notes[nid];
      persist();
      var pn = document.querySelector('[data-print-note="' + nid + '"]'); if (pn) pn.textContent = el.value;
      return;
    }
    if (el.id === "student-name") { state.name = el.value; state.nameAsked = true; persist(); }
  });
  document.addEventListener("change", function (e) {
    // Safari fires only "change" for some controls; re-dispatch to the input handler logic.
    if (e.target.matches && e.target.matches('select[data-filter], input[type="checkbox"][data-filter], input[type="radio"][data-filter]')) {
      e.target.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (state.drawerId) { closeDrawer(); e.preventDefault(); }
      else if ($("#filters").classList.contains("on")) setFiltersOpen(false);
    }
    if (e.key === "Tab" && state.drawerId) {
      var focusables = $("#drawer").querySelectorAll('button,a[href],textarea,input,select,[tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
      else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
    }
  });

  /* Drag to reorder (pointer with a mouse; touch uses the arrow buttons) */
  var dragId = null;
  document.addEventListener("mousedown", function (e) {
    var hdl = e.target.closest("[data-drag]");
    if (hdl) { var row = hdl.closest(".rank-row"); if (row) row.draggable = true; }
  });
  document.addEventListener("dragstart", function (e) {
    var row = e.target.closest && e.target.closest("#ranked .rank-row");
    if (!row) return;
    dragId = row.getAttribute("data-id");
    row.classList.add("dragging");
    try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragId); } catch (err) { /* noop */ }
  });
  document.addEventListener("dragover", function (e) {
    if (!dragId) return;
    var row = e.target.closest && e.target.closest("#ranked .rank-row");
    if (!row) return;
    e.preventDefault();
    document.querySelectorAll(".rank-row.drop-before,.rank-row.drop-after").forEach(function (r) { r.classList.remove("drop-before", "drop-after"); });
    var r = row.getBoundingClientRect();
    row.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  });
  document.addEventListener("drop", function (e) {
    if (!dragId) return;
    var row = e.target.closest && e.target.closest("#ranked .rank-row");
    if (!row) return;
    e.preventDefault();
    var target = row.getAttribute("data-id");
    if (target !== dragId) {
      var after = row.classList.contains("drop-after");
      state.stars.splice(state.stars.indexOf(dragId), 1);
      var idx = state.stars.indexOf(target) + (after ? 1 : 0);
      state.stars.splice(idx, 0, dragId);
      persist();
    }
    dragId = null;
    renderView();
  });
  document.addEventListener("dragend", function () {
    dragId = null;
    document.querySelectorAll(".rank-row").forEach(function (r) { r.draggable = false; r.classList.remove("dragging", "drop-before", "drop-after"); });
  });

  function handleHash() {
    var sh = parseShareHash();
    if (sh) { state.shared = sh; closeDrawer(); setView("shared"); }
    else if (state.view === "shared") { state.shared = null; setView("browse"); }
  }
  window.addEventListener("hashchange", handleHash);

  /* ---------- Map ---------- */
  // Merge coordinates (data/coords.js) onto schools; schools without coordinates are listed below the map.
  (Array.isArray(window.COORDS) ? window.COORDS : []).forEach(function (c) {
    var s = c && BY_ID[c.id];
    if (s && isNum(c.lat) && isNum(c.lon)) { s.lat = c.lat; s.lon = c.lon; s.color = c.color || null; }
  });
  // Rough lower-48 outline as [lat, lon], clockwise from Cape Flattery. Schematic only.
  var US_OUTLINE = [
    [48.38,-124.72],[48.15,-123.4],[48.12,-122.77],[48.5,-122.5],[49.0,-122.75],
    [49.0,-117.0],[49.0,-110.0],[49.0,-104.0],[49.0,-97.2],[49.0,-95.15],[49.38,-95.15],[49.0,-94.6],[48.6,-93.4],[48.5,-92.5],[48.2,-91.0],[48.0,-89.6],
    [47.45,-89.0],[46.9,-90.8],[46.78,-92.1],[46.55,-90.4],[47.0,-88.4],[47.46,-87.7],[46.85,-88.0],[46.55,-87.4],[46.77,-84.95],[46.5,-84.35],
    [46.0,-83.9],[45.85,-84.75],[45.06,-83.4],[44.0,-83.9],[43.65,-83.9],[44.05,-82.95],[43.0,-82.43],[42.33,-83.05],[41.7,-83.45],
    [41.5,-82.7],[41.5,-81.7],[42.15,-80.1],[42.88,-78.88],[43.25,-79.05],[43.25,-77.6],[43.47,-76.5],[44.1,-76.3],
    [44.7,-75.3],[45.0,-74.7],[45.0,-71.5],[45.3,-71.0],[45.3,-70.8],[46.4,-70.0],[47.45,-69.2],[47.35,-68.3],[47.0,-67.8],[46.5,-67.8],[45.7,-67.45],[45.0,-67.0],[44.8,-66.95],
    [44.4,-68.0],[43.8,-69.6],[43.6,-70.2],[43.1,-70.7],[42.65,-70.6],[42.35,-71.0],[41.95,-70.65],[41.78,-70.0],[42.05,-70.2],[41.65,-69.95],[41.55,-70.6],[41.5,-71.3],
    [41.3,-72.0],[41.25,-72.9],[40.95,-73.7],[41.1,-72.3],[41.05,-71.9],[40.65,-73.0],[40.58,-73.9],[40.5,-74.0],
    [39.7,-74.1],[39.4,-74.4],[38.95,-74.9],[39.4,-75.5],[38.8,-75.1],[38.3,-75.1],[37.1,-75.95],[36.0,-75.7],[35.25,-75.5],[34.6,-76.5],[33.85,-78.0],[33.7,-78.9],
    [32.75,-79.9],[32.0,-80.9],[30.4,-81.4],[28.45,-80.55],[26.7,-80.03],[25.75,-80.15],[25.15,-80.4],[25.15,-81.1],[26.1,-81.8],[26.5,-82.1],[27.7,-82.7],[29.1,-83.05],[30.0,-84.2],[29.65,-85.1],[29.7,-85.35],[30.1,-85.7],
    [30.3,-87.2],[30.25,-88.1],[30.35,-88.9],[30.2,-89.6],[29.0,-89.2],[29.1,-90.2],[29.5,-91.3],[29.6,-92.3],[29.7,-93.85],[29.3,-94.8],[28.6,-96.0],[27.7,-97.2],[26.9,-97.4],[25.95,-97.15],
    [26.1,-98.3],[26.4,-99.1],[27.5,-99.5],[28.7,-100.5],[29.35,-100.9],[29.0,-102.4],[29.2,-103.2],[29.75,-104.4],[30.7,-104.95],[31.78,-106.5],[31.78,-108.2],[31.33,-108.2],[31.33,-111.07],[32.5,-114.8],[32.72,-114.72],[32.53,-117.12],
    [33.2,-117.4],[33.75,-118.4],[34.1,-119.1],[34.45,-120.47],[35.0,-120.65],[35.67,-121.3],[36.6,-121.9],[36.95,-122.0],[37.8,-122.5],[38.0,-123.0],[40.44,-124.4],[41.75,-124.2],[42.84,-124.56],[43.4,-124.3],[44.6,-124.07],[45.5,-123.97],[46.25,-124.05],[46.9,-124.1]
  ];
  var LAKE_MICHIGAN = [[45.85,-84.9],[45.9,-86.5],[45.2,-87.6],[44.5,-87.5],[43.7,-87.7],[42.5,-87.8],[41.65,-87.3],[41.8,-86.6],[42.6,-86.25],[43.7,-86.5],[44.7,-86.2],[45.2,-85.4]];
  var HUBS = [
    { k: "hub_sf", lat: 37.77, lon: -122.42, dx: -14, dy: -6, a: "end" },
    { k: "hub_sea", lat: 47.61, lon: -122.33, dx: 11, dy: 4, a: "start" },
    { k: "hub_la", lat: 34.05, lon: -118.24, dx: -14, dy: 8, a: "end" },
    { k: "hub_ny", lat: 40.71, lon: -74.0, dx: 24, dy: 8, a: "start" },
    { k: "hub_bos", lat: 42.36, lon: -71.06, dx: 26, dy: -12, a: "start" },
    { k: "hub_chi", lat: 41.88, lon: -87.63, dx: -11, dy: -9, a: "end" },
    { k: "hub_aus", lat: 30.27, lon: -97.74, dx: 0, dy: 24, a: "middle" },
    { k: "hub_dc", lat: 38.9, lon: -77.04, dx: 16, dy: 14, a: "start" },
    { k: "hub_atl", lat: 33.75, lon: -84.39, dx: 0, dy: 24, a: "middle" }
  ];
  // Albers equal-area conic: parallels 29.5N/45.5N, central meridian 96W, origin lat 37.5N.
  var ALB = (function () {
    var rad = Math.PI / 180, p1 = 29.5 * rad, p2 = 45.5 * rad, p0 = 37.5 * rad, l0 = -96 * rad;
    var n = (Math.sin(p1) + Math.sin(p2)) / 2, C = Math.cos(p1) * Math.cos(p1) + 2 * n * Math.sin(p1);
    var r0 = Math.sqrt(C - 2 * n * Math.sin(p0)) / n;
    return function (lat, lon) {
      var r = Math.sqrt(C - 2 * n * Math.sin(lat * rad)) / n, th = n * (lon * rad - l0);
      return [r * Math.sin(th), -(r0 - r * Math.cos(th))]; // y flipped for screen
    };
  })();
  var ALB_BOX = (function () {
    var b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
    US_OUTLINE.forEach(function (p) {
      var q = ALB(p[0], p[1]);
      b.x0 = Math.min(b.x0, q[0]); b.x1 = Math.max(b.x1, q[0]); b.y0 = Math.min(b.y0, q[1]); b.y1 = Math.max(b.y1, q[1]);
    });
    return b;
  })();
  function onUsMap(s) { return s.country === "US" && isNum(s.lat) && isNum(s.lon) && s.state !== "AK" && s.state !== "HI"; }

  var mapSel = null, mapPtr = "mouse", mapRO = null;
  function mapShell() {
    var el = $("#view-map");
    if (el.getAttribute("data-built") === state.lang) return;
    el.setAttribute("data-built", state.lang);
    var h = '<div class="view-head"><div><h1>' + esc(t("map_title")) + "</h1><p>" + esc(t("map_sub")) + "</p></div></div>" +
      '<div class="map-bar"><div class="search"><label class="sr-only" for="map-q">' + esc(t("map_q_label")) + '</label>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' +
      '<input id="map-q" type="search" autocomplete="off" placeholder="' + esc(t("search_ph")) + '"></div>' +
      '<div class="chips map-fit" role="group" aria-label="' + esc(t("f_fit")) + '" id="map-fit"></div>' +
      '<button type="button" class="btn btn-quiet btn-small" data-action="go" data-view="browse" id="map-more"></button></div>' +
      '<p class="map-count" id="map-count" aria-live="polite"></p>' +
      '<div class="map-box" id="map-box"><div class="map-inner" id="map-inner"><svg id="map-svg" role="img" aria-label="' + esc(t("map_aria")) + '"></svg>' +
      '<div class="map-tip" id="map-tip" hidden></div></div></div>' +
      '<p class="map-note">' + esc(t("map_approx")) + '<span class="map-scroll"> · ' + esc(t("map_scroll")) + "</span></p>" +
      '<div class="map-legend" id="map-legend"></div><div id="map-off"></div>';
    el.innerHTML = h;
    if (mapRO) mapRO.disconnect();
    if (window.ResizeObserver) { mapRO = new ResizeObserver(function () { if (state.view === "map") drawMap(); }); mapRO.observe($("#map-box")); }
  }
  function mapList() { return filtered(); }
  function renderMap() {
    mapShell();
    var q = $("#map-q"); if (q && q.value !== state.filters.q) q.value = state.filters.q;
    $("#map-fit").innerHTML = ["", "Reach", "Target", "Likely"].map(function (k) {
      return '<button type="button" class="chip-btn' + (state.filters.fit === k ? " on" : "") + '" data-action="map-fit" data-fit="' + k + '" aria-pressed="' + (state.filters.fit === k) + '">' + esc(k ? t("fit_" + k) : t("f_fit_any")) + "</button>";
    }).join("");
    var n = activeFilterCount();
    $("#map-more").textContent = n ? t("map_more_filters_n", { n: n }) : t("map_more_filters");
    $("#map-legend").innerHTML = ["Reach", "Target", "Likely"].map(function (k) {
      return '<span class="lg"><i class="lg-dot mdot-' + k.toLowerCase() + '"></i>' + esc(t("fit_" + k)) + "</span>";
    }).join("") + '<span class="lg"><i class="lg-dot mdot-target lg-star"></i>' + esc(t("map_legend_star")) + "</span>" +
      '<span class="lg"><i class="lg-hub"></i>' + esc(t("map_legend_hub")) + "</span>";
    drawMap();
  }
  function chipHtml(s) {
    var n = names(s), f = fitFor(s);
    return '<button type="button" class="mchip" data-action="open" data-id="' + esc(s.id) + '"><i class="lg-dot mdot-' + f.group.toLowerCase() + '"></i>' + esc(n.primary) + ' <span class="mchip-qs">' + esc(t("qs_short")) + " " + qsRank(s) + "</span></button>";
  }
  function drawMap() {
    var box = $("#map-box"), svg = $("#map-svg");
    if (!box || !svg) return;
    var list = mapList(), plotted = list.filter(onUsMap);
    var W = Math.round(box.clientWidth);
    if (W < 50) return;
    var boxW = W;
    // Fit the whole country to the container: a phone must not need sideways scrolling
    // to reach the east coast, where most of the schools are.
    var narrow = boxW < 560;
    var padL = narrow ? 26 : 62, padR = narrow ? 28 : 64, padT = narrow ? 10 : 14, padB = 12;
    W = Math.max(W, 300);
    var bw = ALB_BOX.x1 - ALB_BOX.x0, bh = ALB_BOX.y1 - ALB_BOX.y0;
    var sc = (W - padL - padR) / bw, H = Math.round(bh * sc + padT + padB);
        svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("width", W); svg.style.width = W + "px"; svg.style.height = H + "px"; $("#map-inner").style.width = W + "px";
    function P(lat, lon) { var q = ALB(lat, lon); return [padL + (q[0] - ALB_BOX.x0) * sc, padT + (q[1] - ALB_BOX.y0) * sc]; }
    function path(pts) { return "M" + pts.map(function (p) { var q = P(p[0], p[1]); return q[0].toFixed(1) + " " + q[1].toFixed(1); }).join("L") + "Z"; }
    var r = narrow ? 3.4 : Math.max(4.2, Math.min(6, W / 120));
    var pts = plotted.map(function (s, i) {
      var q = P(s.lat, s.lon), st = isStarred(s.id), ri = st ? r * 1.45 : r;
      var ang = i * 2.399;
      return { s: s, ox: q[0], oy: q[1], x: q[0] + Math.cos(ang) * 0.3, y: q[1] + Math.sin(ang) * 0.3, r: ri, st: st };
    });
    for (var it = 0; it < 90; it++) {
      for (var i = 0; i < pts.length; i++) for (var j = i + 1; j < pts.length; j++) {
        var a = pts[i], b = pts[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 0.01, min = a.r + b.r + 1.5;
        if (d < min) { var push = (min - d) / 2; dx /= d; dy /= d; a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push; }
      }
      pts.forEach(function (p) { p.x += (p.ox - p.x) * 0.04; p.y += (p.oy - p.y) * 0.04; });
    }
    var out = '<path class="m-land" d="' + path(US_OUTLINE) + '"/><path class="m-lake" d="' + path(LAKE_MICHIGAN) + '"/>';
    HUBS.forEach(function (hb) {
      var q = P(hb.lat, hb.lon);
      // On a phone the Boston/NY labels run off the right edge: flip them inward.
      var hdx = hb.dx, ha = hb.a;
      if (narrow && (hb.k === "hub_bos" || hb.k === "hub_ny" || hb.k === "hub_dc")) { hdx = -Math.abs(hb.dx); ha = "end"; }
      out += '<g class="m-hub" aria-hidden="true"><circle class="m-halo" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + (W < 600 ? 11 : 15) + '"/><rect class="m-hubmark" x="' + (q[0] - 2.5).toFixed(1) + '" y="' + (q[1] - 2.5).toFixed(1) + '" width="5" height="5" transform="rotate(45 ' + q[0].toFixed(1) + " " + q[1].toFixed(1) + ')"/>' +
        '<text x="' + (q[0] + hdx).toFixed(1) + '" y="' + (q[1] + hb.dy).toFixed(1) + '" text-anchor="' + ha + '">' + esc(t(hb.k)) + "</text></g>";
    });
    var lines = "", hits = "", dots = "";
    pts.forEach(function (p) {
      var id = esc(p.s.id), g = fitFor(p.s).group.toLowerCase(), moved = Math.hypot(p.x - p.ox, p.y - p.oy) > 2.5;
      if (moved) lines += '<line class="m-leader" x1="' + p.ox.toFixed(1) + '" y1="' + p.oy.toFixed(1) + '" x2="' + p.x.toFixed(1) + '" y2="' + p.y.toFixed(1) + '"/>';
      hits += '<circle class="m-hit" data-id="' + id + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (narrow ? 9 : 16) + '"/>';
      dots += '<g class="m-dot' + (mapSel === p.s.id ? " sel" : "") + '" data-id="' + id + '" tabindex="0" role="button" aria-label="' + esc(names(p.s).primary + " · " + t("qs") + " " + qsRank(p.s)) + '">' +
        (p.st ? '<circle class="m-ring" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (p.r + 2.6).toFixed(1) + '"/>' : "") +
        '<circle class="m-pt mdot-' + g + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + p.r.toFixed(1) + '"/></g>';
    });
    svg.innerHTML = out + lines + hits + dots;
    $("#map-tip").hidden = true;
    var off = list.filter(function (s) { return !onUsMap(s); }), groups = {};
    off.forEach(function (s) { var k = s.country === "US" ? "_nocoord" : s.country; (groups[k] = groups[k] || []).push(s); });
    var order = COUNTRIES.filter(function (c) { return c !== "US"; }).concat(["_nocoord"]);
    var oh = order.filter(function (k) { return groups[k]; }).map(function (k) {
      return '<section class="off-group"><h3>' + (k === "_nocoord" ? "" : (FLAGS[k] || "") + " ") + esc(k === "_nocoord" ? t("map_nocoord_title") : t("country_" + k)) + ' <span>' + groups[k].length + '</span></h3><div class="mchips">' + groups[k].map(chipHtml).join("") + "</div></section>";
    }).join("");
    $("#map-off").innerHTML = (off.length ? '<h2 class="off-title">' + esc(t("map_off_title")) + "</h2>" : "") + oh;
    $("#map-count").textContent = t("map_shown", { n: list.length }) + (off.length ? " · " + t("map_on_map", { m: plotted.length }) : "");
    if (!list.length) $("#map-count").textContent += " · " + t("map_none");
  }
  function showMapTip(id, touch) {
    var s = BY_ID[id], tip = $("#map-tip"), box = $("#map-inner"), dot = document.querySelector('#map-svg .m-dot[data-id="' + id + '"] .m-pt');
    if (!s || !dot) return;
    var b = box.getBoundingClientRect(), d = dot.getBoundingClientRect(), f = fitFor(s);
    tip.innerHTML = "<strong>" + esc(names(s).primary) + "</strong><span>" + esc(t("fit_" + f.tag)) + " · " + esc(t("qs")) + " " + qsRank(s) + (s.city ? " · " + esc(s.city) : "") + (touch ? " · " + esc(t("map_tap_again")) : "") + "</span>";
    tip.hidden = false;
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = d.left - b.left + d.width / 2 - tw / 2; x = Math.max(4, Math.min(b.width - tw - 4, x));
    var y = d.top - b.top - th - 8; if (y < 2) y = d.bottom - b.top + 8;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideMapTip() { var tip = $("#map-tip"); if (tip) tip.hidden = true; mapSel = null; document.querySelectorAll(".m-dot.sel").forEach(function (g) { g.classList.remove("sel"); }); }
  function mapId(e) { var n = e.target.closest && e.target.closest("#map-svg [data-id]"); return n ? n.getAttribute("data-id") : null; }
  document.addEventListener("pointerdown", function (e) { mapPtr = e.pointerType || "mouse"; });
  document.addEventListener("click", function (e) {
    var id = mapId(e);
    if (id) {
      if (mapPtr === "touch" && mapSel !== id) {
        mapSel = id; document.querySelectorAll(".m-dot.sel").forEach(function (g) { g.classList.remove("sel"); });
        var g = document.querySelector('#map-svg .m-dot[data-id="' + id + '"]'); if (g) g.classList.add("sel");
        showMapTip(id, true);
      } else { hideMapTip(); openDrawer(id); }
      return;
    }
    if (e.target.closest("#map-tip") && mapSel) { var sid = mapSel; hideMapTip(); openDrawer(sid); return; }
    if (e.target.closest("#map-inner")) hideMapTip();
    var f = e.target.closest('[data-action="map-fit"]');
    if (f) { state.filters.fit = f.getAttribute("data-fit"); renderFilters(); renderMap(); }
  });
  document.addEventListener("mouseover", function (e) { if (mapPtr !== "touch") { var id = mapId(e); if (id) showMapTip(id); } });
  document.addEventListener("mouseout", function (e) { if (mapPtr !== "touch" && mapId(e)) $("#map-tip").hidden = true; });
  document.addEventListener("focusin", function (e) { var id = mapId(e); if (id) showMapTip(id); });
  document.addEventListener("focusout", function (e) { if (mapId(e)) $("#map-tip").hidden = true; });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("#map-svg .m-dot")) { e.preventDefault(); openDrawer(e.target.getAttribute("data-id")); }
  });
  document.addEventListener("input", function (e) {
    if (e.target.id !== "map-q") return;
    state.filters.q = e.target.value;
    var bq = $("#q"); if (bq) bq.value = e.target.value;
    drawMap();
    var n = activeFilterCount(); $("#map-more").textContent = n ? t("map_more_filters_n", { n: n }) : t("map_more_filters");
  });

  /* ---------- Init ---------- */
  rerenderAll();
  setView("browse");
  handleHash();
})();
