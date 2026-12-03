// Minimal OSM XML (API 0.6 "map" call) parser: nodes, ways and relations with tags.
// No dependencies; the input is trusted-format XML from api.openstreetmap.org.
import { readFileSync } from 'node:fs';

const unescape = s => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attrs = s => {
  const o = {};
  for (const m of s.matchAll(/(\w+)="([^"]*)"/g)) o[m[1]] = unescape(m[2]);
  return o;
};

export function parseOsm(path) {
  const xml = readFileSync(path, 'utf8');
  const nodes = new Map(), ways = new Map(), relations = new Map();
  let bounds = null;
  const b = xml.match(/<bounds ([^>]*)\/>/);
  if (b) { const a = attrs(b[1]); bounds = { minlat: +a.minlat, minlon: +a.minlon, maxlat: +a.maxlat, maxlon: +a.maxlon }; }
  // elements: <node .../> or <node ...> ... </node>
  const re = /<(node|way|relation) ([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of xml.matchAll(re)) {
    const kind = m[1], a = attrs(m[2]), body = m[4] || '';
    const tags = {};
    for (const t of body.matchAll(/<tag k="([^"]*)" v="([^"]*)"\s*\/>/g)) tags[unescape(t[1])] = unescape(t[2]);
    if (kind === 'node') {
      nodes.set(a.id, { id: a.id, lat: +a.lat, lon: +a.lon, tags });
    } else if (kind === 'way') {
      const refs = [...body.matchAll(/<nd ref="(\d+)"\s*\/>/g)].map(r => r[1]);
      ways.set(a.id, { id: a.id, refs, tags });
    } else {
      const members = [...body.matchAll(/<member type="(\w+)" ref="(\d+)" role="([^"]*)"\s*\/>/g)].map(r => ({ type: r[1], ref: r[2], role: r[3] }));
      relations.set(a.id, { id: a.id, members, tags });
    }
  }
  return { bounds, nodes, ways, relations };
}

// Equirectangular projection around a centre: +x east, +z south (game world frame), metres.
export function makeProjection(lat0, lon0) {
  const R = 6378137;
  const kx = Math.cos(lat0 * Math.PI / 180) * R * Math.PI / 180;
  const kz = R * Math.PI / 180;
  return {
    toXZ: (lat, lon) => [(lon - lon0) * kx, -(lat - lat0) * kz],
    toLatLon: (x, z) => [lat0 - z / kz, lon0 + x / kx]
  };
}

if (process.argv[1] && process.argv[1].endsWith('osm-parse.mjs')) {
  const d = parseOsm(process.argv[2]);
  const count = {};
  let lanes = 0, oneway = 0, names = new Map();
  for (const w of d.ways.values()) {
    const h = w.tags.highway;
    if (!h) continue;
    count[h] = (count[h] || 0) + 1;
    if (w.tags.lanes) lanes++;
    if (w.tags.oneway === 'yes') oneway++;
    if (w.tags.name && /primary|secondary|tertiary|trunk/.test(h)) names.set(w.tags.name, h);
  }
  const nodeTags = {};
  for (const n of d.nodes.values()) if (n.tags.highway) nodeTags[n.tags.highway] = (nodeTags[n.tags.highway] || 0) + 1;
  const bridges = [...d.ways.values()].filter(w => w.tags.highway && (w.tags.bridge || w.tags.tunnel || w.tags.layer)).map(w => [w.tags.name, w.tags.highway, w.tags.bridge, w.tags.tunnel, w.tags.layer]);
  const levels = [...d.ways.values()].filter(w => w.tags.building && w.tags['building:levels']).length;
  console.log({ bounds: d.bounds, nodes: d.nodes.size, ways: d.ways.size, relations: d.relations.size, highway: count, withLanes: lanes, oneway, nodeTags, bridges, buildingsWithLevels: levels });
  console.log([...names.entries()]);
}
