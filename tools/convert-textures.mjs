// Converts the Poly Haven 1k JPGs in assets/textures/city/src to WebP in assets/textures/city (dev tool).
import sharp from 'sharp';
import { readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
const src = 'assets/textures/city/src', out = 'assets/textures/city';
for (const f of readdirSync(src).filter(f => f.endsWith('.jpg'))) {
  const q = f.includes('_nor') ? 90 : 80;
  await sharp(join(src, f)).webp({ quality: q }).toFile(join(out, basename(f, '.jpg') + '.webp'));
}
console.log('done');
