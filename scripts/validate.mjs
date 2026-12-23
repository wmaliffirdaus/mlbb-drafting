// Rules every data file must pass before the app is allowed to use it. Returns a list of problems.
export function validate(b) {
  const bad = []; const ok = (c, m) => { if (!c) bad.push(m); };
  const ids = new Set(b.heroes.map((h) => h.id));
  ok(b.heroes.length >= 134, `only ${b.heroes.length} heroes`);
  ok(ids.size === b.heroes.length, 'duplicate hero ids');
  // Match-length win rates are noisy, so perfect agreement is not expected. Random would give 0.5 and
  // a flipped sign about 0.18 (first run: 1080 of 1310 rows, 0.82).
  ok(b.meta.checks.signAgreement > 0.7, `matchup direction unclear (${b.meta.checks.signAgreement})`);
  for (const [rank, rows] of Object.entries(b.stats)) {
    ok(Object.keys(rows).length >= b.heroes.length * 0.95, `${rank}: stats for only ${Object.keys(rows).length} heroes`);
    for (const [id, [w, p, n]] of Object.entries(rows)) ok(w > 0.2 && w < 0.8 && p >= 0 && p <= 1 && n >= 0 && n <= 1, `${rank}/${id}: rate out of range (${w}, ${p}, ${n})`);
  }
  const { vs, mate } = b.matrix;
  let skew = 0, cells = 0;
  vs.forEach((row, i) => row.forEach((v, j) => { if (v !== null && vs[j][i] !== null) { cells++; if (Math.abs(v + vs[j][i]) > 20) skew++; } }));
  ok(cells > b.heroes.length ** 2 * 0.8, `matchup table is ${cells} cells`);
  ok(skew / cells < 0.02, `matchup table is not symmetric (${skew})`);
  ok(mate.length === vs.length, 'teammate table size');
  for (const h of b.heroes) {
    ok(h.art, `${h.name || h.id}: no pick artwork`);
    ok(h.name && h.img && h.roles.length && h.lanes.length, `${h.name || h.id}: missing name, portrait, role or lane`);
    ok(h.good.ids.length && h.bad.ids.length, `${h.name}: no Good Against or Bad Against`);
    ok([...h.good.ids, ...h.bad.ids, ...h.pair.ids].every((i) => ids.has(i)), `${h.name}: unknown related hero`);
    const builds = Object.values(h.builds).flatMap((l) => l.builds);
    ok(builds.length, `${h.name}: no builds`);
    for (const x of builds) ok(x.items.every((i) => b.items[i]) && x.talents.every((t) => b.talents[t]) && b.spells[x.spell] && b.emblems[x.emblem], `${h.name}: build refers to unknown item, talent, spell or emblem`);
  }
  return bad;
}
