// 🗣️ Talk of the Town: whatever the group chat is arguing about, backed by live numbers.
// Topics are configured per league below; every number (and the verdict) is recomputed from
// Sleeper each time, so the take stays honest if the trade swings the other way.
import { avatarUrl } from "./sleeper.js?v=20261130091923";
import { personaFor } from "./personas.js?v=20261130091923";
import { teamsThrough } from "./newsletter.js?v=20261130091923";
import { esc, f1, rec, seeded } from "./util.js?v=20261130091923";

// league_id -> topics. A topic shows on newsletters (recap or preview) for weeks `from`..`to`.
export const TOPICS = {
  "1357386752737697792": [
    // Vic ⇄ Forrest: Saquon Barkley + Nico Collins (+ Mike Washington Jr.) for Chase Brown + Garrett Wilson.
    { type: "trade", week: 9, owners: ["vicroe", "superforrest"], names: { vicroe: "Vic", superforrest: "Forrest" }, from: 11, to: 13 },
  ],
};

export const topicsFor = (leagueId, W) => (TOPICS[leagueId] || []).filter((t) => W >= t.from && W <= t.to);

const pick = (arr, key) => arr[Math.floor(seeded(key)() * arr.length)];

const LINES = {
  intro: [
    "The group chat has one topic and one topic only.",
    "If you've muted the group chat this week, here's what you missed.",
    "Nobody in the group chat can stop talking about it, so here are the receipts.",
  ],
  winner: [
    "So far, {W} is winning this thing. Their side has put up <b>{a}</b> points to {L}'s <b>{b}</b>.",
    "Scoreboard check: {W}'s haul has scored <b>{a}</b> since the deal, {L}'s side <b>{b}</b>. Advantage {W}.",
  ],
  close: [
    "On raw points it's closer than the group chat thinks ({a} to {b}), but {W} is the one cashing it in.",
  ],
  recordUp: [
    "{T} was <b>{pre}</b> before the trade and is <b>{post}</b> since. That's not a coincidence, that's a heist.",
    "{T} went <b>{post}</b> after the trade (was {pre}). The vibes have been immaculate.",
  ],
  recordFlat: [
    "{T} is <b>{post}</b> since the trade (was {pre}).",
  ],
};

/** Weeks a player was on `rid`'s roster from `fromWeek` through `through`, with points. */
function stint(pid, rid, allWeeks, fromWeek, through) {
  const out = [];
  for (let w = fromWeek; w <= through; w++) {
    const r = (allWeeks[w] || []).find((x) => x.roster_id === rid);
    if (!r?.players?.includes(pid)) continue;
    out.push({ w, pts: r.players_points?.[pid] ?? 0, started: (r.starters || []).includes(pid) });
  }
  return out;
}

/** Same player's games for whoever had him, before the trade. */
function before(pid, allWeeks, until) {
  const out = [];
  for (let w = 1; w < until; w++) {
    const r = (allWeeks[w] || []).find((x) => x.players?.includes(pid));
    if (r) out.push({ w, pts: r.players_points?.[pid] ?? 0 });
  }
  return out;
}

const avg = (gs) => { const p = gs.filter((g) => g.pts > 0); return p.length ? p.reduce((t, g) => t + g.pts, 0) / p.length : 0; };

const SWING = [
  "{n} has gone {seq}. Good luck setting a lineup around that.",
  "{n} since the trade: {seq}. Flip a coin before you start him.",
  "{n} has put up {seq}. A weekly headache with a jersey number.",
];

/** One-line read on a player: boom-bust, heating up, cooling off, steady, or a bench throw-in. */
function readOn(name, since, pre, seen) {
  const played = since.filter((g) => g.pts > 0);
  const a = avg(since), b = avg(pre);
  if (!played.length) return { tag: "⏳ TBD", text: `${name} hasn't scored for his new team yet.` };
  if (!since.some((g) => g.started) && a < 8) return { tag: "🪑 Throw-in", text: `${name} has been a bench throw-in so far (${f1(a)} a game). Nobody's talking about him.` };
  const hi = Math.max(...played.map((g) => g.pts)), lo = Math.min(...played.map((g) => g.pts));
  const byes = since.length - played.length;
  const cooling = b && a <= b * 0.8;
  if (played.length >= 2 && lo / hi < 0.45) {
    const n = seen.swing = (seen.swing || 0) + 1;
    const nums = played.map((g) => `<b>${f1(g.pts)}</b>`);
    const seq = nums.length > 2 ? `${nums.slice(0, -1).join(", ")}, then ${nums.at(-1)}` : nums.join(", then ");
    return { tag: "🎢 Boom or bust", cls: "bad", text: SWING[(n - 1) % SWING.length].replace("{n}", name).replace("{seq}", seq)
      + (cooling ? ` He was averaging ${f1(b)} before the trade; it's ${f1(a)} since.` : "") };
  }
  if (b && a >= b * 1.25) {
    return { tag: "🔥 Heating up", cls: "good", text: `${name} is averaging <b>${f1(a)}</b> since the trade, up from ${f1(b)} before it.${byes ? " (Bye week not counted.)" : ""}` };
  }
  if (cooling) {
    return { tag: "🧊 Cooling off", cls: "bad", text: `${name} is down to <b>${f1(a)}</b> a game since the trade, from ${f1(b)} before. Not what you trade for.` };
  }
  if (played.length >= 2 && lo / hi >= 0.6) {
    return { tag: "✅ Steady", cls: "good", text: `${name} has been reliable: <b>${f1(a)}</b> a game, never below ${f1(lo)}.` };
  }
  return { tag: "😐 Fine", text: `${name} is at <b>${f1(a)}</b> a game since the trade, about what he was before (${f1(b)}).` };
}

/**
 * Build the Talk of the Town section.
 * d: { topics, trades (complete trade transactions for the topic weeks), teams, allWeeks, through, players }
 */
export function buildTownTalk(d) {
  const { teams, allWeeks, through, players } = d;
  const done = d.done ?? through, live = d.live && through >= d.live ? d.live : null;
  const byOwner = new Map(teams.map((t) => [String(t.owner).toLowerCase(), t]));
  const byRoster = new Map(teams.map((t) => [t.rosterId, t]));
  const pname = (pid) => players[pid]?.name || pid;
  const av = (t) => { const u = avatarUrl(t?.avatar); return u ? `<img class="av" src="${u}" alt="" loading="lazy">` : `<span class="av ph"></span>`; };

  const cards = [], tldr = [];
  for (const topic of d.topics) {
    if (topic.type !== "trade") continue;
    const [A, B] = topic.owners.map((o) => byOwner.get(o.toLowerCase()));
    if (!A || !B) continue;
    const trade = d.trades.find((t) => t.leg === topic.week && t.roster_ids.includes(A.rosterId) && t.roster_ids.includes(B.rosterId));
    if (!trade) continue;

    // First week the new owners actually had the players.
    const got = (rid) => Object.entries(trade.adds || {}).filter(([, r]) => r === rid).map(([pid]) => pid);
    let first = through + 1;
    for (const side of [A, B]) for (const pid of got(side.rosterId)) {
      const s = stint(pid, side.rosterId, allWeeks, topic.week, through);
      if (s.length) first = Math.min(first, s[0].w);
    }
    if (first > through) continue; // no games since the trade yet

    const seen = {};
    const sides = [A, B].map((t) => {
      const ps = got(t.rosterId).map((pid) => {
        const since = stint(pid, t.rosterId, allWeeks, first, through);
        const pre = before(pid, allWeeks, first);
        return { pid, since, pre, total: since.reduce((s, g) => s + g.pts, 0), read: readOn(`<b>${esc(pname(pid))}</b>`, since, pre, seen) };
      }).sort((x, y) => y.total - x.total);
      const recPre = teamsThrough(teams, allWeeks, first - 1).find((x) => x.rosterId === t.rosterId);
      const recNow = teamsThrough(teams, allWeeks, Math.max(done, first - 1)).find((x) => x.rosterId === t.rosterId);
      const post = { w: recNow.wins - recPre.wins, l: recNow.losses - recPre.losses, t: recNow.ties - recPre.ties };
      return { t, ps, total: ps.reduce((s, p) => s + p.total, 0), recPre, post };
    });
    const [win, lose] = sides[0].total >= sides[1].total ? sides : [sides[1], sides[0]];
    const key = `town-${trade.transaction_id}-${through}`;
    const Tn = (s) => `<b>${esc(s.t.team)}</b>`;
    const nick = (s) => topic.names?.[String(s.t.owner).toLowerCase()] || personaFor(s.t.owner)?.nick || s.t.owner;
    const vars = { W: Tn(win), L: Tn(lose), a: f1(win.total), b: f1(lose.total) };
    const fillIn = (s) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

    const story = [pick(LINES.intro, key + "i")];
    story.push(fillIn(pick(win.total - lose.total < 10 ? LINES.close : LINES.winner, key + "w")));
    const recLine = (s) => {
      const pre = rec(s.recPre.wins, s.recPre.losses, s.recPre.ties), post = rec(s.post.w, s.post.l, s.post.t);
      const pool = s.post.w > s.post.l ? LINES.recordUp : LINES.recordFlat;
      return pick(pool, key + s.t.rosterId).replace("{T}", Tn(s)).replace("{pre}", pre).replace("{post}", post);
    };
    story.push(recLine(win));
    if (lose.post.w >= lose.post.l && lose.post.w) story.push(`To be fair, ${Tn(lose)} is ${rec(lose.post.w, lose.post.l, lose.post.t)} since too, so nobody's crying yet.`);
    const loserPersona = personaFor(lose.t.owner);
    if (loserPersona?.tradeLoss?.length) story.push(pick(loserPersona.tradeLoss, key + "p"));

    const weeks = [];
    for (let w = first; w <= through; w++) weeks.push(w);
    const sideHtml = (s, label) => `<div class="tt-side ${s === win ? "won" : ""}">
      <div class="tt-team">${av(s.t)}<div><b>${esc(s.t.team)}</b><div class="dim">${esc(nick(s))} ${label}</div></div>
        ${s === win ? `<span class="chip ok">Winning</span>` : ""}</div>
      ${s.ps.map((p) => `<div class="tt-player">
        <div class="tt-ph"><b>${esc(pname(p.pid))}</b> <span class="dim">${esc(players[p.pid]?.pos || "")}${players[p.pid]?.team ? " · " + esc(players[p.pid].team) : ""}</span>
          ${p.read.tag ? `<span class="tt-tag ${p.read.cls || ""}">${p.read.tag}</span>` : ""}</div>
        <div class="tt-weeks">${weeks.map((w) => { const g = p.since.find((x) => x.w === w); return `<span class="tt-wk${g && !g.started ? " bench" : ""}${w === live ? " live" : ""}" title="${g && !g.started ? "on the bench" : w === live ? "in progress" : ""}"><i>Wk ${w}${w === live ? " 🔴" : ""}</i>${g ? (g.pts ? f1(g.pts) : w === live ? "…" : "–") : "–"}</span>`; }).join("")}<span class="tt-wk tot"><i>Total</i>${f1(p.total)}</span></div>
        <p class="tt-read">${p.read.text}</p>
      </div>`).join("")}
      <div class="tt-sum">Side total since the trade: <b>${f1(s.total)}</b></div>
    </div>`;

    const top = win.ps[0];
    tldr.push(`🗣️ Talk of the town: ${Tn(win)} is winning the ${esc(nick(win))}–${esc(nick(lose))} trade${top?.total ? `, led by <b>${esc(pname(top.pid))}</b>` : ""}`);
    cards.push(`<div class="tt-card">
      <div class="tt-kicker">The trade everyone's talking about · Week ${topic.week}</div>
      <p class="pv-story">${story.join(" ")}</p>
      <div class="tt-grid">${sideHtml(sides[0], "got")}${sideHtml(sides[1], "got")}</div>
      <p class="note">Points while on the new team, weeks ${first}–${through}${live ? ` (🔴 Week ${live} is live; "…" = hasn't played yet)` : ""}. Bench weeks are faded; "–" means a bye or a zero.</p>
    </div>`);
  }
  if (!cards.length) return { html: "", tldr: [] };
  return { html: `<section class="nl-section"><h3>🗣️ Talk of the Town</h3>${cards.join("")}</section>`, tldr };
}
