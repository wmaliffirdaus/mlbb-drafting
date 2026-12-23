/**
 * Packs every hero picture that the screen reader needs into one small image, so that a phone makes one
 * download instead of two for each hero. Order follows data/mlbb.json. Layout must match src/live/sheet.ts.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const COLS = 12, W = 82, H = 70, HEAD = 56;

export async function makeSheet(root) {
  const { heroes } = JSON.parse(await readFile(path.join(root, 'data/mlbb.json'), 'utf8')), rows = Math.ceil(heroes.length / COLS), img = (f) => path.join(root, 'img', f), parts = [];
  for (const [i, h] of heroes.entries()) {
    const x = i % COLS, y = Math.floor(i / COLS);
    if (h.art) parts.push({ input: img(h.art), left: x * W, top: y * H });
    if (h.img) parts.push({ input: await sharp(img(h.img)).resize(HEAD, HEAD, { fit: 'fill' }).png().toBuffer(), left: x * W, top: rows * H + y * HEAD });
  }
  await sharp({ create: { width: COLS * W, height: rows * (H + HEAD), channels: 3, background: '#000' } }).composite(parts).webp({ quality: 88, smartSubsample: true }).toFile(img('reader.webp'));
}
if (process.argv[1] === import.meta.filename) await makeSheet(path.resolve(import.meta.dirname, '../public'));
