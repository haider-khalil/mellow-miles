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

# Central Lahore (tiled)

`lahore-centre.json` covers about 4 × 4 km of central Lahore around Mall Road, Lawrence Garden and
GOR (box `74.30855,31.53991` to `74.35071,31.57609`, the same area as the TerraPrinter Lahore page).
Roads, junctions, places, parks and water are in the main file. Buildings and trees are split into
1 km tiles in `lahore-centre/<i>_<j>.json`, so the game can load only the tiles near the car.

- **Buildings:** 18,027 outlines. About 1,260 come from OpenStreetMap, with names and styles. The rest
  come from [Overture Maps](https://overturemaps.org) (release 2026-11-18.0): Google Open Buildings
  and Microsoft ML Buildings, traced from satellite images. These are marked `"o": 1`. Where both
  sources have a building, the OpenStreetMap outline is used.
- **Heights:** almost no buildings here have a real height in either source (27 in OSM, 5 in
  Overture). The game estimates storeys from the building's style and size.
- **Trees:** 979 mapped trees (`natural=tree`). **Water:** the canal and storm drains as centrelines
  (`waterways`) and lakes and ponds as polygons (`water`).

## Licence

Map data © OpenStreetMap contributors (ODbL). Building outlines from Overture Maps include
Google Open Buildings (CC BY 4.0 / ODbL) and Microsoft ML Buildings (ODbL). The files are a derived
database under the ODbL, and the attribution is stored in the map's `attribution` field.

## Rebuilding

1. Download OpenStreetMap data with Overpass (the box is too dense for the OSM API's node limit):

   ```sh
   curl -o tools/osm/lahore-centre.osm --data-urlencode 'data=[out:xml][timeout:240][bbox:31.53991,74.30855,31.57609,74.35071];(nwr;);(._;>;);out body;' https://overpass-api.de/api/interpreter
   ```

2. Download Overture buildings (`pip install overturemaps`):

   ```sh
   overturemaps download --bbox=74.30855,31.53991,74.35071,31.57609 -f geojson --type=building -o tools/osm/lahore-centre-buildings.geojson
   ```

3. Convert and tile:

   ```sh
   node tools/osm/osm-to-map.mjs tools/osm/lahore-centre.osm assets/maps/lahore-centre.json "Central Lahore" --overture=tools/osm/lahore-centre-buildings.geojson --tiles=1000
   ```

4. Optional: draw a preview with buildings, tiles, water and trees:

   ```sh
   node tools/osm/map-preview.mjs tools/osm/lahore-centre.osm assets/maps/lahore-centre.json preview.svg
   ```

The `.osm` and `.geojson` downloads are git-ignored.
