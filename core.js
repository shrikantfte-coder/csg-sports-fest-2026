/* Shared logic for the CSG Sports Fest site and the admin page.
   - Fills "Winner of M01" style slots from the winners already entered.
   - Fills "1st / 2nd in Round Robin" once the carrom round robin is complete.
   - Fills badminton "Winner Group A" / "Runner-up Group B" / "3rd Place Group A" / "Winner SF Group 1" slots.
   - Builds standings tables and finds champions from match winners.
   A match stores its winner as "a" (team/player 1), "b" (team/player 2) or "draw". */
window.Fest = (() => {
  const norm = s => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "").replace(/h/g, "");
  // Group ids ("A", "H", "1", "SF 1") are compared without the name rules above ("H" must not become "").
  const gkey = s => String(s ?? "").toLowerCase().replace(/\s+/g, "");
  const isTBD = s => /^(winner of|loser of|1st in|2nd in|3rd in|4th in)\b|^(winner|runner-up|3rd place)\s+(sf\s+)?group\s/i.test(String(s ?? "").trim());
  const PLACES = { "winner": 0, "runner-up": 1, "3rd place": 2 };
  const LISTS = ["tt", "carrom", "chess", "cricketFixtures", "volleyballFixtures", "badminton"];
  const POINTS = {
    tt: { w: 1, d: 0, l: 0 },
    carrom: { w: 2, d: 1, l: 0 },
    chess: { w: 1, d: 0.5, l: 0 },
    cricketFixtures: { w: 2, d: 1, l: 0 },
    volleyballFixtures: { w: 2, d: 0, l: 0 },
    badminton: { w: 1, d: 0, l: 0 },
  };
  const idOf = (key, r) => key === "chess" ? String(r.no ?? "") : String(r.id ?? "");
  const stageOf = (key, r) => String((key === "tt" || key === "badminton" ? (r.stage || "League") : key === "carrom" || key === "chess" ? r.round : r.stage) || "").trim();
  const isFinal = (key, r) => /^final$/i.test(stageOf(key, r));
  const isKnockout = (key, r) => /final|semi|quarter|knock|qualif|elimin|^r\d$|^sf$|^qf$/i.test(stageOf(key, r)) && !/^rr$|round robin/i.test(stageOf(key, r));
  const isRR = (key, r) => key === "carrom" && /^(rr|round robin)$/i.test(stageOf(key, r));
  const hasWinner = r => r.winner === "a" || r.winner === "b" || r.winner === "draw";

  // A match counts only when both sides are real names and a winner is set.
  const decided = m => hasWinner(m) && !!m.A && !!m.B && !isTBD(m.A) && !isTBD(m.B);

  function table(matches, participants = [], pts = { w: 1, d: 0.5, l: 0 }) {
    const rows = new Map();
    const row = n => {
      const k = norm(n);
      if (!rows.has(k)) rows.set(k, { name: n, p: 0, w: 0, d: 0, l: 0, pts: 0 });
      return rows.get(k);
    };
    participants.forEach(row);
    matches.forEach(m => {
      if (!m.A || !m.B || isTBD(m.A) || isTBD(m.B)) return;
      const a = row(m.A), b = row(m.B);
      if (!decided(m)) return;
      if (m.winner === "draw") { a.p++; b.p++; a.d++; b.d++; a.pts += pts.d; b.pts += pts.d; return; }
      const W = m.winner === "a" ? a : b, L = m.winner === "a" ? b : a;
      W.p++; L.p++; W.w++; L.l++; W.pts += pts.w; L.pts += pts.l;
    });
    return [...rows.values()].sort((x, y) => y.pts - x.pts || y.w - x.w || x.l - y.l || x.name.localeCompare(y.name));
  }

  // Group table with places (used by badminton groups). Players level on points are split by
  // their head-to-head result when exactly two are level; three or more level stay unsettled
  // (row.firm = false), so the organiser types the name in. complete = every match has a winner.
  function rank(matches, participants = [], pts = { w: 1, d: 0, l: 0 }) {
    // A match marked "No show by both" (and no winner) counts for nobody and doesn't hold the group up.
    matches = matches.filter(m => hasWinner(m) || !/^no show/i.test(String(m.result || "").trim()));
    const rows = table(matches, participants, pts);
    const complete = matches.length > 0 && matches.every(decided);
    const h2h = (x, y) => {
      const m = matches.find(m => decided(m) && m.winner !== "draw" &&
        ((norm(m.A) === norm(x.name) && norm(m.B) === norm(y.name)) || (norm(m.A) === norm(y.name) && norm(m.B) === norm(x.name))));
      return m ? norm(m.winner === "a" ? m.A : m.B) : null;
    };
    for (let i = 0; i < rows.length;) {
      let j = i; while (j + 1 < rows.length && rows[j + 1].pts === rows[i].pts) j++;
      const size = j - i + 1;
      if (size === 2) {
        const w = h2h(rows[i], rows[j]);
        if (w && w === norm(rows[j].name)) [rows[i], rows[j]] = [rows[j], rows[i]];
        rows[i].firm = rows[j].firm = complete && !!w;
      } else for (let k = i; k <= j; k++) rows[k].firm = complete && size === 1;
      i = j + 1;
    }
    return { rows, complete };
  }

  function resolve(D) {
    const lists = {};
    let rr = null;
    LISTS.forEach(key => {
      const raw = D[key] || [];
      const byId = new Map(raw.map(r => [norm(idOf(key, r)), r]));
      let rrState = null, rrBusy = false;
      const rrTable = () => {
        if (rrState || rrBusy) return rrState;
        rrBusy = true;
        const ms = raw.filter(r => isRR(key, r)).map(r => ({ ...r, A: name(r.a), B: name(r.b) }));
        const known = ms.filter(m => !isTBD(m.A) && !isTBD(m.B));
        const rows = table(ms, [], POINTS[key]);
        const complete = ms.length > 0 && ms.every(decided);
        // 1st and 2nd are only filled in when nobody is level on points with 2nd place.
        const settled = complete && (rows.length < 3 || rows[1].pts > rows[2].pts);
        rrState = { rows, complete, settled, any: known.length > 0, matches: ms };
        rrBusy = false;
        return rrState;
      };
      const ranks = new Map();   // one table per event + group, worked out once
      const groupRank = (ev, g, depth) => {
        const k = ev + "|" + gkey(g);
        if (ranks.has(k)) return ranks.get(k) || { rows: [], complete: false };
        ranks.set(k, null);   // guards against a group that refers to itself
        const ms = raw.filter(r => String(r.event || "") === ev && gkey(r.group) === gkey(g))
          .map(r => ({ ...r, A: name(r.a, depth + 1, r), B: name(r.b, depth + 1, r) }));
        const t = rank(ms, [], POINTS[key]);
        ranks.set(k, t);
        return t;
      };
      function name(s, depth = 0, row = {}) {
        s = String(s ?? "").trim();
        if (depth > 30) return s;
        let g = /^(winner|runner-up|3rd place)\s+(sf\s+)?group\s+(\S+)$/i.exec(s);
        if (g) {
          // Badminton style "Winner Group A", "Runner-up Group B", "3rd Place Group A", "Winner SF Group 1",
          // looked up within the same event (WS, WD ...).
          const t = groupRank(String(row.event || ""), (g[2] ? "SF " : "") + g[3], depth);
          const r = t.rows[PLACES[g[1].toLowerCase()]];
          return r && r.firm ? r.name : s;
        }
        let m = /^(winner|loser) of\s+(.+)$/i.exec(s);
        if (m) {
          const r = byId.get(norm(m[2]));
          if (!r || (r.winner !== "a" && r.winner !== "b")) return s;
          const loser = r.winner === "a" ? "b" : "a";
          const want = m[1].toLowerCase() === "winner" ? r.winner : loser;
          const next = name(r[want], depth + 1, r);
          const other = name(r[want === "a" ? "b" : "a"], depth + 1, r);
          return isTBD(next) || isTBD(other) ? s : next;
        }
        m = /^(1st|2nd|3rd|4th)\s+in\s+(group\s+\S+)$/i.exec(s);
        if (m) {
          // Group stage (e.g. volleyball "Group A"): filled in once every group match has a winner
          // and nobody is level on points with that place.
          const g = norm(m[2]);
          const ms = raw.filter(r => norm(stageOf(key, r)) === g).map(r => ({ ...r, A: r.a, B: r.b }));
          const rows = table(ms, [], POINTS[key]);
          const i = parseInt(m[1], 10) - 1;
          const clear = rows[i] && (!rows[i - 1] || rows[i - 1].pts > rows[i].pts) && (!rows[i + 1] || rows[i + 1].pts < rows[i].pts);
          return ms.length && ms.every(decided) && clear ? rows[i].name : s;
        }
        m = /^(1st|2nd)\s+in\s+round\s*robin$/i.exec(s);
        if (m) {
          const t = rrTable();
          if (!t || !t.settled) return s;
          const row = t.rows[m[1].toLowerCase() === "1st" ? 0 : 1];
          return row ? row.name : s;
        }
        return s;
      }
      lists[key] = raw.map((r, i) => ({ ...r, idx: i, A: name(r.a, 0, r), B: name(r.b, 0, r) }));
      if (key === "carrom") rr = rrTable();
    });
    const champions = [];
    LISTS.forEach(key => lists[key].forEach(r => {
      if (isFinal(key, r) && decided(r) && r.winner !== "draw") {
        champions.push({ key, event: key === "tt" || key === "badminton" ? r.event : "", name: r.winner === "a" ? r.A : r.B });
      }
    }));
    return { lists, rr, champions };
  }

  // Players who only ever meet each other form one pool (used for table tennis league groups).
  function pools(matches) {
    const parent = new Map();
    const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
    const order = [];
    matches.forEach(m => {
      if (!m.A || !m.B || isTBD(m.A) || isTBD(m.B)) return;
      const a = norm(m.A), b = norm(m.B);
      [a, b].forEach(k => { if (!parent.has(k)) { parent.set(k, k); order.push(k); } });
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent.set(rb, ra);
    });
    const groups = new Map();
    order.forEach(k => { const r = find(k); if (!groups.has(r)) groups.set(r, new Set()); groups.get(r).add(k); });
    return [...groups.values()].map(set => matches.filter(m => set.has(norm(m.A)) || set.has(norm(m.B))));
  }

  return { norm, gkey, isTBD, decided, hasWinner, resolve, table, rank, pools, POINTS, LISTS, isFinal, isKnockout, stageOf, idOf };
})();
