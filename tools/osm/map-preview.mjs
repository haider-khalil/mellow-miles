// Draw a converted map (and the raw OSM roads beneath it) as an SVG for checking the converter.
//   node tools/osm/map-preview.mjs tools/osm/mall-road.osm assets/maps/mall-road.json out.svg
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseOsm, makeProjection } from './osm-parse.mjs';
const [, , osmPath, mapPath, outPath] = process.argv;
const map = JSON.parse(readFileSync(mapPath, 'utf8'));
const osm = parseOsm(osmPath);
const P = makeProjection(map.source.center[0], map.source.center[1]);
const E = map.ext;
const col = { arterial: '#e11d48', avenue: '#f59e0b', street: '#2563eb', oneway: '#16a34a', service: '#7c3aed', slip: '#0891b2', ring: '#000' };
const width = { arterial: 7, avenue: 5, street: 3.5, oneway: 3.5, service: 2.5 };
let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-E} ${-E} ${2 * E} ${2 * E}" width="1600" height="1600" style="background:#fff">`;
map.parks.forEach(p => { s += `<polygon points="${p.poly.map(q => q.join(',')).join(' ')}" fill="#bbf7d0"/>`; });
// Tiled maps keep buildings and trees in assets/maps/<key>/<i>_<j>.json
let footprints = map.footprints || [], trees = map.trees || [];
if (map.tiles) {
  for (const t of map.tiles.items) {
    const tile = JSON.parse(readFileSync(join(dirname(mapPath), t.file), 'utf8'));
    footprints = footprints.concat(tile.footprints);
    trees = trees.concat(tile.trees);
  }
}
(map.water || []).forEach(w => { s += `<polygon points="${w.poly.map(q => q.join(',')).join(' ')}" fill="#7dd3fc"/>`; });
(map.waterways || []).forEach(w => { s += `<polyline points="${w.line.map(q => q.join(',')).join(' ')}" fill="none" stroke="#38bdf8" stroke-width="${w.width}"/>`; });
if (footprints.length) {
  // OSM outlines darker, Overture (machine-traced) outlines lighter
  footprints.forEach(fp => {
    const pts = [];
    for (let i = 0; i + 1 < fp.p.length; i += 2) pts.push(fp.p[i] + ',' + fp.p[i + 1]);
    s += `<polygon points="${pts.join(' ')}" fill="${fp.o ? '#d6d3d1' : '#a8a29e'}" stroke="#78716c" stroke-width="0.3"/>`;
  });
} else {
  map.buildings.forEach(([cx, cz, hx, hz, yaw]) => {
    s += `<rect x="${cx - hx}" y="${cz - hz}" width="${2 * hx}" height="${2 * hz}" fill="#d6d3d1" transform="rotate(${-yaw * 180 / Math.PI} ${cx} ${cz})"/>`;
  });
}
trees.forEach(([x, z]) => { s += `<circle cx="${x}" cy="${z}" r="2.5" fill="#16a34a"/>`; });
if (map.tiles) {
  const { size, x0, z0, nx, nz } = map.tiles;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
    s += `<rect x="${x0 + i * size}" y="${z0 + j * size}" width="${size}" height="${size}" fill="none" stroke="#7c3aed" stroke-width="3" stroke-dasharray="20 10"/><text x="${x0 + i * size + 12}" y="${z0 + j * size + 40}" font-size="36" fill="#7c3aed">${i}_${j}</text>`;
}
for (const w of osm.ways.values()) {
  if (!w.tags.highway || /footway|path|steps|busway|construction|track|pedestrian/.test(w.tags.highway)) continue;
  const pts = w.refs.map(r => osm.nodes.get(r)).filter(Boolean).map(n => P.toXZ(n.lat, n.lon));
  s += `<polyline points="${pts.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#9ca3af" stroke-width="1"/>`;
}
const [cx0, cz0, cx1, cz1] = map.clip;
s += `<rect x="${cx0}" y="${cz0}" width="${cx1 - cx0}" height="${cz1 - cz0}" fill="none" stroke="#000" stroke-dasharray="8 6"/>`;
map.edges.forEach(([id, a, b, type, name, via]) => {
  const A = map.nodes[a], Bn = map.nodes[b];
  const pts = [[A[0], A[1]], ...via, [Bn[0], Bn[1]]];
  s += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${col[type]}" stroke-width="${width[type] || 3}" stroke-opacity="0.75"><title>${id} ${name}</title></polyline>`;
});
Object.entries(map.nodes).forEach(([id, [x, z, type, ex]]) => {
  const c = { signal: '#dc2626', roundabout: '#0ea5e9', deadend: '#111', yield: '#fff' }[type] || '#fff';
  const r = type === 'roundabout' ? ex.radius : type === 'yield' ? 3 : 6;
  s += `<circle cx="${x}" cy="${z}" r="${r}" fill="${c}" stroke="#111" stroke-width="1"/>`;
});
map.pois.forEach(p => { s += `<text x="${p.at[0]}" y="${p.at[1]}" font-size="16" fill="#111">${p.name}</text>`; });
s += `<circle cx="${map.spawn.x}" cy="${map.spawn.z}" r="10" fill="none" stroke="#f0f" stroke-width="4"/>`;
s += '</svg>';
writeFileSync(outPath, s);
