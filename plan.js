// Training plan data and scheduling logic (no UI).
// Based on the 20-week Beach & Bay half marathon plan, with long runs moved
// to Sunday (race day) and two easy starter weeks added in front.
(function () {
  var KM = 1.609344;
  var START = '2027-01-04'; // Monday of starter week 1
  var RACE = '2027-06-06'; // Covered Bridges Half, Sunday
  var SOLIDCORE_PER_MONTH = 10;

  // [label, weekday runs (miles, in order), Saturday short run, Sunday long run]
  // A range is written as [low, high]. null = no run.
  var TEMPLATE = [
    ['Starter 1', [2, 2], 2, 3],
    ['Starter 2', [3, 2], 2, 4],
    ['Week 1', [3, 3], 3, 4],
    ['Week 2', [3, 3], 3, 4],
    ['Week 3', [4, 4], 3, 5],
    ['Week 4', [4, 4], 3, 5],
    ['Week 5', [5, 5], [2, 3], 6],
    ['Week 6', [5, 5], [2, 3], 6],
    ['Week 7', [3, 5, 3], [2, 3], 7],
    ['Week 8', [3, 5, 3], [2, 3], 7],
    ['Week 9', [4, 5, 4], [2, 3], 8],
    ['Week 10', [4, 5, 4], [2, 3], 8],
    ['Week 11', [4, 6, 4], 2, 9],
    ['Week 12', [4, 6, 4], 2, 9],
    ['Week 13', [5, 6, 5], 2, 10],
    ['Week 14', [5, 6, 5], 2, 10],
    ['Week 15', [5, 6, 4], 2, 11],
    ['Week 16', [5, 6, 4], 2, 11],
    ['Week 17', [4, 6, 4], null, 12],
    ['Week 18', [4, 6, 4], null, 12],
    ['Week 19', [4, 5, 4], null, 6],
    ['Race week', [[4, 5], [4, 5]], null, 13.1]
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
    if (t[2] != null) runs.push({ id: 'w' + i + '-sat', week: i, kind: 'sat', mi: rng(t[2]), long: false });
    runs.push({ id: 'w' + i + '-sun', week: i, kind: 'sun', mi: rng(t[3]), long: true, race: i === TEMPLATE.length - 1 });
    return { index: i, label: t[0], start: start, end: addDays(start, 6), runs: runs };
  });

  function weekdayDows(pattern, n) {
    if (pattern === 'monwed') return n === 3 ? [0, 2, 3] : [0, 2];
    return n === 3 ? [1, 2, 3] : [1, 3];
  }

  function defaultDate(state, run) {
    var w = WEEKS[run.week];
    if (run.kind === 'sat') return addDays(w.start, 5);
    if (run.kind === 'sun') return addDays(w.start, 6);
    return addDays(w.start, weekdayDows(state.pattern, run.count)[run.slot]);
  }

  function runDate(state, run) { return state.moves[run.id] || defaultDate(state, run); }

  function weekIndexOf(date) {
    var i = Math.floor(diffDays(date, START) / 7);
    return i >= 0 && i < WEEKS.length ? i : -1;
  }

  function mid(run) { return (run.mi[0] + run.mi[1]) / 2; }

  // Re-place the runs of one week that sit on blocked days.
  // Runs the app moved before are reset first, so results don't depend on the order days were blocked.
  function rebalanceWeek(state, wi) {
    var s = Object.assign({}, state, { moves: Object.assign({}, state.moves), auto: Object.assign({}, state.auto) });
    var w = WEEKS[wi];
    w.runs.forEach(function (r) { if (s.auto[r.id]) { delete s.moves[r.id]; delete s.auto[r.id]; } });
    var stuck = w.runs.filter(function (r) { return s.blocks[runDate(s, r)] !== undefined; });
    stuck.sort(function (a, b) { return (b.long - a.long) || (b.mi[1] - a.mi[1]); });
    stuck.forEach(function (r) {
      var from = runDate(s, r);
      var occupied = {};
      w.runs.forEach(function (x) { if (x !== r) occupied[runDate(s, x)] = true; });
      var best = null, bestScore = Infinity;
      for (var d = 0; d < 7; d++) {
        var c = addDays(w.start, d);
        if (s.blocks[c] !== undefined || occupied[c]) continue;
        var dist = diffDays(c, from);
        var adj = (occupied[addDays(c, -1)] ? 1 : 0) + (occupied[addDays(c, 1)] ? 1 : 0);
        var score = adj * 3 + Math.abs(dist) + (dist > 0 ? 10 : 0);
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

  function initialState() {
    var s = { version: 1, pattern: 'tuethu', logs: [], moves: {}, auto: {}, blocks: Object.assign({}, SEED_BLOCKS) };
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
    rebalanceWeek: rebalanceWeek, rebalanceAll: rebalanceAll, initialState: initialState,
    num: num, km: km, rangeMi: rangeMi, rangeKm: rangeKm, clock: clock, parseClock: parseClock,
    niceDate: niceDate, MONTHS: MONTHS, MONTHS_LONG: MONTHS_LONG, DAYS: DAYS, DAYS_SHORT: DAYS_SHORT
  };
})();
