# City maps

`mall-road.json` is the **Real Mall Road** route: about 2.1 × 2.0 km of central Lahore around
Mall Road (Lahore Museum and Anarkali to Charing Cross and Regal Chowk). It holds roads, junctions,
building footprints (as oriented boxes), parks and named places.

## Licence

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

This file is a derived database of OpenStreetMap data and is made available under the
[Open Database License 1.0 (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/).
If you share a changed version of this file, it must stay under the ODbL. The game code that
reads it is not affected. The game shows the attribution in Settings and on the minimap while this
route is active.

## Rebuilding

1. Download the area from the OpenStreetMap API into `tools/osm/` (the raw `.osm` file is
   git-ignored):

   ```sh
   curl -o tools/osm/mall-road.osm "https://api.openstreetmap.org/api/0.6/map?bbox=74.3070,31.5540,74.3290,31.5720"
   ```

2. Convert it:

   ```sh
   node tools/osm/osm-to-map.mjs tools/osm/mall-road.osm assets/maps/mall-road.json "Mall Road, Lahore"
   ```

3. Optional: draw the result over the raw roads to check it:

   ```sh
   node tools/osm/map-preview.mjs tools/osm/mall-road.osm assets/maps/mall-road.json preview.svg
   ```

The converter clips roads to the box, merges dual carriageways into divided roads, finds and
clusters junctions, removes service lanes that hug bigger roads, contracts edges too short for the
junction trims, and keeps only the strongly connected part of the road graph so traffic can always
continue. OpenStreetMap has no lane counts for most of these roads, so road widths come from the
game's road classes, not from the real roads.
