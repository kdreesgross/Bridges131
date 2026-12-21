(function () {
  var useState = React.useState, useEffect = React.useEffect, useMemo = React.useMemo, useRef = React.useRef;
  var html = htm.bind(React.createElement);
  var P = window.Plan;
  var STORE = 'bridges131-v1';

  // ?today=YYYY-MM-DD lets you preview the app on another date.
  function getToday() {
    var q = new URLSearchParams(location.search).get('today');
    return q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : P.toISO(new Date());
  }

  function withDefaults(s) {
    return Object.assign({ pattern: 'tuethu', moves: {}, auto: {}, blocks: {}, logs: [], skips: {}, dist: {}, rest: {} }, s);
  }

  function load() {
    var today = getToday();
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.version === 1 && Array.isArray(s.logs)) return P.migrate(withDefaults(s), today);
      }
    } catch (e) { /* fall through to a fresh plan */ }
    return P.initialState(today);
  }

  var TYPES = {
    run: 'Run', walk: 'Walk', incline: 'Incline walk', ski: 'Skiing',
    arms: 'Weights · arms', legs: 'Weights · legs', solidcore: 'Solidcore', other: 'Other'
  };
  var OTHER_TYPES = ['walk', 'incline', 'ski', 'arms', 'legs', 'solidcore', 'other'];
  var DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }
  function miKm(mi) { return P.num(mi) + ' mi · ' + P.km(mi) + ' km'; }

  // ---------- icons ----------
  var ICONS = {
    home: ['M3 11l9-8 9 8', 'M5 10v10h14V10'],
    calendar: ['M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M3 10h18', 'M8 3v4', 'M16 3v4'],
    plus: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 8v8', 'M8 12h8'],
    chart: ['M5 20V11', 'M11 20V5', 'M17 20v-6', 'M3 20h18'],
    flame: ['M12 3c.8 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1.2-3.6 2.3-4.5.1 1.8.9 3 1.9 3.3-.8-3 .1-6.2.8-8.8z'],
    check: ['M5 12.5l4.5 4.5L19 7.5'],
    ban: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M5.7 5.7l12.6 12.6'],
    move: ['M4 12h15', 'M14 7l5 5-5 5'],
    gear: ['M4 6h9', 'M17 6h3', 'M4 12h3', 'M11 12h9', 'M4 18h11', 'M19 18h1', 'M15 4v4', 'M9 10v4', 'M17 16v4'],
    x: ['M6 6l12 12', 'M18 6L6 18'],
    trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
    snow: ['M12 3v18', 'M4.2 7.5l15.6 9', 'M4.2 16.5l15.6-9']
  };
  function Icon(props) {
    var size = props.size || 20;
    return html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width=${props.sw || 2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
      style=${props.style}>${ICONS[props.name].map(function (d, i) { return html`<path key=${i} d=${d} />`; })}</svg>`;
  }

  // ---------- derived data ----------
  function buildIndex(state) {
    var planned = {}, logs = {};
    P.WEEKS.forEach(function (w) {
      w.runs.forEach(function (r) {
        var d = P.runDate(state, r);
        (planned[d] = planned[d] || []).push(r);
      });
    });
    state.logs.forEach(function (l) { (logs[l.date] = logs[l.date] || []).push(l); });
    return { planned: planned, logs: logs };
  }

  function dayInfo(state, idx, date) {
    var all = idx.planned[date] || [];
    var runs = all.filter(function (r) { return !P.isSkipped(state, r); });
    var skipped = all.filter(function (r) { return P.isSkipped(state, r); });
    var logs = idx.logs[date] || [];
    var runLogs = logs.filter(function (l) { return l.type === 'run'; });
    return {
      date: date, runs: runs, skipped: skipped, logs: logs, runLogs: runLogs,
      actualMi: sum(runLogs.map(function (l) { return l.mi; })),
      plannedMi: sum(runs.map(function (r) { return P.mid(r, state); })),
      block: state.blocks[date],
      rest: !!(state.rest && state.rest[date]),
      sc: logs.some(function (l) { return l.type === 'solidcore'; }),
      other: logs.some(function (l) { return l.type !== 'run' && l.type !== 'solidcore'; }),
      moved: runs.some(function (r) { return P.runDate(state, r) !== P.defaultDate(state, r); }),
      long: runs.some(function (r) { return r.long; }),
      race: runs.some(function (r) { return r.race; })
    };
  }

  function weekTotals(state, idx, w) {
    var planned = sum(w.runs.filter(function (r) { return !P.isSkipped(state, r); }).map(function (r) { return P.mid(r, state); }));
    var actual = 0;
    for (var d = 0; d < 7; d++) actual += dayInfo(state, idx, P.addDays(w.start, d)).actualMi;
    return { planned: planned, actual: actual };
  }

  function solidcoreInMonth(state, date) {
    var ym = date.slice(0, 7);
    return state.logs.filter(function (l) { return l.type === 'solidcore' && l.date.slice(0, 7) === ym; }).length;
  }

  // ---------- small pieces ----------
  function DayTile(props) {
    var i = props.info, today = props.today;
    var cls = 'tile', main = null, sub = null, flameMain = false;
    var past = i.date < today;
    if (i.runLogs.length) {
      cls += i.long ? ' t-donelong' : ' t-done';
      main = P.num(i.actualMi);
    } else if (i.runs.length) {
      var r = i.runs.length === 1 ? P.rangeMi(P.runMi(props.state, i.runs[0])) : P.num(i.plannedMi);
      if (i.block !== undefined || i.rest) { cls += ' t-stuck'; main = r; }
      else if (past) { cls += ' t-miss'; main = r; }
      else { cls += i.race ? ' t-race' : i.long ? ' t-long' : ' t-run'; main = r; }
    } else if (i.block !== undefined) {
      cls += ' t-block';
      main = html`<${Icon} name="ban" size=${16} />`;
    } else if (i.rest) {
      cls += ' t-rest';
      main = html`<span className="tile-word">rest</span>`;
    } else if (i.skipped.length) {
      cls += ' t-skip';
      main = html`<span className="tile-word">skip</span>`;
    } else if (i.sc) {
      // Solidcore-only day: the flame is the tile's main mark.
      flameMain = true;
      main = html`<span className="or"><${Icon} name="flame" size=${28} sw=${2} /></span>`;
    }
    if (i.date === today) cls += ' t-today';
    var smallFlame = i.sc && !flameMain;
    if (smallFlame || i.other) {
      sub = html`<span className="tile-sub">
        ${smallFlame ? html`<${Icon} name="flame" size=${18} sw=${2.2} />` : null}
        ${i.other ? html`<span className="dot"></span>` : null}
      </span>`;
    }
    return html`<button className=${cls} onClick=${function () { props.onTap && props.onTap(i.date); }}
      aria-label=${P.niceDate(i.date, true)}>
      ${i.moved && i.runs.length && !i.runLogs.length ? html`<span className="moved-mark"><${Icon} name="move" size=${10} sw=${3} /></span>` : null}
      <span className="tile-n">${main}</span>${sub}
    </button>`;
  }

  function WeekStrip(props) {
    var cells = [];
    for (var d = 0; d < 7; d++) {
      var date = P.addDays(props.week.start, d);
      cells.push(html`<${DayTile} key=${date} state=${props.state} info=${dayInfo(props.state, props.idx, date)} today=${props.today} onTap=${props.onTap} />`);
    }
    return html`<div className="wk">${cells}</div>`;
  }

  function Letters() {
    return html`<div className="wk letters">${DAY_LETTERS.map(function (l, i) { return html`<span key=${i}>${l}</span>`; })}</div>`;
  }

  function Sheet(props) {
    return html`<div className="overlay" onClick=${props.onClose}>
      <div className="sheet" onClick=${function (e) { e.stopPropagation(); }}>
        <div className="row sheet-head">
          <h2>${props.title}</h2>
          <button className="icon-btn" onClick=${props.onClose} aria-label="Close"><${Icon} name="x" /></button>
        </div>
        ${props.children}
      </div>
    </div>`;
  }

  function weekName(w) {
    if (w.index < 2) return 'Starter week ' + (w.index + 1) + ' of 2';
    if (w.index === P.WEEKS.length - 1) return 'Race week';
    return 'Week ' + (w.index - 1) + ' of 20';
  }

  // ---------- Today ----------
  function Today(props) {
    var state = props.state, idx = props.idx, today = props.today;
    var wi = P.weekIndexOf(today);
    var before = today < P.START, after = today > P.RACE;
    var week = P.WEEKS[before ? 0 : after ? P.WEEKS.length - 1 : wi];
    var info = dayInfo(state, idx, today);
    var daysToRace = P.diffDays(P.RACE, today);
    var tot = weekTotals(state, idx, week);

    // next planned run after today
    var next = null;
    for (var k = 1; k <= 21 && !next; k++) {
      var d = P.addDays(today, k), inf = dayInfo(state, idx, d);
      if (inf.runs.length && inf.block === undefined) next = inf;
    }
    var nextSc = state.logs.filter(function (l) { return l.type === 'solidcore' && l.date > today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0];

    var hero;
    if (before) {
      var first = dayInfo(state, idx, P.runDate(state, P.WEEKS[0].runs[0]));
      hero = html`<div className="hero">
        <div className="hero-k">Training starts</div>
        <div className="big hero-n" style=${{ fontSize: '44px' }}>Monday, Jan 4</div>
        <div className="hero-s">First run: ${P.niceDate(first.date)} · ${miKm(first.plannedMi)}</div>
      </div>`;
    } else if (info.runLogs.length) {
      var secs = sum(info.runLogs.map(function (l) { return l.sec || 0; }));
      hero = html`<div className="hero">
        <div className="hero-k">Done today <${Icon} name="check" size=${14} sw=${3} /></div>
        <div><span className="big hero-n">${P.num(info.actualMi)}</span><span className="big hero-u"> mi</span><span className="hero-s"> · ${P.km(info.actualMi)} km</span></div>
        ${secs ? html`<div className="hero-s">${P.clock(secs)} · ${P.clock(secs / info.actualMi)} /mi · ${P.clock(secs / (info.actualMi * P.KM))} /km</div>` : null}
        <button className="hero-btn" onClick=${function () { props.onLog({ type: 'run', date: today }); }}>Log another run</button>
      </div>`;
    } else if (info.block !== undefined && !info.runs.length) {
      hero = html`<div className="hero hero-calm">
        <div className="hero-k">Day off</div>
        <div className="big hero-n" style=${{ fontSize: '44px' }}>${info.block || "Can't run"}</div>
        ${next ? html`<div className="hero-s">Next run: ${P.niceDate(next.date)} · ${miKm(next.plannedMi)}</div>` : null}
      </div>`;
    } else if (info.runs.length) {
      var r0 = info.runs.length === 1 ? P.runMi(state, info.runs[0]) : [info.plannedMi, info.plannedMi];
      hero = html`<div className=${'hero' + (info.long ? ' hero-long' : '')}>
        <div className="hero-k">${info.race ? 'Race day · Covered Bridges Half' : info.long ? "Today's long run" : "Today's run"}</div>
        <div><span className="big hero-n">${P.rangeMi(r0)}</span><span className="big hero-u"> mi</span><span className="hero-s"> · ${P.rangeKm(r0)} km</span></div>
        <button className="hero-btn" onClick=${function () { props.onLog({ type: 'run', date: today, mi: info.plannedMi }); }}>Log run</button>
      </div>`;
    } else {
      hero = html`<div className="hero hero-calm">
        <div className="hero-k">Rest day</div>
        <div className="big hero-n" style=${{ fontSize: '44px' }}>No run today</div>
        ${next ? html`<div className="hero-s">Next run: ${P.niceDate(next.date)} · ${miKm(next.plannedMi)}</div>` : null}
      </div>`;
    }

    var movedNotes = week.runs.filter(function (r) { return state.auto[r.id]; }).map(function (r) {
      return P.DAYS_SHORT[P.dow(P.defaultDate(state, r))] + "'s " + P.rangeMi(P.runMi(state, r)) + ' mi → ' + P.DAYS_SHORT[P.dow(P.runDate(state, r))];
    });
    var sc = solidcoreInMonth(state, today < P.START ? P.START : today);
    var pct = tot.planned ? Math.min(100, Math.round(100 * tot.actual / tot.planned)) : 0;

    return html`<main className="screen">
      <div className="row top">
        <div>
          <div className="big title">${P.niceDate(today, true)}</div>
          <div className="muted">${before ? 'Training starts in ' + P.diffDays(P.START, today) + ' days' : after ? 'Race done. Nice work.' : weekName(week)}</div>
        </div>
        <div className="row" style=${{ gap: '12px' }}>
          ${!after ? html`<div style=${{ textAlign: 'right' }}><div className="big pk" style=${{ fontSize: '32px' }}>${daysToRace}</div><div className="muted xs">days to race</div></div>` : null}
          <button className="icon-btn" onClick=${props.onSettings} aria-label="Settings"><${Icon} name="gear" /></button>
        </div>
      </div>
      ${hero}
      <div className="row" style=${{ margin: '4px 0 8px' }}>
        <span className="strong">${before ? 'Starter week 1' : 'This week'}</span>
        <span className="muted sm">${P.num(tot.actual)} / ${P.num(tot.planned)} mi · ${P.km(tot.actual)} / ${P.km(tot.planned)} km</span>
      </div>
      <${Letters} />
      <${WeekStrip} week=${week} state=${state} idx=${idx} today=${today} onTap=${props.onDay} />
      <div className="bar"><div style=${{ width: pct + '%' }}></div></div>
      <div className="grid2">
        <div className="card">
          <div className="muted xs">Next run</div>
          ${next ? html`<div className="strong">${P.niceDate(next.date)}</div><div className="muted sm">${miKm(next.plannedMi)}</div>` : html`<div className="strong">Nothing planned</div>`}
        </div>
        <div className="card">
          <div className="muted xs">Solidcore · ${P.MONTHS_LONG[P.fromISO(today < P.START ? P.START : today).getMonth()]}</div>
          <div><span className="big or" style=${{ fontSize: '30px' }}>${sc}</span><span className="big" style=${{ fontSize: '18px' }}> / ${P.SOLIDCORE_PER_MONTH}</span></div>
          <div className="muted sm">${nextSc ? 'Next: ' + P.niceDate(nextSc.date) : 'Tap a day in Plan to add one'}</div>
        </div>
      </div>
      ${movedNotes.length ? html`<div className="card note-or"><${Icon} name="move" size=${16} /> Moved for days you can't run: ${movedNotes.join(', ')}.</div>` : null}
    </main>`;
  }

  // ---------- Plan ----------
  function PlanView(props) {
    var state = props.state, idx = props.idx, today = props.today;
    var cur = P.weekIndexOf(today);
    var curRef = useRef(null);
    useEffect(function () { if (curRef.current) curRef.current.scrollIntoView({ block: 'center' }); }, []);
    var lastMonth = null;
    var rows = [];
    P.WEEKS.forEach(function (w) {
      var m = P.fromISO(w.start).getMonth();
      if (m !== lastMonth) {
        lastMonth = m;
        var monthKey = w.start.slice(0, 7);
        var scCount = state.logs.filter(function (l) { return l.type === 'solidcore' && l.date.slice(0, 7) === monthKey; }).length;
        rows.push(html`<div key=${'m' + monthKey} className="row month">
          <span className="big" style=${{ fontSize: '20px' }}>${P.MONTHS_LONG[m]}</span>
          <span className="muted sm"><span className="or"><${Icon} name="flame" size=${13} /></span> Solidcore ${scCount} / ${P.SOLIDCORE_PER_MONTH}</span>
        </div>`);
      }
      var t = weekTotals(state, idx, w);
      var isCur = w.index === cur;
      var endD = P.fromISO(w.end);
      rows.push(html`<div key=${w.start} ref=${isCur ? curRef : null} className=${'weekrow' + (isCur ? ' current' : '')}>
        <div className="row wk-head">
          <span className="strong">${w.label} <span className="muted">· ${P.MONTHS[P.fromISO(w.start).getMonth()]} ${P.fromISO(w.start).getDate()}–${endD.getDate()}</span>${isCur ? html` <span className="pk">· this week</span>` : null}</span>
          <span className="muted sm">${t.actual ? P.num(t.actual) + ' / ' : ''}${P.num(t.planned)} mi · ${t.actual ? P.km(t.actual) + ' / ' : ''}${P.km(t.planned)} km</span>
        </div>
        <${WeekStrip} week=${w} state=${state} idx=${idx} today=${today} onTap=${props.onDay} />
      </div>`);
    });
    return html`<main className="screen">
      <div className="row top"><span className="big title">Plan</span><span className="muted sm">Race: Sun, Jun 6</span></div>
      <div className="legend">
        <span><i className="sw" style=${{ background: 'var(--pink)' }}></i>run</span>
        <span><i className="sw" style=${{ background: 'var(--orange)' }}></i>long run</span>
        <span><i className="sw" style=${{ background: 'var(--pink-soft)' }}></i>to do</span>
        <span><span className="or"><${Icon} name="flame" size=${18} /></span>Solidcore</span>
        <span><i className="sw sw-rest"></i>rest</span>
        <span><i className="sw sw-block"></i>can't run</span>
      </div>
      <div className="sticky-letters"><${Letters} /></div>
      ${rows}
      <p className="muted sm center" style=${{ margin: '16px 0' }}>Tap a day to move, skip or change a run, plan Solidcore, or set a rest day.</p>
    </main>`;
  }

  // ---------- Day sheet ----------
  function DaySheet(props) {
    var state = props.state, date = props.date, info = dayInfo(state, props.idx, date);
    var wi = P.weekIndexOf(date), week = wi >= 0 ? P.WEEKS[wi] : null;
    var noteState = useState(''), note = noteState[0], setNote = noteState[1];
    var delState = useState(null), confirmDel = delState[0], setConfirmDel = delState[1];
    var edState = useState(null), editing = edState[0], setEditing = edState[1];
    var evState = useState(''), editVal = evState[0], setEditVal = evState[1];
    var eeState = useState(null), editErr = eeState[0], setEditErr = eeState[1];

    function withWeek(fn) {
      props.update(function (s) {
        var n = fn(s);
        return wi >= 0 ? P.rebalanceWeek(n, wi) : n;
      });
    }
    function skipRun(run, on) {
      withWeek(function (s) {
        var skips = Object.assign({}, s.skips);
        if (on) skips[run.id] = true; else delete skips[run.id];
        return Object.assign({}, s, { skips: skips });
      });
      props.toast(on ? 'Run skipped' : 'Run back in the plan');
    }
    function saveDistance(run) {
      var v = parseFloat(String(editVal).replace(',', '.'));
      if (!(v > 0 && v <= 30)) { setEditErr('Enter miles, like 3.5'); return; }
      props.update(function (s) {
        var dist = Object.assign({}, s.dist);
        if (run.mi[0] === run.mi[1] && Math.abs(v - run.mi[0]) < 0.01) delete dist[run.id]; else dist[run.id] = Math.round(v * 10) / 10;
        return Object.assign({}, s, { dist: dist });
      });
      setEditing(null);
      props.toast('Changed to ' + miKm(v));
    }
    function resetDistance(run) {
      props.update(function (s) { var dist = Object.assign({}, s.dist); delete dist[run.id]; return Object.assign({}, s, { dist: dist }); });
      props.toast('Back to the plan distance');
    }
    function setRest(on) {
      withWeek(function (s) {
        var rest = Object.assign({}, s.rest);
        if (on) rest[date] = true; else delete rest[date];
        return Object.assign({}, s, { rest: rest });
      });
      props.toast(on ? (info.runs.length ? 'Rest day set. Run moved to another day.' : 'Rest day set') : 'Rest day removed');
      props.onClose();
    }
    function planSolidcore() {
      props.add({ id: uid(), date: date, type: 'solidcore', min: null, mi: null });
      props.toast(date > props.today ? 'Solidcore planned for ' + P.niceDate(date) : 'Solidcore logged for ' + P.niceDate(date));
    }

    function moveRun(run, to) {
      props.update(function (s) {
        var moves = Object.assign({}, s.moves), auto = Object.assign({}, s.auto);
        if (to === P.defaultDate(s, run)) delete moves[run.id]; else moves[run.id] = to;
        delete auto[run.id];
        return P.rebalanceWeek(Object.assign({}, s, { moves: moves, auto: auto }), run.week);
      });
      props.onClose();
      props.toast('Moved to ' + P.niceDate(to));
    }
    function setBlock(on) {
      props.update(function (s) {
        var blocks = Object.assign({}, s.blocks);
        if (on) blocks[date] = note.trim() || "Can't run"; else delete blocks[date];
        var n = Object.assign({}, s, { blocks: blocks });
        return wi >= 0 ? P.rebalanceWeek(n, wi) : n;
      });
      props.toast(on ? 'Day blocked. Runs moved earlier.' : 'Day unblocked');
      props.onClose();
    }

    var choices = [];
    if (week) for (var d = 0; d < 7; d++) { var c = P.addDays(week.start, d); if (!P.isOff(state, c)) choices.push(c); }

    return html`<${Sheet} title=${P.niceDate(date, true)} onClose=${props.onClose}>
      ${week ? html`<div className="muted sm" style=${{ marginTop: '-6px', marginBottom: '12px' }}>${weekName(week)}</div>` : null}
      ${info.runs.map(function (r) {
        var cur = P.runDate(state, r), def = P.defaultDate(state, r), m = P.runMi(state, r);
        var changed = state.dist && state.dist[r.id] != null;
        return html`<div key=${r.id} className="card">
          <div className="row">
            <span><span className="big" style=${{ fontSize: '26px' }}>${P.rangeMi(m)}</span> mi <span className="muted">· ${P.rangeKm(m)} km</span></span>
            <span className=${'chip ' + (r.race ? 'chip-pk' : r.long ? 'chip-or' : '')}>${r.race ? 'race' : r.long ? 'long run' : 'run'}</span>
          </div>
          ${changed ? html`<div className="muted sm">Plan said ${P.rangeMi(r.mi)} mi · <button className="link" onClick=${function () { resetDistance(r); }}>Reset</button></div>` : null}
          ${cur !== def ? html`<div className="muted sm">Usually ${P.DAYS[P.dow(def)]}${state.auto[r.id] ? ' · moved for a day off' : ''}</div>` : null}
          ${editing === r.id
            ? html`<div className="row" style=${{ gap: '8px', marginTop: '10px' }}>
                <input className="input" inputMode="decimal" placeholder=${P.num(P.mid(r, state))} value=${editVal}
                  onInput=${function (e) { setEditVal(e.target.value); setEditErr(null); }} style=${{ marginTop: 0 }} />
                <span className="muted">mi</span>
                <button className="btn-ghost" onClick=${function () { saveDistance(r); }}>Save</button>
              </div>
              ${editErr ? html`<span className="err">${editErr}</span>` : null}`
            : html`<div className="row" style=${{ gap: '8px', marginTop: '10px', justifyContent: 'flex-start' }}>
                <button className="btn-ghost" onClick=${function () { setEditing(r.id); setEditVal(P.num(P.mid(r, state))); setEditErr(null); }}>Change distance</button>
                <button className="btn-ghost" onClick=${function () { skipRun(r, true); }}>Skip run</button>
              </div>`}
          <div className="muted xs" style=${{ margin: '10px 0 6px' }}>Move to</div>
          <div className="daychips">${choices.map(function (c) {
            return html`<button key=${c} className=${'daychip' + (c === cur ? ' on' : '')} onClick=${function () { if (c !== cur) moveRun(r, c); }}>
              <span>${P.DAYS_SHORT[P.dow(c)]}</span><b>${P.fromISO(c).getDate()}</b></button>`;
          })}</div>
        </div>`;
      })}
      ${info.skipped.map(function (r) {
        return html`<div key=${r.id} className="card row">
          <span className="muted"><s>${P.rangeMi(P.runMi(state, r))} mi${r.long ? ' long run' : ' run'}</s> · skipped</span>
          <button className="btn-ghost" onClick=${function () { skipRun(r, false); }}>Undo</button>
        </div>`;
      })}
      ${!info.runs.length && !info.skipped.length && info.block === undefined && !info.rest ? html`<p className="muted" style=${{ marginTop: 0 }}>No run planned this day.</p>` : null}

      ${info.logs.length ? html`<div className="card">
        <div className="muted xs" style=${{ marginBottom: '4px' }}>Logged and planned</div>
        ${info.logs.map(function (l) { return html`<${LogRow} key=${l.id} log=${l} today=${props.today} confirm=${confirmDel === l.id}
          onDelete=${function () { if (confirmDel === l.id) { props.remove(l.id); setConfirmDel(null); } else setConfirmDel(l.id); }} />`; })}
      </div>` : null}

      ${!info.sc ? html`<button className="sc-btn" onClick=${planSolidcore}>
        <${Icon} name="flame" size=${22} /> ${date > props.today ? 'Plan Solidcore this day' : 'Log Solidcore this day'}</button>` : null}

      ${info.rest
        ? html`<div className="card block-card"><div className="row"><span className="strong">Rest day</span>
            <button className="btn-ghost" onClick=${function () { setRest(false); }}>Remove rest day</button></div>
            <div className="muted xs">No runs get moved onto this day.</div></div>`
        : info.block === undefined ? html`<div className="card">
            <div className="row"><span><span className="strong">Rest day</span><div className="muted xs">Keeps this day free. Runs won't be moved here.</div></span>
            <button className="btn-ghost" onClick=${function () { setRest(true); }}>Make rest day</button></div>
          </div>` : null}

      ${info.block !== undefined
        ? html`<div className="card block-card"><div className="row"><span><${Icon} name="ban" size=${16} /> ${info.block || "Can't run"}</span>
            <button className="btn-ghost" onClick=${function () { setBlock(false); }}>Unblock</button></div></div>`
        : !info.rest ? html`<div className="card">
            <div className="muted xs" style=${{ marginBottom: '6px' }}>Can't run this day?</div>
            <div className="row" style=${{ gap: '8px' }}>
              <input className="input" placeholder="Skiing" value=${note} onInput=${function (e) { setNote(e.target.value); }} maxLength="40" style=${{ marginTop: 0 }} />
              <button className="btn-ghost" onClick=${function () { setBlock(true); }}>Block day</button>
            </div>
            <div className="muted xs" style=${{ marginTop: '6px' }}>Runs on this day move earlier in the week, long run first, but never onto a rest day.</div>
          </div>` : null}
      <button className="btn" onClick=${function () { props.onLog({ type: 'run', date: date, mi: info.plannedMi || undefined }); }}>Log a run this day</button>
    </${Sheet}>`;
  }

  function LogRow(props) {
    var l = props.log;
    var detail;
    if (l.type === 'run') detail = miKm(l.mi) + (l.sec ? ' · ' + P.clock(l.sec) + ' · ' + P.clock(l.sec / l.mi) + ' /mi' : '');
    else detail = [l.min ? l.min + ' min' : '', l.mi ? miKm(l.mi) : '', l.type === 'solidcore' && l.date > props.today ? 'planned' : ''].filter(Boolean).join(' · ');
    return html`<div className="row logrow">
      <div><div className="strong">${TYPES[l.type]}${props.showDate ? html`<span className="muted"> · ${P.niceDate(l.date)}</span>` : null}</div>
        ${detail ? html`<div className="muted sm">${detail}</div>` : null}</div>
      <button className=${'icon-btn' + (props.confirm ? ' danger' : '')} onClick=${props.onDelete} aria-label="Delete">
        ${props.confirm ? html`<span className="sm">Delete?</span>` : html`<${Icon} name="trash" size=${18} />`}
      </button>
    </div>`;
  }

  // ---------- Log ----------
  function LogView(props) {
    var pre = props.prefill || {};
    var today = props.today;
    var s1 = useState(pre.type && pre.type !== 'run' ? 'other' : 'run'), mode = s1[0], setMode = s1[1];
    var s2 = useState(pre.date || today), date = s2[0], setDate = s2[1];
    var s3 = useState(pre.mi ? P.num(pre.mi) : ''), dist = s3[0], setDist = s3[1];
    var s4 = useState('mi'), unit = s4[0], setUnit = s4[1];
    var s5 = useState(''), time = s5[0], setTime = s5[1];
    var s6 = useState(pre.type && pre.type !== 'run' ? pre.type : null), otype = s6[0], setOtype = s6[1];
    var s7 = useState(''), dur = s7[0], setDur = s7[1];
    var s8 = useState(''), odist = s8[0], setOdist = s8[1];
    var s9 = useState({}), err = s9[0], setErr = s9[1];
    var s10 = useState(null), confirmDel = s10[0], setConfirmDel = s10[1];

    var d = parseFloat(String(dist).replace(',', '.'));
    var mi = isFinite(d) && d > 0 ? (unit === 'mi' ? d : d / P.KM) : null;
    var sec = P.parseClock(time);

    function save() {
      var e = {};
      if (!date) e.date = 'Pick a date';
      if (mode === 'run') {
        if (!mi) e.dist = 'Enter a distance';
        else if (mi > 40) e.dist = 'That looks too long. Check the distance.';
        if (time && !(sec > 0)) e.time = 'Use minutes:seconds, like 30:04';
        setErr(e);
        if (Object.keys(e).length) return;
        props.add({ id: uid(), date: date, type: 'run', mi: Math.round(mi * 100) / 100, sec: sec || null });
        props.done('Run saved: ' + miKm(mi));
      } else {
        if (!otype) e.otype = 'Pick a workout';
        var m = dur === '' ? null : parseInt(dur, 10);
        if (dur !== '' && !(m > 0 && m < 1000)) e.dur = 'Enter minutes, like 45';
        var od = odist === '' ? null : parseFloat(String(odist).replace(',', '.'));
        if (odist !== '' && !(od > 0 && od < 100)) e.odist = 'Enter a distance in miles';
        setErr(e);
        if (Object.keys(e).length) return;
        props.add({ id: uid(), date: date, type: otype, min: m, mi: od });
        var planned = otype === 'solidcore' && date > today;
        props.done(TYPES[otype] + (planned ? ' planned for ' : ' saved for ') + P.niceDate(date));
      }
    }

    var recent = props.state.logs.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, 12);

    return html`<main className="screen">
      <div className="row top"><span className="big title">Log</span></div>
      <div className="seg">
        <button className=${mode === 'run' ? 'on' : ''} onClick=${function () { setMode('run'); setErr({}); }}>Run</button>
        <button className=${mode === 'other' ? 'on' : ''} onClick=${function () { setMode('other'); setErr({}); }}>Other workout</button>
      </div>
      <label className="field"><span className="muted xs">Date</span>
        <input className="input" type="date" value=${date} onChange=${function (e) { setDate(e.target.value); setErr({}); }} />
        ${err.date ? html`<span className="err">${err.date}</span>` : null}
      </label>
      ${mode === 'run' ? html`<div>
        <div className="field">
          <div className="row"><span className="muted xs">Distance</span>
            <span className="unit"><button className=${unit === 'mi' ? 'on' : ''} onClick=${function () { setUnit('mi'); }}>mi</button><button className=${unit === 'km' ? 'on' : ''} onClick=${function () { setUnit('km'); }}>km</button></span></div>
          <div className="row" style=${{ justifyContent: 'flex-start', gap: '10px' }}>
            <input className="input big-input" inputMode="decimal" placeholder="3.1" value=${dist} onInput=${function (e) { setDist(e.target.value); setErr({}); }} />
            <span className="muted">${mi ? (unit === 'mi' ? P.km(mi) + ' km' : P.num(mi) + ' mi') : unit}</span>
          </div>
          ${err.dist ? html`<span className="err">${err.dist}</span>` : null}
        </div>
        <label className="field"><span className="muted xs">Time (optional)</span>
          <input className="input big-input" inputMode="numeric" placeholder="30:04" value=${time} onInput=${function (e) { setTime(e.target.value); setErr({}); }} />
          ${err.time ? html`<span className="err">${err.time}</span>` : null}
        </label>
        <div className="card pace">
          <div className="muted xs">Pace</div>
          ${mi && sec > 0
            ? html`<div><span className="big pk" style=${{ fontSize: '34px' }}>${P.clock(sec / mi)}</span> <span className="muted">/mi</span>
                 <span className="big" style=${{ fontSize: '34px', marginLeft: '14px' }}>${P.clock(sec / (mi * P.KM))}</span> <span className="muted">/km</span></div>`
            : html`<div className="muted sm">Enter distance and time to see your pace</div>`}
        </div>
      </div>` : html`<div>
        <div className="field"><span className="muted xs">Workout</span>
          <div className="chips">${OTHER_TYPES.map(function (t) {
            return html`<button key=${t} className=${'chip-btn' + (otype === t ? (t === 'solidcore' ? ' on-or' : ' on') : '')} onClick=${function () { setOtype(t); setErr({}); }}>
              ${t === 'solidcore' ? html`<${Icon} name="flame" size=${14} /> ` : null}${TYPES[t]}</button>`;
          })}</div>
          ${err.otype ? html`<span className="err">${err.otype}</span>` : null}
        </div>
        ${otype === 'solidcore' && date > today ? html`<div className="muted sm" style=${{ marginBottom: '10px' }}>Future date: this is saved as a planned class.</div>` : null}
        <label className="field"><span className="muted xs">Minutes (optional)</span>
          <input className="input" inputMode="numeric" placeholder="45" value=${dur} onInput=${function (e) { setDur(e.target.value); setErr({}); }} />
          ${err.dur ? html`<span className="err">${err.dur}</span>` : null}
        </label>
        ${otype === 'walk' || otype === 'incline' ? html`<label className="field"><span className="muted xs">Miles (optional)</span>
          <input className="input" inputMode="decimal" placeholder="2" value=${odist} onInput=${function (e) { setOdist(e.target.value); setErr({}); }} />
          ${err.odist ? html`<span className="err">${err.odist}</span>` : null}
        </label>` : null}
      </div>`}
      <button className="btn" onClick=${save}>Save</button>

      ${recent.length ? html`<div style=${{ marginTop: '24px' }}>
        <div className="strong" style=${{ marginBottom: '6px' }}>Recent</div>
        <div className="card">${recent.map(function (l) {
          return html`<${LogRow} key=${l.id} log=${l} today=${today} showDate=${true} confirm=${confirmDel === l.id}
            onDelete=${function () { if (confirmDel === l.id) { props.remove(l.id); setConfirmDel(null); } else setConfirmDel(l.id); }} />`;
        })}</div>
      </div>` : null}
    </main>`;
  }

  // ---------- Stats ----------
  function Stats(props) {
    var state = props.state, idx = props.idx, today = props.today;
    var runs = state.logs.filter(function (l) { return l.type === 'run' && l.date <= today; });
    var totalMi = sum(runs.map(function (l) { return l.mi; }));
    var timed = runs.filter(function (l) { return l.sec; });
    var tMi = sum(timed.map(function (l) { return l.mi; })), tSec = sum(timed.map(function (l) { return l.sec; }));
    var longest = runs.reduce(function (m, l) { return Math.max(m, l.mi); }, 0);
    var totals = P.WEEKS.map(function (w) { return weekTotals(state, idx, w); });
    var max = Math.max.apply(null, totals.map(function (t) { return Math.max(t.planned, t.actual); }));
    var cur = P.weekIndexOf(today);
    if (today > P.RACE) cur = P.WEEKS.length - 1;

    var ramp = null;
    if (cur >= 1) {
      var prev = totals[cur - 1].actual, plan = totals[cur].planned;
      if (prev > 0) ramp = { prev: prev, plan: plan, pct: Math.round(100 * (plan - prev) / prev) };
    }
    var jumps = [];
    for (var k = 1; k <= cur; k++) {
      var a = totals[k - 1].actual, b = totals[k].actual;
      if (a > 0 && b > a * 1.15) jumps.push({ w: P.WEEKS[k], pct: Math.round(100 * (b - a) / a) });
    }

    var ym = today.slice(0, 7);
    var monthOther = {};
    state.logs.forEach(function (l) {
      if (l.type !== 'run' && l.date.slice(0, 7) === ym && l.date <= today) {
        var o = monthOther[l.type] = monthOther[l.type] || { n: 0, min: 0 };
        o.n++; o.min += l.min || 0;
      }
    });
    var otherKeys = Object.keys(monthOther);

    return html`<main className="screen">
      <div className="row top"><span className="big title">Stats</span></div>
      <div className="grid2">
        <div className="card"><div className="muted xs">Total run</div><div><span className="big" style=${{ fontSize: '34px' }}>${P.num(totalMi)}</span> mi</div><div className="muted sm">${P.km(totalMi)} km · ${runs.length} runs</div></div>
        <div className="card"><div className="muted xs">Average pace</div>
          ${tMi ? html`<div><span className="big" style=${{ fontSize: '34px' }}>${P.clock(tSec / tMi)}</span> /mi</div><div className="muted sm">${P.clock(tSec / (tMi * P.KM))} /km</div>` : html`<div className="muted sm" style=${{ marginTop: '6px' }}>Log a run with a time</div>`}
        </div>
        <div className="card"><div className="muted xs">Longest run</div><div><span className="big" style=${{ fontSize: '34px' }}>${P.num(longest)}</span> mi</div><div className="muted sm">${P.km(longest)} km</div></div>
        <div className="card"><div className="muted xs">Plan done</div><div><span className="big pk" style=${{ fontSize: '34px' }}>${Math.round(100 * totalMi / sum(totals.map(function (t) { return t.planned; })))}%</span></div><div className="muted sm">of all planned miles</div></div>
      </div>

      <div className="card">
        <div className="row"><span className="strong">Weekly miles</span>
          <span className="legend" style=${{ margin: 0 }}><span><i className="sw" style=${{ background: 'var(--pink)' }}></i>done</span><span><i className="sw sw-out"></i>plan</span></span></div>
        <div className="chart">${totals.map(function (t, i) {
          return html`<div key=${i} className=${'col' + (i === cur ? ' cur' : '')} title=${P.WEEKS[i].label + ': ' + P.num(t.actual) + ' / ' + P.num(t.planned) + ' mi'}>
            <div className="plan" style=${{ height: (100 * t.planned / max) + '%' }}></div>
            <div className="act" style=${{ height: (100 * Math.min(t.actual, max) / max) + '%' }}></div>
          </div>`;
        })}</div>
        <div className="chart-x">${totals.map(function (t, i) {
          var lab = i === 0 ? 'S1' : (i >= 2 && (i - 1) % 5 === 0) || i === 2 ? String(i - 1) : i === P.WEEKS.length - 1 ? 'R' : '';
          return html`<span key=${i}>${lab}</span>`;
        })}</div>
        <div className="muted xs" style=${{ marginTop: '6px' }}>Peak plan week: ${P.num(Math.max.apply(null, totals.map(function (t) { return t.planned; })))} mi · ${P.km(Math.max.apply(null, totals.map(function (t) { return t.planned; })))} km</div>
      </div>

      <div className=${'card' + (ramp && ramp.pct > 15 ? ' note-or' : '')}>
        <div className="strong">Mileage check</div>
        ${ramp
          ? html`<div className="sm">This week's plan is ${P.num(ramp.plan)} mi, ${ramp.pct >= 0 ? '+' : ''}${ramp.pct}% vs. the ${P.num(ramp.prev)} mi you ran last week.
              ${ramp.pct > 15 ? ' That is a big step up. Keep the runs easy, or trim one.' : ' That is a gentle step.'}</div>`
          : html`<div className="muted sm">Compares this week's plan with what you actually ran last week, and flags jumps over 15%.</div>`}
        ${jumps.length ? html`<div className="sm" style=${{ marginTop: '6px' }}>Big jumps so far: ${jumps.map(function (j) { return j.w.label + ' (+' + j.pct + '%)'; }).join(', ')}</div>` : null}
      </div>

      <div className="card">
        <div className="strong">Other workouts · ${P.MONTHS_LONG[P.fromISO(today).getMonth()]}</div>
        ${otherKeys.length
          ? otherKeys.map(function (t) { return html`<div key=${t} className="row logrow"><span>${TYPES[t]}</span><span className="muted sm">${monthOther[t].n}×${monthOther[t].min ? ' · ' + monthOther[t].min + ' min' : ''}</span></div>`; })
          : html`<div className="muted sm">Walks, skiing, weights and Solidcore you log show up here.</div>`}
      </div>
    </main>`;
  }

  // ---------- Settings ----------
  function Settings(props) {
    var state = props.state;
    var rs = useState(false), confirmReset = rs[0], setConfirmReset = rs[1];
    var fileRef = useRef(null);

    function exportData() {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bridges131-backup-' + P.toISO(new Date()) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
    function importData(e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var s = JSON.parse(reader.result);
          var ok = s && s.version === 1 && Array.isArray(s.logs) && typeof s.moves === 'object' && typeof s.blocks === 'object' &&
            s.logs.every(function (l) { return l && typeof l.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(l.date) && TYPES[l.type]; });
          if (!ok) throw new Error('bad');
          props.update(function () { return P.migrate(withDefaults(s), props.today); });
          props.toast('Backup restored');
          props.onClose();
        } catch (err) { props.toast("That file isn't a backup from this app"); }
      };
      reader.readAsText(f);
      e.target.value = '';
    }

    return html`<${Sheet} title="Settings" onClose=${props.onClose}>
      <div className="card">
        <div className="strong">Your week</div>
        <div className="muted sm">Runs Tue and Thu (Tue, Wed and Thu from week 7) · long run Saturday · Solidcore Sunday · Monday and Friday free.
          Move any single run from the Plan tab.</div>
      </div>
      <div className="card">
        <div className="strong">Backup</div>
        <div className="muted sm" style=${{ marginBottom: '8px' }}>Your data lives only on this phone. Export a backup now and then.</div>
        <div className="row" style=${{ gap: '8px' }}>
          <button className="btn-ghost grow" onClick=${exportData}>Export backup</button>
          <button className="btn-ghost grow" onClick=${function () { fileRef.current.click(); }}>Restore backup</button>
          <input ref=${fileRef} type="file" accept="application/json,.json" style=${{ display: 'none' }} onChange=${importData} />
        </div>
      </div>
      <div className="card">
        <div className="strong">Start over</div>
        <div className="muted sm" style=${{ marginBottom: '8px' }}>Deletes all logs, moves and blocked days.</div>
        <button className=${'btn-ghost' + (confirmReset ? ' danger' : '')} onClick=${function () {
          if (!confirmReset) { setConfirmReset(true); return; }
          props.update(function () { return P.initialState(props.today); });
          props.toast('Started over'); props.onClose();
        }}>${confirmReset ? 'Tap again to delete everything' : 'Reset app'}</button>
      </div>
      <div className="muted xs center">Starts Mon, Jan 4, 2027 · Race Sun, Jun 6, 2027</div>
    </${Sheet}>`;
  }

  // ---------- App ----------
  function App() {
    var today = useMemo(getToday, []);
    var st = useState(load), state = st[0], setState = st[1];
    var tb = useState('today'), tab = tb[0], setTab = tb[1];
    var pf = useState(null), prefill = pf[0], setPrefill = pf[1];
    var dy = useState(null), day = dy[0], setDay = dy[1];
    var se = useState(false), settings = se[0], setSettings = se[1];
    var ts = useState(null), toast = ts[0], setToast = ts[1];
    var lk = useState(0), logKey = lk[0], setLogKey = lk[1];
    var idx = useMemo(function () { return buildIndex(state); }, [state]);

    useEffect(function () {
      try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { showToast("Couldn't save. Export a backup."); }
    }, [state]);
    useEffect(function () { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); }, []);

    var timer = useRef(null);
    function showToast(msg) {
      setToast(msg);
      clearTimeout(timer.current);
      timer.current = setTimeout(function () { setToast(null); }, 2600);
    }
    function update(fn) { setState(function (s) { return fn(s); }); }
    function add(log) { update(function (s) { return Object.assign({}, s, { logs: s.logs.concat([log]) }); }); }
    function remove(id) { update(function (s) { return Object.assign({}, s, { logs: s.logs.filter(function (l) { return l.id !== id; }) }); }); }
    function openLog(p) { setPrefill(p); setLogKey(logKey + 1); setDay(null); setTab('log'); window.scrollTo(0, 0); }
    function go(t) { if (t === 'log') { setPrefill(null); setLogKey(logKey + 1); } setTab(t); window.scrollTo(0, 0); }

    var common = { state: state, idx: idx, today: today, update: update, toast: showToast };
    var screen;
    if (tab === 'today') screen = html`<${Today} ...${common} onLog=${openLog} onDay=${setDay} onSettings=${function () { setSettings(true); }} />`;
    else if (tab === 'plan') screen = html`<${PlanView} ...${common} onDay=${setDay} />`;
    else if (tab === 'log') screen = html`<${LogView} key=${logKey} ...${common} prefill=${prefill} add=${add} remove=${remove}
      done=${function (msg) { showToast(msg); setTab('today'); window.scrollTo(0, 0); }} />`;
    else screen = html`<${Stats} ...${common} />`;

    var tabs = [['today', 'home', 'Today'], ['plan', 'calendar', 'Plan'], ['log', 'plus', 'Log'], ['stats', 'chart', 'Stats']];
    return html`<div className="app">
      ${screen}
      <nav className="tabs">${tabs.map(function (t) {
        return html`<button key=${t[0]} className=${tab === t[0] ? 'on' : ''} onClick=${function () { go(t[0]); }}>
          <${Icon} name=${t[1]} size=${22} /><span>${t[2]}</span></button>`;
      })}</nav>
      ${day ? html`<${DaySheet} ...${common} date=${day} add=${add} remove=${remove} onLog=${openLog} onClose=${function () { setDay(null); }} />` : null}
      ${settings ? html`<${Settings} ...${common} onClose=${function () { setSettings(false); }} />` : null}
      ${toast ? html`<div className="toast" role="status">${toast}</div>` : null}
    </div>`;
  }

  ReactDOM.createRoot(document.getElementById('root')).render(html`<${App} />`);
})();
