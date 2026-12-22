import { readFile } from 'node:fs/promises';
import { validate } from './validate.mjs';
const b = JSON.parse(await readFile(new URL('../public/data/mlbb.json', import.meta.url), 'utf8'));
const problems = validate(b);
console.log(problems.length ? problems.join('\n') : `OK: ${b.heroes.length} heroes, patch ${b.meta.patch.version}, updated ${b.meta.updatedAt}`);
process.exit(problems.length ? 1 : 0);
