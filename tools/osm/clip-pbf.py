"""Cut a bounding box out of an OpenStreetMap .pbf extract (e.g. from download.geofabrik.de)
into the OSM XML that osm-parse.mjs reads, when Overpass is not available.

    pip install osmium
    python tools/osm/clip-pbf.py new-york-latest.osm.pbf tools/osm/times-square.osm \
        --bbox=-74.0093,40.7400,-73.9617,40.7760

--bbox is minlon,minlat,maxlon,maxlat. Like Overpass "(nwr;);(._;>;);", the output keeps whole
ways that cross the box, the relations that use anything inside it, the member ways of those
relations (so multipolygon parks and water are complete) and every node they reference.
"""
import sys

import osmium


def quoteattr(v):
    # always double quotes: osm-parse.mjs matches k="..." v="..."
    return '"' + v.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;') + '"'


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    flags = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--'))
    if len(args) != 2 or 'bbox' not in flags:
        sys.exit(__doc__)
    src, dst = args
    x0, y0, x1, y1 = (float(v) for v in flags['bbox'].split(','))

    def inside(loc):
        return loc.valid() and x0 <= loc.lon <= x1 and y0 <= loc.lat <= y1

    # 1. nodes inside the box
    in_box = set()
    for n in osmium.FileProcessor(src, osmium.osm.NODE):
        if inside(n.location):
            in_box.add(n.id)
    print(f'nodes in box: {len(in_box)}', file=sys.stderr)

    # 2. ways touching the box
    ways = set()
    for w in osmium.FileProcessor(src, osmium.osm.WAY):
        if any(r.ref in in_box for r in w.nodes):
            ways.add(w.id)

    # 3. relations using a node or way of the box (one level; no relation-of-relations)
    relations = {}
    extra_ways = set()
    for r in osmium.FileProcessor(src, osmium.osm.RELATION):
        members = [(m.type, m.ref, m.role) for m in r.members]
        if any((t == 'n' and ref in in_box) or (t == 'w' and ref in ways) for t, ref, _ in members):
            relations[r.id] = (dict(r.tags), members)
            if r.tags.get('type') == 'multipolygon':  # parks, water, courtyards; not admin boundaries
                extra_ways.update(ref for t, ref, _ in members if t == 'w' and ref not in ways)
    ways |= extra_ways
    print(f'ways: {len(ways)}  relations: {len(relations)}', file=sys.stderr)

    # 4. way bodies, and the nodes they need
    way_data = {}
    need = set(in_box)
    for w in osmium.FileProcessor(src, osmium.osm.WAY):
        if w.id in ways:
            refs = [r.ref for r in w.nodes]
            way_data[w.id] = (dict(w.tags), refs)
            need.update(refs)

    # 5. write XML: nodes, ways, relations (ascending ids, like the OSM API)
    with open(dst, 'w', encoding='utf-8', newline='\n') as out:
        out.write('<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="clip-pbf.py">\n')
        out.write(f'  <bounds minlat="{y0}" minlon="{x0}" maxlat="{y1}" maxlon="{x1}"/>\n')
        nodes = 0

        def tags_xml(tags):
            return ''.join(f'    <tag k={quoteattr(k)} v={quoteattr(v)}/>\n' for k, v in tags.items())

        node_lines = []
        for n in osmium.FileProcessor(src, osmium.osm.NODE):
            if n.id in need and n.location.valid():
                head = f'  <node id="{n.id}" lat="{n.location.lat:.7f}" lon="{n.location.lon:.7f}"'
                tags = dict(n.tags)
                node_lines.append((n.id, head + ('/>\n' if not tags else '>\n' + tags_xml(tags) + '  </node>\n')))
        for _, line in sorted(node_lines):
            out.write(line)
            nodes += 1
        for wid in sorted(way_data):
            tags, refs = way_data[wid]
            out.write(f'  <way id="{wid}">\n')
            out.write(''.join(f'    <nd ref="{r}"/>\n' for r in refs))
            out.write(tags_xml(tags) + '  </way>\n')
        kinds = {'n': 'node', 'w': 'way', 'r': 'relation'}
        for rid in sorted(relations):
            tags, members = relations[rid]
            out.write(f'  <relation id="{rid}">\n')
            out.write(''.join(f'    <member type="{kinds[t]}" ref="{ref}" role={quoteattr(role)}/>\n' for t, ref, role in members))
            out.write(tags_xml(tags) + '  </relation>\n')
        out.write('</osm>\n')
    print(f'wrote {dst}: {nodes} nodes, {len(way_data)} ways, {len(relations)} relations', file=sys.stderr)


if __name__ == '__main__':
    main()
