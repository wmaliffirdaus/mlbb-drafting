// Downloads the current patch's hero data and writes public/data + public/img.
//   npm run data:sync            fetch everything fresh
//   npm run data:sync -- --cache reuse responses already in .cache (for development)
//
// Source: Rone Arena API (https://arena.rone.dev), which re-serves Moonton's public hero stats.
// Nothing here invents a number. If a check fails, the script exits without touching the old data.
import { makeSheet } from './make-sheet.mjs';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { extractMechanics } from './mechanics.mjs';
import { validate } from './validate.mjs';

const HOSTS = ['https://arena.rone.dev/api', 'https://arena.fastapicloud.dev/api'];
// The API asks apps to identify themselves. Set MLBB_SYNC_UA to add your own contact details.
const UA = process.env.MLBB_SYNC_UA || 'mlbb-draft-sync/1.0';
const USE_CACHE = process.argv.includes('--cache');
const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'public/data');
const IMG = path.join(ROOT, 'public/img');
const RANKS = ['all', 'epic', 'legend', 'mythic', 'honor', 'glory'];
const LANES = { 1: 'exp', 2: 'mid', 3: 'roam', 4: 'jungle', 5: 'gold' };
const DAY = 86_400_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);

// The API allows 50 requests per 10 s. Starting one every 230 ms stays under that.
let nextSlot = 0;
async function slot() {
  const now = Date.now();
  nextSlot = Math.max(now, nextSlot + 230);
  await sleep(nextSlot - now);
}

async function api(route) {
  const file = path.join(CACHE, createHash('sha1').update(route).digest('hex') + '.json');
  if (USE_CACHE && (await exists(file))) return JSON.parse(await readFile(file, 'utf8'));
  let lastError;
  for (let attempt = 0; attempt < 6; attempt++) {
    await slot();
    try {
      const res = await fetch(HOSTS[attempt % 2] + route, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
      if (res.status === 429) { await sleep(12_000); throw new Error('HTTP 429'); }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.code !== 0) throw new Error(`API code ${json.code}: ${json.message}`);
      await mkdir(CACHE, { recursive: true });
      await writeFile(file, JSON.stringify(json.data));
      return json.data;
    } catch (e) { lastError = e; await sleep(800 * (attempt + 1)); }
  }
  throw new Error(`${route}: ${lastError.message}`);
}

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

const unwrap = (u) => { try { const x = new URL(u); return x.hostname === 'wsrv.nl' ? x.searchParams.get('url') : u; } catch { return ''; } };
const text = (s) => String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/** Moonton's tall hero picture, cut to the part the game can show in a pick slot. 1 pixel here is 3 units in src/live/layout.ts. */
const pickArt = (img) => img.resize(82, 133, { fit: 'fill' }).extract({ left: 0, top: 0, width: 82, height: 70 }).webp({ quality: 88 });
const square = (size) => (img) => img.resize(size, size, { fit: 'cover' }).webp({ quality: 80 });

async function image(url, rel, size, shape = square(size)) {
  const src = unwrap(url); const file = path.join(IMG, rel);
  if (!src) return '';
  // The source URL is part of the name so new artwork gets a new file and is never served stale.
  const name = rel + '-' + createHash('sha1').update(src).digest('hex').slice(0, 6) + '.webp';
  const target = path.join(IMG, name);
  if (!(await exists(target))) {
    let lastError;
    for (let a = 0; a < 4; a++) {
      try {
        const res = await fetch(src, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await mkdir(path.dirname(file), { recursive: true });
        await shape(sharp(Buffer.from(await res.arrayBuffer()))).toFile(target);
        lastError = null; break;
      } catch (e) { lastError = e; await sleep(700 * (a + 1)); }
    }
    if (lastError) throw new Error(`image ${src}: ${lastError.message}`);
  }
  return name;
}

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- 1. patch and time window ----------
const patches = (await api('/patches')).records.sort((a, b) => b.date - a.date);
const patch = await api(`/patches/${patches[0].version}`);
const ageDays = (Date.now() - patch.date) / DAY;
// Longest window that sits fully after the patch. 1 day is the floor on patch day.
const windowDays = [30, 15, 7, 3, 1].find((d) => d <= ageDays) ?? 1;
log(`patch ${patch.version}, ${ageDays.toFixed(1)} days old, using a ${windowDays}-day window`);

// ---------- 2. shared lists ----------
const [positions, detailed, basic, emblems, spells] = [
  (await api('/heroes/positions?size=300')).records.map((r) => r.data),
  (await api('/academy/equipment/expanded?size=300')).records.map((r) => r.data),
  (await api('/academy/equipment?size=300')).records.map((r) => r.data),
  (await api('/academy/emblems?size=100')).records.map((r) => r.data),
  (await api('/academy/spells?size=100')).records.map((r) => r.data),
];
// A few hero-only items (Floryn's lantern) appear only in the basic list.
const equipment = [...detailed, ...basic.filter((b) => !detailed.some((d) => d.equipid === b.equipid))];
const ids = positions.map((p) => p.hero_id).sort((a, b) => a - b);

const stats = {};
for (const rank of RANKS) {
  const rows = (await api(`/heroes/rank?days=${windowDays}&rank=${rank}&size=300`)).records;
  stats[rank] = Object.fromEntries(rows.map(({ data: d }) => [d.main_heroid, [d.main_hero_win_rate, d.main_hero_appearance_rate, d.main_hero_ban_rate].map((n) => round(n, 5))]));
}

// ---------- 3. per hero ----------
log(`${ids.length} heroes`);
const emblemMeta = {};
let done = 0;
const raw = await pool(positions, 6, async (p) => {
  const id = p.hero_id;
  const lanes = p.hero.data.roadsort.filter((r) => r?.data).map((r) => LANES[r.data.road_sort_id]).filter(Boolean);
  const [detail, versus, together, direction] = await Promise.all([
    api(`/heroes/${id}`), api(`/academy/heroes/${id}/counters?rank=all`), api(`/academy/heroes/${id}/teammates?rank=all`),
    api(`/heroes/${id}/counters?days=7&rank=all`),
  ]);
  const byLane = {};
  for (const lane of lanes) {
    const [b, t] = await Promise.all([api(`/academy/heroes/${id}/builds?lane=${lane}&rank=all`), api(`/academy/heroes/${id}/win-rate/timeline?lane=${lane}&rank=all`)]);
    byLane[lane] = { builds: b.records[0]?.data.build ?? [], timeline: t.records[0]?.data.time_win_rate ?? [] };
  }
  if (++done % 20 === 0) log(`${done}/${ids.length}`);
  return { id, p, lanes, detail: detail.records[0].data, versus: versus.records[0]?.data, together: together.records[0]?.data, direction: direction.records[0]?.data, byLane };
});

// Sign check: on the /counters feed each opponent row has the hero's own win rate by match length.
// If "increase" is the hero's gain, those rates must sit on the same side of the hero's average.
let agree = 0, seen = 0;
for (const r of raw) for (const s of [...(r.direction?.sub_hero ?? []), ...(r.direction?.sub_hero_last ?? [])]) {
  const mids = [s.min_win_rate10_12, s.min_win_rate12_14, s.min_win_rate14_16, s.min_win_rate16_18, s.min_win_rate18_20].filter((x) => x > 0 && x < 1);
  if (mids.length < 4 || Math.abs(s.increase_win_rate) < 0.015) continue;
  seen++; if (Math.sign(mids.reduce((a, b) => a + b) / mids.length - r.direction.main_hero_win_rate) === Math.sign(s.increase_win_rate)) agree++;
}
const signAgreement = agree / seen;
log(`matchup direction check: ${agree}/${seen} rows agree`);

const matrix = (key) => raw.map((r) => {
  const m = new Map((r[key]?.sub_hero ?? []).map((s) => [s.heroid, s.increase_win_rate]));
  return raw.map((o) => (o.id === r.id || !m.has(o.id) ? null : Math.round(m.get(o.id) * 10_000)));
});
const vs = matrix('versus'), mate = matrix('together');

// Noise model. A pair's sampling variance is proportional to 1 / (pickA * pickB).
// Fit value^2 = signal + noise / (pickA * pickB), then keep the share that is signal.
const pick = raw.map((r) => stats.all[r.id]?.[1] ?? 0);
function noiseRatio(m) {
  const pts = [];
  m.forEach((row, i) => row.forEach((v, j) => { if (v !== null && j > i && pick[i] && pick[j]) pts.push([Math.min(1 / (pick[i] * pick[j]), 3e6), Math.min((v / 1e4) ** 2, 0.0025)]); }));
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const slope = Math.max(0, pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0));
  const signal = Math.max(my - slope * mx, my * 0.1);
  return slope / signal;
}
const noise = { vs: noiseRatio(vs), mate: noiseRatio(mate) };
log('noise ratios', noise);

// ---------- 4. shape for the app ----------
const itemOf = new Map(equipment.map((e) => [e.equipid, e]));
const usedItems = new Set(detailed.filter((e) => e.equipid >= 3000 && e.equipid < 3400 || e.equipid >= 2300 && e.equipid < 2400 || [2212, 2208, 2207, 2009, 2011, 2006, 2008, 2107, 2108, 2112].includes(e.equipid)).map((e) => e.equipid));

const heroNotes = new Map();
for (const s of patch.sections) for (const e of s.entries ?? []) if (e.hero_id && (s.scope ?? 'all') === 'all' && !heroNotes.has(e.hero_id)) heroNotes.set(e.hero_id, { change: e.change, note: text((e.notes ?? []).join(' ')).slice(0, 400) });

const heroes = await pool(raw, 8, async (r) => {
  const h = r.detail.hero.data;
  const skills = h.heroskilllist.flatMap((l) => l.skilllist).map((s) => ({ name: text(s.skillname), desc: text(s.skilldesc), cd: text(s['skillcd&cost']), tags: (s.skilltag ?? []).map((t) => t.tagname).filter(Boolean) }));
  const lanes = {};
  for (const [lane, v] of Object.entries(r.byLane)) {
    lanes[lane] = {
      builds: v.builds.map((b) => {
        b.equipid.forEach((i) => usedItems.add(i));
        const e = b.emblem?.data; if (e) emblemMeta[e.emblemid] ??= { name: e.emblemname, attrs: text(e.emblemattr?.emblemattr), icon: e.attriicon };
        return { items: b.equipid, emblem: e?.emblemid ?? b.runeid, talents: b.new_rune_skill, spell: b.battleskillid ?? b.skillid, pick: round(b.build_pick_rate), win: round(b.build_win_rate) };
      }),
      timeline: v.timeline.map((t) => [t.time_min ?? 0, round(t.win_rate)]),
    };
  }
  const rel = (k) => ({ ids: r.detail.relation[k].target_hero_id.filter(Boolean), desc: text(r.detail.relation[k].desc) });
  return {
    id: r.id, name: h.name, title: text(h.story), roles: h.sortlabel.filter(Boolean), lanes: r.lanes, spec: (h.speciality ?? []).filter(Boolean),
    // Moonton's own 0-100 bars: durability, offense, control/ability effects, difficulty.
    bars: h.abilityshow.map(Number), img: await image(h.head, `hero/${r.id}`, 144), art: await image(h.smallmap, `pick/${r.id}`, 0, pickArt),
    skills: skills.map(({ tags, ...s }) => s), mech: extractMechanics(h.name, skills), builds: lanes,
    patch: heroNotes.get(r.id) ?? null,
    good: rel('strong'), bad: rel('weak'), pair: rel('assist'),
  };
});

const items = Object.fromEntries(await pool([...usedItems].filter((i) => itemOf.has(i)), 8, async (i) => {
  const e = itemOf.get(i);
  return [i, { name: e.equipname.trim(), type: e.equiptypename ?? '', attrs: text(e.equiptips), effect: text(e.equipskilldesc), img: await image(e.equipicon, `item/${i}`, 80) }];
}));
const talents = Object.fromEntries(await pool(emblems, 8, async (e) => [e.giftid, { name: e.emblemskill.skillname, tier: e.gifttiers, desc: text(e.emblemskill.skilldesc), img: await image(e.emblemskill.skillicon, `talent/${e.giftid}`, 72) }]));
const emblemSets = Object.fromEntries(await pool(Object.entries(emblemMeta), 4, async ([k, e]) => [k, { name: e.name, attrs: e.attrs, img: await image(e.icon, `emblem/${k}`, 72) }]));
const spellMap = Object.fromEntries(await pool(spells, 6, async (s) => [s.battleskillid, { name: s.__data.skillname, note: s.skillshortdesc, desc: text(s.__data.skilldesc), img: await image(s.__data.skillicon, `spell/${s.battleskillid}`, 72) }]));

const meta = {
  schema: 1, updatedAt: new Date().toISOString(), windowDays,
  patch: { version: patch.version, date: patch.date, title: patch.title, changes: patch.heroes.filter((h) => h.scope === 'all' || !h.scope).map((h) => ({ id: h.hero_id, change: h.change })) },
  source: { name: 'Rone Arena API', url: 'https://arena.rone.dev', upstream: 'Moonton public hero statistics' },
  checks: { signAgreement: round(signAgreement, 3), noise },
};
const bundle = { meta, heroes, stats, matrix: { ids: raw.map((r) => r.id), vs, mate }, items, talents, emblems: emblemSets, spells: spellMap };

const problems = validate(bundle);
if (problems.length) { console.error('Data rejected, existing files kept:\n- ' + problems.slice(0, 40).join('\n- ')); process.exit(1); }
await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'mlbb.json'), JSON.stringify(bundle));
await writeFile(path.join(OUT, 'version.json'), JSON.stringify({ updatedAt: meta.updatedAt, patch: patch.version }));
await makeSheet(path.resolve(OUT, '..'));
log(`done: ${heroes.length} heroes, ${Object.keys(items).length} items`);
