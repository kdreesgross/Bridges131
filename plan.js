// Training plan data and scheduling logic (no UI).
// Based on the 20-week Beach & Bay half marathon plan, with two easy starter weeks in front.
// Weekday runs Tue/Thu (Tue/Wed/Thu from week 7), long run Saturday, Solidcore Sunday.
// Monday and Friday stay free. The race is Sunday, June 6.
(function () {
  var KM = 1.609344;
  var START = '2027-01-04'; // Monday of starter week 1
  var RACE = '2027-06-06'; // Covered Bridges Half, Sunday
  var SOLIDCORE_PER_MONTH = 10;
  var PLAN_VERSION = 2; // 2 = Saturday long runs, Sunday Solidcore

  // [label, weekday runs (miles, in order), Saturday long run]
  // A range is written as [low, high]. null = no long run. The last week ends with the race on Sunday.
  var TEMPLATE = [
    ['Starter 1', [2, 2], 3],
    ['Starter 2', [3, 2], 4],
    ['Week 1', [3, 3], 4],
    ['Week 2', [3, 3], 4],
    ['Week 3', [4, 4], 5],
    ['Week 4', [4, 4], 5],
    ['Week 5', [5, 5], 6],
    ['Week 6', [5, 5], 6],
    ['Week 7', [3, 5, 3], 7],
    ['Week 8', [3, 5, 3], 7],
    ['Week 9', [4, 5, 4], 8],
    ['Week 10', [4, 5, 4], 8],
    ['Week 11', [4, 6, 4], 9],
    ['Week 12', [4, 6, 4], 9],
    ['Week 13', [5, 6, 5], 10],
    ['Week 14', [5, 6, 5], 10],
    ['Week 15', [5, 6, 4], 11],
    ['Week 16', [5, 6, 4], 11],
    ['Week 17', [4, 6, 4], 12],
    ['Week 18', [4, 6, 4], 12],
    ['Week 19', [4, 5, 4], 6],
    ['Race week', [[4, 5], [4, 5]], null]
  ];

  // Days the app starts with as "can't run" (none). Block days in the app from the Plan tab.
  var SEED_BLOCKS = {};

  // ---------- dates (local, as YYYY-MM-DD strings) ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fromISO(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = fromISO(s); d.setDate(d.getDate() + n); return toISO(d); }
  function diffDays(a, b) { return Math.round((fromISO(a) - fromISO(b)) / 86400000); } // a - b
  function dow(s) { return (fromISO(s).getDay() + 6) % 7; } // 0 = Monday

  // ---------- plan ----------
  function rng(x) { return Array.isArray(x) ? x : [x, x]; }

  var WEEKS = TEMPLATE.map(function (t, i) {
    var start = addDays(START, 7 * i);
    var runs = [];
    t[1].forEach(function (mi, k) {
      runs.push({ id: 'w' + i + '-' + 'abc'[k], week: i, kind: 'weekday', slot: k, count: t[1].length, mi: rng(mi), long: false });
    });
    if (t[2] != null) runs.push({ id: 'w' + i + '-long', week: i, kind: 'long', mi: rng(t[2]), long: true });
    if (i === TEMPLATE.length - 1) runs.push({ id: 'w' + i + '-race', week: i, kind: 'race', mi: [13.1, 13.1], long: true, race: true });
    return { index: i, label: t[0], start: start, end: addDays(start, 6), runs: runs };
  });

  function weekdayDows(n) { return n === 3 ? [1, 2, 3] : [1, 3]; } // Tue/Thu or Tue/Wed/Thu

  function defaultDate(state, run) {
    var w = WEEKS[run.week];
    if (run.kind === 'long') return addDays(w.start, 5);
    if (run.kind === 'race') return addDays(w.start, 6);
    return addDays(w.start, weekdayDows(run.count)[run.slot]);
  }

  // Sundays from the first training Sunday up to the Sunday before the race.
  function sundays() {
    var out = [];
    for (var d = addDays(START, 6); d < RACE; d = addDays(d, 7)) out.push(d);
    return out;
  }

  // Add a planned Solidcore class on every Sunday from `from` on, unless that day already has one.
  function seedSundaySolidcore(state, from) {
    var have = {};
    state.logs.forEach(function (l) { if (l.type === 'solidcore') have[l.date] = true; });
    var add = sundays().filter(function (d) { return d >= from && !have[d]; }).map(function (d) {
      return { id: 'sun-sc-' + d, date: d, type: 'solidcore', min: null, mi: null };
    });
    return Object.assign({}, state, { logs: state.logs.concat(add) });
  }

  // Bring a phone that still has the old plan (Sunday long runs, Saturday short runs) up to date.
  function migrate(state, today) {
    if (state.planVersion === PLAN_VERSION) return state;
    var ids = {};
    WEEKS.forEach(function (w) { w.runs.forEach(function (r) { ids[r.id] = true; }); });
    function keep(obj) { var o = {}; Object.keys(obj || {}).forEach(function (k) { if (ids[k]) o[k] = obj[k]; }); return o; }
    var s = Object.assign({}, state, {
      planVersion: PLAN_VERSION, pattern: 'tuethu',
      moves: keep(state.moves), auto: {}, skips: keep(state.skips), dist: keep(state.dist), rest: state.rest || {}
    });
    // Manual moves of old weekday runs onto Monday/Friday stay; everything the app had moved is redone.
    s = seedSundaySolidcore(s, today > START ? today : START);
    return rebalanceAll(s);
  }

  function runDate(state, run) { return state.moves[run.id] || defaultDate(state, run); }

  function weekIndexOf(date) {
    var i = Math.floor(diffDays(date, START) / 7);
    return i >= 0 && i < WEEKS.length ? i : -1;
  }

  // Planned miles for a run: your changed distance if you set one, otherwise the plan's.
  function runMi(state, run) {
    var d = state && state.dist && state.dist[run.id];
    return d != null ? [d, d] : run.mi;
  }
  function mid(run, state) { var m = runMi(state, run); return (m[0] + m[1]) / 2; }
  function isSkipped(state, run) { return !!(state.skips && state.skips[run.id]); }
  // A day nothing may be planned on: "can't run" days and rest days.
  function isOff(state, date) { return state.blocks[date] !== undefined || !!(state.rest && state.rest[date]); }

  // Re-place the runs of one week that sit on "can't run" or rest days.
  // Runs the app moved before are reset first, so results don't depend on the order days were blocked.
  function rebalanceWeek(state, wi) {
    var s = Object.assign({}, state, { moves: Object.assign({}, state.moves), auto: Object.assign({}, state.auto) });
    var w = WEEKS[wi];
    w.runs.forEach(function (r) { if (s.auto[r.id]) { delete s.moves[r.id]; delete s.auto[r.id]; } });
    var active = w.runs.filter(function (r) { return !isSkipped(s, r); });
    var stuck = active.filter(function (r) { return isOff(s, runDate(s, r)); });
    stuck.sort(function (a, b) { return (b.long - a.long) || (runMi(s, b)[1] - runMi(s, a)[1]); });
    stuck.forEach(function (r) {
      var from = runDate(s, r);
      var occupied = {};
      // Runs still sitting on a day off are about to move, so they don't count as neighbours.
      active.forEach(function (x) { var xd = runDate(s, x); if (x !== r && !isOff(s, xd)) occupied[xd] = true; });
      var best = null, bestScore = Infinity;
      for (var d = 0; d < 7; d++) {
        var c = addDays(w.start, d);
        if (isOff(s, c) || occupied[c]) continue;
        var dist = diffDays(c, from);
        var adj = (occupied[addDays(c, -1)] ? 1 : 0) + (occupied[addDays(c, 1)] ? 1 : 0);
        // Prefer earlier days; keep Monday and Friday (your Solidcore picks) and Sunday (Solidcore) free if possible.
        var dw = dow(c);
        var score = adj * 3 + Math.abs(dist) + (dist > 0 ? 10 : 0) + (dw === 0 || dw === 4 ? 4 : 0) + (dw === 6 ? 6 : 0);
        if (score < bestScore) { bestScore = score; best = c; }
      }
      if (best) { s.moves[r.id] = best; s.auto[r.id] = true; }
    });
    return s;
  }

  function rebalanceAll(state) {
    var s = state;
    for (var i = 0; i < WEEKS.length; i++) s = rebalanceWeek(s, i);
    return s;
  }

  function initialState(today) {
    var s = { version: 1, planVersion: PLAN_VERSION, pattern: 'tuethu', logs: [], moves: {}, auto: {}, skips: {}, dist: {}, rest: {}, blocks: Object.assign({}, SEED_BLOCKS) };
    s = seedSundaySolidcore(s, today && today > START ? today : START);
    return rebalanceAll(s);
  }

  // ---------- formatting ----------
  function num(x) { return Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1); }
  function km(mi) { return mi ? (mi * KM).toFixed(1) : '0'; }
  function rangeMi(r) { return r[0] === r[1] ? num(r[0]) : num(r[0]) + '–' + num(r[1]); }
  function rangeKm(r) { return r[0] === r[1] ? km(r[0]) : km(r[0]) + '–' + km(r[1]); }
  function clock(sec) {
    sec = Math.round(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + pad(m) : m) + ':' + pad(s);
  }
  function parseClock(str) {
    if (!str) return null;
    var parts = String(str).trim().split(':');
    if (parts.length < 1 || parts.length > 3 || parts.some(function (p) { return !/^\d+$/.test(p); })) return NaN;
    var n = parts.map(Number), sec = 0;
    if (n.length === 1) sec = n[0] * 60; // plain number = minutes
    else if (n.length === 2) sec = n[0] * 60 + n[1];
    else sec = n[0] * 3600 + n[1] * 60 + n[2];
    return sec > 0 ? sec : NaN;
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var DAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function niceDate(s, long) {
    var d = fromISO(s);
    return (long ? DAYS[dow(s)] : DAYS_SHORT[dow(s)]) + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
  }

  window.Plan = {
    KM: KM, START: START, RACE: RACE, SOLIDCORE_PER_MONTH: SOLIDCORE_PER_MONTH, WEEKS: WEEKS,
    toISO: toISO, fromISO: fromISO, addDays: addDays, diffDays: diffDays, dow: dow,
    defaultDate: defaultDate, runDate: runDate, weekIndexOf: weekIndexOf, mid: mid,
    runMi: runMi, isSkipped: isSkipped, isOff: isOff,
    rebalanceWeek: rebalanceWeek, rebalanceAll: rebalanceAll, initialState: initialState, migrate: migrate,
    num: num, km: km, rangeMi: rangeMi, rangeKm: rangeKm, clock: clock, parseClock: parseClock,
    niceDate: niceDate, MONTHS: MONTHS, MONTHS_LONG: MONTHS_LONG, DAYS: DAYS, DAYS_SHORT: DAYS_SHORT
  };
})();
