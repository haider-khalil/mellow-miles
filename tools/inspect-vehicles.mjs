// Lists mesh names, materials and texture sizes of the raw vehicle GLBs (dev tool).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'assets/models/vehicles/raw';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of readdirSync(dir).filter(f => f.endsWith('.glb'))) {
  const doc = await io.read(join(dir, f));
  const root = doc.getRoot();
  console.log(`\n=== ${f}`);
  console.log('materials:', root.listMaterials().map(m => `${m.getName()}${m.getBaseColorTexture() ? '[tex]' : ''}(${m.getBaseColorFactor().map(v => v.toFixed(2)).join(',')})`).join(' | '));
  const tex = root.listTextures().map(t => { const s = t.getSize(); return `${t.getName() || t.getURI() || '?'} ${s ? s.join('x') : '?'} ${(t.getImage()?.byteLength / 1024 | 0)}KB`; });
  console.log('textures:', tex.join(' | '));
  const names = root.listNodes().filter(n => n.getMesh()).map(n => n.getName());
  console.log('meshNodes:', names.join(', '));
}
