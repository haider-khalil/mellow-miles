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

# Times Square, New York (tiled)

`times-square.json` covers about 4 × 4 km of Midtown Manhattan centred on Times Square (box
`-74.0093,40.7400` to `-73.9617,40.7760`): from Chelsea and the Flatiron Building up to Columbus
Circle and the south end of Central Park, and from the Hudson piers to the United Nations.
Buildings and trees are in 1 km tiles in `times-square/<i>_<j>.json`, like Central Lahore.

- **Buildings:** 10,075 outlines from OpenStreetMap. 92% have a real `height` (from New York City's
  building data), so towers keep their real storey count, up to 110 (`--maxlevels=140`).
- **Roads:** 1,194 edges, nearly all one-way, as in the real grid. The car starts on 7th Avenue at
  Times Square (`--spawn`).
- **Places:** 21 landmarks lead the list (`--landmarks`), then the converter's own picks.
- **Game settings in the file:** `driveSide: "right"` (`--drive=right`) makes the game keep right:
  lanes, turn lanes, the Columbus Circle roundabout, kerbs and road signs all flip.
  `region: "us"` (`--region=us`) picks American styles (glass towers above 15 storeys, brick and
  stone below), English shop signs, rooftop water towers and yellow cabs. `billboards`
  (`--billboards`) is the 140 m Times Square district of lit screens, all invented adverts.
- **Not yet:** the Hudson River and Central Park's lawns are large multipolygons that the converter
  does not build yet, so they show as plain ground.

## Licence

Map data © OpenStreetMap contributors (ODbL). The files are a derived database under the ODbL.

## Rebuilding

The public Overpass servers were unavailable, so this map is cut from a Geofabrik extract:

1. Download the New York State extract (about 500 MB, kept outside the repo):

   ```sh
   curl -L -o new-york-latest.osm.pbf https://download.geofabrik.de/north-america/us/new-york-latest.osm.pbf
   ```

2. Cut the box into OSM XML (`pip install osmium`; takes about 10 minutes):

   ```sh
   python tools/osm/clip-pbf.py new-york-latest.osm.pbf tools/osm/times-square.osm --bbox=-74.0093,40.7400,-73.9617,40.7760
   ```

3. Convert and tile:

   ```sh
   node --max-old-space-size=8192 tools/osm/osm-to-map.mjs tools/osm/times-square.osm assets/maps/times-square.json "Times Square, New York" --tiles=1000 --maxlevels=140 --drive=right --region=us --billboards=40.7577,-73.9857,140 --spawn=40.7580,-73.9855 --landmarks="Times Square|Empire State Building|Bryant Park|Grand Central Terminal|Rockefeller Center|Chrysler Building|New York Public Library|Radio City Music Hall|Carnegie Hall|Madison Square Garden|Herald Square|Columbus Circle|Saint Patrick's Cathedral|Museum of Modern Art|United Nations Headquarters|Port Authority Bus Terminal|Hudson Yards|Vessel|Jacob K. Javits Convention Center|Flatiron Building|Penn Station"
   ```
