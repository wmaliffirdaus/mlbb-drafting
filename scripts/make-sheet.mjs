/**
 * Packs every hero picture that the screen reader needs into one small image, so that a phone makes one
 * download instead of two for each hero. Order follows data/mlbb.json. Layout must match src/live/sheet.ts.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const COLS = 12, W = 82, H = 70, HEAD = 56, NAME_COLS = 6, NAME_W = 164, NAME_H = 22, FINE = 8;
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** The hero's name as the loading screen prints it. Needs the Liberation Sans font (same shapes as Arial). */
const nameTile = (name) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${NAME_W * FINE}" height="${NAME_H * FINE}"><rect width="100%" height="100%"/><text x="${3 * FINE}" y="${(3 + 18.4 * 0.905) * FINE}" font-family="Liberation Sans" font-size="${18.4 * FINE}" fill="#fff">${escape(name)}</text></svg>`)).resize(NAME_W, NAME_H, { kernel: 'cubic' }).png().toBuffer();

export async function makeSheet(root) {
  const { heroes } = JSON.parse(await readFile(path.join(root, 'data/mlbb.json'), 'utf8')), rows = Math.ceil(heroes.length / COLS), img = (f) => path.join(root, 'img', f), parts = [];
  for (const [i, h] of heroes.entries()) {
    const x = i % COLS, y = Math.floor(i / COLS);
    if (h.art) parts.push({ input: img(h.art), left: x * W, top: y * H });
    if (h.img) parts.push({ input: await sharp(img(h.img)).resize(HEAD, HEAD, { fit: 'fill' }).png().toBuffer(), left: x * W, top: rows * H + y * HEAD });
    parts.push({ input: await nameTile(h.name), left: (i % NAME_COLS) * NAME_W, top: rows * (H + HEAD) + Math.floor(i / NAME_COLS) * NAME_H });
  }
  await sharp({ create: { width: COLS * W, height: rows * (H + HEAD) + Math.ceil(heroes.length / NAME_COLS) * NAME_H, channels: 3, background: '#000' } }).composite(parts).webp({ quality: 88, smartSubsample: true }).toFile(path.join(root, '../src/live/reader.webp'));
}
if (process.argv[1] === import.meta.filename) await makeSheet(path.resolve(import.meta.dirname, '../public'));
