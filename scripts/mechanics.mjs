// Reads the in-game skill text and works out what each hero can do.
// Every tag keeps the names of the skills it came from, so the app can cite it.
// A new hero needs no manual work. If the wording fools a rule, add a line to OVERRIDES.

const RULES = {
  // stops enemy movement skills
  antidash: /(mobility|blink|movement) skills? to (move|cross|blink)[^.]*(airborne|stun)|(prevent|unable|cannot|can't|stop|disabl|forbid)[^.]{0,60}(mobility|blink|movement) skills|movement skills are interrupted|whenever an enemy hero blinks/i,
  suppress: /suppress(es|ing|ed)?(?! by|ion)/i,
  stun: /\bstun(s|ning|ned)?\b/i,
  airborne: /airborne|knock(s|ing|ed)?( up| them up| the (target|enemy) up)|knock[^.]{0,40}\bup\b|into the air/i,
  immobilize: /immobiliz|\bfreez|frozen|petrif|\btrapped\b|\broot(s|ed|ing)?\b/i,
  displace: /knock(s|ing|ed)?[^.]{0,40}back|(pull|drag)(s|ing|ged|ging|ed)? (?!herself|himself|itself|the bandages|the lasso)[^.]{0,60}(enem|target|them)|push(es|ing|ed)?[^.]{0,40}(back|enem)/i,
  disable: /\btaunt|\bcharm|hypnoti|transform(s|ing|ed)?[^.]{0,30}(enem|target|them) into|\bsilenc|terrif|\bfear(s|ed)?\b|\bsleep/i,
  slow: /\bslow(s|ing|ed)?\b/i,
  dash: /\b(dash|leap|blink|lunge|teleport|jump|roll|rush|hop|vault|spring|somersault|pounce|fl(y|ie)|slide)(e?s|ed|ing)?\b[^.]{0,60}(direction|location|target|forward|backward|toward|behind|away|enem|to |through|over)|\bcharg(es|ing) (at|toward|forward|to the|in the|through)|launch(es)? (himself|herself|itself)|pull(s|ing) (herself|himself)|switch(es)? places/i,
  heal: /(restor|recover|regenerat|heal)[a-z]*[^.]{0,60}\bHP\b|lifesteal|spell vamp|heals? (himself|herself)/i,
  teamheal: /(restor|recover|heal|regenerat)[a-z]*[^.]{0,60}(all(y|ies|ied)|teammate)|(all(y|ies|ied)|teammate)s?[^.]{0,80}(restor|recover|heal|regenerat)[a-z]*[^.]{0,40}(\bHP\b|\d)/i,
  teamshield: /(all(y|ies|ied)|teammate)[^.]{0,80}shield|shield[^.]{0,60}(all(y|ies|ied)|teammate)/i,
  shield: /\bshields?\b/i,
  antiheal: /(reduc|decreas|lower)[^.]{0,60}(HP regen|healing|HP recover|regeneration|lifesteal)|(HP regen|healing (received|effect)|regen effect)[^.]{0,50}(reduc|decreas)/i,
  percent: /%[^.%]{0,16}(target|enem|their)[^.%]{0,16}(max|lost|current) HP|(target|enem)[a-z' ]{0,10}(max|lost|current) HP/i,
  truedmg: /true damage/i,
  stealth: /camouflage|conceal|invisib|stealth/i,
  immune: /(immun[a-z]*|remov[a-z]*|cleans[a-z]*|purif[a-z]*|ignor[a-z]*|resist[a-z]*)[^.]{0,60}(control|debuff|crowd|slow|negative)|control immun|cannot be (interrupted|controlled)|untargetable|\binvincib|\binvulnerab|unstoppable/i,
  teamcleanse: /(all(y|ies|ied)|teammate)[^.]{0,90}(immun|remov|cleans)[^.]{0,60}(control|debuff)|(immun|remov|cleans)[^.]{0,60}(control|debuff)[^.]{0,50}(all(y|ies|ied)|teammate)/i,
  reduce: /damage reduction|reduc[a-z]* (the )?damage (taken|received)|damage (taken|received)[^.]{0,20}reduc/i,
  revive: /reviv|resurrect|death immun|cannot die|(survive|fatal)[^.]{0,30}(damage|blow)/i,
};
// Clauses about being controlled, or about the hero not doing something, are not abilities.
const SELF_CC = /(if|when|while|unless|until)[^.]{0,30}\b(is|are|being|gets?|(he|she|it)'s)\b[^.]{0,24}(stunned|controlled|suppressed|interrupted|slowed|airborne|immobilized)|(only be (interrupted|controlled) by|except for) suppression/gi;
const AOE = /all enem|nearby enem|enemies (in|within|hit|on|around|along)|enemies/i;
const HARD = ['suppress', 'stun', 'airborne', 'immobilize', 'displace', 'disable'];

const OVERRIDES = {
  // name: { add: { tag: 'Skill name' }, drop: ['tag'], dmg: 'physical' | 'magic' | 'mixed' }
  Xavier: { drop: ['dash'] }, // the bullet flies, he does not
  Aamon: { drop: ['dash'] }, // the shards fly, he does not
  'Luo Yi': { drop: ['dash'] }, // slow team teleport, not a dash
  Nana: { add: { disable: 'Molina Smooch' } }, // "Transforming enemy heroes"
  Yin: { drop: ['teamcleanse'] }, // cleanses himself only
  Argus: { drop: ['teamcleanse'] },
  Esmeralda: { drop: ['teamshield'] }, // the shield is for herself
  Uranus: { drop: ['immune'] }, // removes slows only
};

// Decimal points would otherwise look like the end of a sentence.
const clean = (d) => d.replace(/(\d)\.(\d)/g, '$1_$2').replace(/\n/g, '. ').replace(SELF_CC, ' ');

export function extractMechanics(name, skills) {
  const tags = {}; let physical = 0, magic = 0, aoe = 0;
  for (const s of skills) {
    const t = clean(s.desc);
    physical += (t.match(/physical damage/gi) ?? []).length; magic += (t.match(/magic damage/gi) ?? []).length;
    for (const [tag, re] of Object.entries(RULES)) if (re.test(t) && !tags[tag]?.includes(s.name)) (tags[tag] ??= []).push(s.name);
    for (const sentence of t.split('.')) if (HARD.some((h) => RULES[h].test(sentence)) && AOE.test(sentence)) aoe++;
  }
  if (aoe) tags.aoecc = skills.filter((s) => clean(s.desc).split('.').some((x) => HARD.some((h) => RULES[h].test(x)) && AOE.test(x))).map((s) => s.name);
  const total = physical + magic;
  let dmg = !total ? 'mixed' : physical / total >= 0.7 ? 'physical' : magic / total >= 0.7 ? 'magic' : 'mixed';
  const o = OVERRIDES[name];
  if (o) { for (const [t, skill] of Object.entries(o.add ?? {})) tags[t] = [skill]; for (const d of o.drop ?? []) delete tags[d]; dmg = o.dmg ?? dmg; }
  return { dmg, tags };
}
