import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/core';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; const b = getBounds(n); console.log(n.getName(), m.listPrimitives().map(p => p.getMaterial()?.getName()).join('/'), b.min.map(v=>v.toFixed(2)).join(','), '→', b.max.map(v=>v.toFixed(2)).join(',')); }
