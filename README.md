# Mellow Miles

Mellow Miles is a browser-based Three.js driving game. The existing game remains the entry point; pedestrian behavior is kept in `js/pedestrian-system.js` and uses local, rigged GLB models.

## Run locally

The game uses Three.js r187 from npm and is served by [Vite](https://vite.dev). Install once, then start the dev server:

```powershell
npm install
npm run dev
```

This opens `http://localhost:5173/mellow_miles_3d_lahore_scenic_driving_game_1.html`. Add `?debug` to the URL to expose `window.__mellowDebug` for testing.

A plain static server (`python -m http.server`) no longer works on the source files, because the code imports `three` as an npm module. To produce a static build:

```powershell
npm run build     # writes dist/ (the game, the GLB models and assets/)
npm run preview   # serves dist/ locally
```

Any static host can serve `dist/`. Tailwind CSS and fonts still load from their CDNs, so an internet connection is needed.

## Deploy to GitHub Pages

The `Deploy to GitHub Pages` workflow is manual-only. In the repository's **Actions** tab, choose that workflow, select **Run workflow**, and run it from the branch to publish. It builds `dist/` and deploys the site to [GitHub Pages](https://haider-khalil.github.io/mellow-miles/).

Code layout: `src/main.js` loads the systems in `js/` (city, traffic, missions, pedestrians, vehicles), then `src/render-pipeline.js` and the game itself in `src/game.js`. `src/three-global.js` exposes Three.js as `window.THREE` for the `js/` modules.

## Phones, tablets and laptops

- Touch devices get on-screen pedals (steer, GAS, BRK, NOS, drift) in portrait and landscape, a **Car** button to switch vehicles and a compact HUD. Touch mode follows the input type, not the screen width; add `?touch` or `?notouch` to the URL to force it either way.
- Holding BRK at a standstill reverses, like S on a keyboard. Reverse speed is capped at about 29 km/h for every vehicle.
- On laptops the top bar stays on one row: the route list scrolls sideways, and weather and time of day are in **Settings**.
- The Start button reads "Loading Lahore…" until the streets are built and the first frames run smoothly. If the map can't be downloaded, it offers a retry instead.

## Graphics

`src/render-pipeline.js` handles the lighting and look:

- Physical sky (atmospheric scattering with moving clouds) for each weather: clear, golden hour, mist, rain and night.
- Image-based lighting: the sky is baked into an environment map, which lights and reflects on every surface.
- ACES filmic tone mapping with exposure set per weather; distance fog takes its colour from the sky's horizon.
- Sun shadows follow the car and are snapped to shadow-map texels, so they don't shimmer.
- Bloom applies only to real highlights (sun, lamps, glints), never to the sky itself.
- Trees use tile-based detail: full crowns cast shadows within 110 m, while 160 m tiles switch to low-detail crowns and 300 m trunk cutoffs outside that range to reduce GPU cost without gaps.
- Traffic signal poles, mast arms, housings and back plates are batched into one vertex-coloured mesh, with signal bulbs kept in one InstancedMesh whose per-bulb colours change with each signal phase.

Settings → Graphics Quality:

| Preset | Effects | Shadows | Pixel ratio |
|---|---|---|---|
| Low | direct rendering | 1024, large casters only | 1 |
| Medium (default) | MSAA + bloom | 2048 | ≤ 1.25 |
| High | MSAA + bloom + ambient occlusion (GTAO) | 2048, fine detail | ≤ 1.5 |

If the game can't hold about 30 fps in the first few seconds, it drops one preset and shows a notice. Once the player chooses a preset, that choice is saved and auto-adjust stays off. On an Intel Iris Xe laptop, Low runs at about 30 fps and Medium at about 24 fps. High is meant for discrete GPUs.

## Vehicle models

Player cars and AI traffic use real 3D models (CC BY 4.0, fictional brands; credits in [assets/models/vehicles/CREDITS.md](assets/models/vehicles/CREDITS.md) and in Settings):

| Game vehicle | Model | Also used in traffic for |
|---|---|---|
| Coupe | Kiri '94 compact sedan | sedans, hatchbacks |
| V12 Hypercar | Cheetah '84 sports car | hatchbacks |
| EV Supercar | Thunderbolt '96 | sedans |
| SUV | Urban '10 (police light bar removed) | pickups |
| Jingle Truck | LCT 3000 '07 box truck | trucks |
| Rickshaw | low-poly auto rickshaw | rickshaws, qingqis |
| (traffic only) | Shvan '92 van | minibuses, delivery vans |

The Bugatti and motorcycle keep their previous models; buses in traffic are still simple boxes.

- `src/vehicle-models.js` loads each GLB once, turns it to face forward, merges static parts per material, puts wheels on pivots (spin and steer) and gives head, brake, reverse and blinker lamps their own lit materials. Custom paint recolours the body.
- `src/traffic-models.js` draws traffic with GPU instancing: one draw per model part for all cars of that model, each car in its own colour. The traffic AI still moves its original (now invisible) vehicle groups.
- The source downloads are kept out of git in `assets/models/vehicles/raw/`. To re-optimise them: `npx gltf-transform optimize raw/x.glb x.glb --join false --flatten false --instance false --palette false --simplify false --texture-size 1024 --texture-compress webp --compress meshopt`. To download more from Sketchfab, put your API token in `.sketchfab-token` (git-ignored).

## City surfaces and props

The city appears at once with small procedural textures; `src/city-materials.js` then loads photographic CC0 textures from [Poly Haven](https://polyhaven.com) (`assets/textures/city/`, WebP) and upgrades the same materials in place:

| Surface | Texture |
|---|---|
| Roads | Asphalt 02 |
| Footpaths | Interlocking concrete pavers |
| Kerbs, medians, plazas | Dirty concrete |
| Grass verges | Leafy grass (tinted) |
| Open ground | Dry ground 01 |
| Building walls | Medieval red brick, Beige wall 001, Painted plaster wall, Concrete tile facade, Grey plaster |

- Building facades are redrawn at 1024 px over the real wall textures, with a normal map, a roughness/metalness map (window glass is smooth and reflects the sky) and an emissive map of randomly lit windows for the night, mist and rain.
- In rain, roads and footpaths turn darker and shinier.
- Trees are two procedural species (broad canopy and columnar), shaded with vertex colours and instanced per area.
- Old-city and market streets have concrete electricity poles with cross-arms, occasional transformers and three sagging overhead wires; poles are solid to the car.
- The original full-size downloads are kept out of git in `assets/textures/city/src/`; `node tools/convert-textures.mjs` rebuilds the WebP files from them. Production builds copy only the WebP files.

### Real buildings (Lahore map)

- On the Lahore map, buildings use real outlines from OpenStreetMap (© OpenStreetMap contributors, ODbL). `tools/osm/osm-to-map.mjs` simplifies them and writes `footprints` into `assets/maps/<key>.json`.
- Known landmarks get a style, a storey count and features through the converter's `LANDMARKS` table. Examples: the GPO (cream verandahs, clock tower, chhatris), Lahore Museum (red brick, dome), the High Court, Neela Gumbad, churches, mosques, tombs and cinemas. Other outlines are styled from their OSM tags.
- Facade styles include colonial red brick, cream verandahs, bazaar plazas and modern ribbon glass. Rooftops carry water tanks, stair rooms and masts.
- Street-facing walls get shop shutters and English/Urdu shop boards. The boards are generic made-up names and adverts, and they glow at night.
- Summit Minar is modelled from its point of interest.
- Filler blocks avoid real outlines and landmarks. The colonial Mall Road district gets lawn trees instead of extra blocks.
- Heights are approximate: OSM rarely tags storeys. Outlines that cannot fit beside the roads, even after shrinking, are skipped (about 80 of 600).

## Pedestrians

The Settings panel has Low (6), Medium (12), High (18), and Very High (24) pedestrian density options. The pooled pedestrian system loads idle, walk, and run animations once, varies model scale and clothing colors, follows the roadside on Lahore's Androon, Mall Road, Canal Bank, and MM Alam routes, and uses existing crosswalks. Pedestrians wait when nearby vehicles approach; ambient traffic slows for an active crossing. The pedestrian system is disabled on free drive, non-Lahore routes, and the Ring Road/Wagah highway routes.

Models are stylized low-poly adults rather than photoreal or specifically Pakistani characters. The current pack does not include child models or traditional Pakistani outfits. Pedestrian behavior is intentionally lightweight: it supports sidewalk walking, idle/interaction loops, crosswalks, and basic vehicle avoidance, not full shop entry, dialogue, or physical collision.

## Third-party assets

City textures are from [Poly Haven](https://polyhaven.com) under CC0 1.0 (no attribution required; credited in Settings anyway). Vehicle model credits are in [assets/models/vehicles/CREDITS.md](assets/models/vehicles/CREDITS.md).
Real Mall Road map data is © OpenStreetMap contributors under the ODbL (see [assets/maps/README.md](assets/maps/README.md)).
Procedurally synthesized engine, tyre, crash, scrape, ambient and horn loops are original Mellow Miles CC0 assets; details are in [assets/audio/CREDITS.md](assets/audio/CREDITS.md).

The pedestrian GLBs are Quaternius models released under CC0 1.0; the license text is included in `assets/models/pedestrians/LICENSE-Quaternius.txt`.

- [Animated Men Pack](https://quaternius.com/packs/animatedmen.html)
- [Animated Women Pack](https://quaternius.com/packs/animatedwomen.html)
- [Ultimate Modular Men Pack](https://quaternius.com/packs/ultimatemodularcharacters.html)
- [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/)

`male-casual.glb`, `female-casual.glb`, and `male-hoodie.glb` are the corresponding local character variants.
The files in `assets/models/pedestrians/` are local copies; the game does not fetch models from Google Drive or GitHub at runtime.

## Vehicle and traffic systems

`js/vehicle-systems.js` supplies traffic class tuning and the ambient traffic controller. Lahore routes use a pooled set of 18 lightweight procedural vehicles across representative sedan, hatchback, motorcycle, auto-rickshaw, Qingqi, minibus, bus, delivery van, pickup, and decorated-truck silhouettes. Their cruise speeds and following distances vary by class and route; traffic eases off for slower vehicles, red/amber signals, and active pedestrian crossings. The existing traffic slider remains adjustable and labels its Low, Medium, High, and Very High ranges.

The garage adds a generic commuter motorcycle, per-vehicle game-tuning readouts, master audio volume, selectable headlight modes, and indicator/hazard controls. Player vehicles already had speed-sensitive steering, drift grip, wheel rotation, suspension response, brake lighting, and weather-driven headlamps; vehicle mass now affects acceleration and braking. Collisions can accumulate performance-affecting damage, with repair available in Settings. Engine, tire, horn, rain, siren, and collision sounds are synthesized with the Web Audio API; no vehicle audio files or new external packages are required.

The added traffic silhouettes and traffic signals are procedural Three.js geometry, not licensed manufacturer-specific models. Names such as Toyota Corolla, Honda Civic, or Suzuki Alto are not assigned to them. The 2016 Bugatti Chiron GLB is the user-provided asset already in the project; its licensing and distribution rights are outside the bundled Quaternius pedestrian license. No third-party vehicle model or texture was added in this phase.

Vehicle-system limitations: the procedural traffic models are representative rather than photoreal, do not have manufacturer-specific interiors or verified Pakistani registration details, and have no per-panel deformation or windshield damage. Traffic signals and following/overtaking logic are simplified game AI, not a full traffic simulation. Ambient vehicle sounds are not spatialized individually; synthesized vehicle sound responds to the selected player vehicle and the existing audio toggle/master volume.

## City road network (default route)

The **City Network** route (first pill in the route bar; the game starts on **Real Mall Road**, described below, and the welcome card links here) replaces the single endless road with a connected, Lahore-inspired city of about 2.2 × 2.2 km. Traffic drives on the **left**, as in Pakistan. The classic endless routes (Androon, Mall, Canal, MM Alam, Ring Road, Wagah and the international scenic routes) are unchanged and still selectable.

What the network contains:

- **Roads**: an outer divided Ring Road with curved corners; divided arterials (Mall Road, Jail Road, Main Boulevard, Gulberg Road); undivided two-way avenues with gentle bends (Ferozepur, Shadman, Davis Road); a one-way pair (Anarkali Bazaar, Temple Road); a service road with a sharp bend; four slip roads; a dead-end lane and a cul-de-sac.
- **Junctions**: four signalised junctions, including the five-way Regal Chowk; a stop-controlled crossroads; give-way T-junctions; and two roundabouts with central islands (Chauburji stands on Charing Cross). Junctions have stop lines, zebra crossings, give-way markings and lane arrows that match the lane rules.
- **U-turns**: 12 median openings on divided roads, each with a widened turning bay so buses and trucks fit. They have U-turn arrows on the median-side lane, a sign on the median nose and "U-TURN 100 m" advance signs.
- **Grade separation**: the Gulberg flyover over Jail Road, with ramps, piers, parapets and slip roads to Jail Road. The Jail Road underpass beneath Main Boulevard, with retaining walls and connecting slip roads. Canal bridges wherever a road crosses the Lahore Canal.
- **Details**: lane and edge lines (solid near junctions), double-yellow centre lines, reflective road studs, speed breakers with warning signs, kerbs and footpaths, planted medians, street lamps, trees, and about 780 buildings with shop fronts and rooftop water tanks. Signs include give way, stop, no entry, one way, dead end, speed limits, signal ahead, roundabout ahead, flyover/underpass and green direction signs.
- **Traffic AI**: 32 vehicles (the original 18 plus shared-geometry clones) follow lane centre-lines, keep to lane discipline (median-side lane for right turns and U-turns), stop at red/amber, give way at minor arms and roundabout entries, circulate roundabouts clockwise, take U-turns and respawn around the player.
- **Physics**: the City Network builds Rapier static colliders on one fixed rigid body from its existing box, circle and segment collider list, and uses a rounded kinematic character controller for player collision sweeps and sliding. Active traffic vehicles are mirrored as kinematic Rapier proxies and removed outside the 120 m active radius. The existing arcade/realistic driving, gearbox, steering and progressive braking controller remains the source of vehicle motion.
- **Navigation**: press **J** (or use the GPS panel, or **M** for the city map) to pick a destination. Routing respects one-way streets and turn restrictions. The panel gives turn-by-turn instructions such as "take the 2nd exit" and "make a U-turn through the median opening", plus a 3D chevron ribbon on the road and a heading-up minimap, and reroutes automatically when you leave the route. Delivery runs in the city use the same GPS.
- **Rules**: medians, walls, parapets, buildings and the roundabout islands are solid. Jumping a red light triggers a toast, and a police pursuit if pursuits are enabled. Driving into the canal resets you to the nearest road.

Code lives in `js/`:

| File | Responsibility |
| --- | --- |
| `road-network.js` | City layout, graph, curve sampling, elevations, lanes, height-aware surface queries, colliders |
| `junction-system.js` | Turn classification, permitted movements, lane discipline, right-of-way, connector paths |
| `intersection-system.js` | Junction surfaces, footpath corners, roundabouts, cul-de-sac, dead-end turning head |
| `road-markings.js` | Lines, arrows, zebras, stop/give-way markings, speed breakers, studs, signs |
| `traffic-signal-system.js` | Signal controllers, heads and red-light detection |
| `road-generator.js` | Mesh generation (roads, medians, flyover, underpass, canal, ground, buildings, trees, lamps, landmarks) |
| `city-traffic.js` | Network-following traffic AI |
| `route-navigation.js` | Routing, instructions, route ribbon, minimap, destination picker |
| `mission-system.js` | Job board (K), kerbside stops, customers, cargo and comfort physics, traffic-law fines, payouts |

All city geometry, textures and signs are procedural (canvas textures and merged Three.js geometry). No new third-party assets or packages were added, and `assets/` gained no new files. The geography is a stylised, Lahore-inspired layout: real place names are used for flavour, but their positions are not accurate. Pedestrians stay disabled on the City Network route for now.

### Real Mall Road (OpenStreetMap)

The **Real Mall Road** route uses the real street layout of about 2.1 × 2.0 km of central Lahore,
from the Lahore Museum and Anarkali to Charing Cross and Regal Chowk. It runs on the same road,
traffic, navigation, jobs and Rapier systems as the City Network, but reads its roads, junctions,
signals, building footprints, parks and named places from `assets/maps/mall-road.json`.

- Mall Road, Lytton Road, Queen's Road, McLeod Road and the other dual carriageways are divided
  roads. One-way streets keep their direction from OpenStreetMap.
- 28 real places (Lahore Museum, GPO, Lahore High Court, Punjab University, KEMU, the Islamic
  Summit Minar and others) are GPS destinations and job stops.
- About 530 real building footprints are placed as boxes with the game's facades. The streets are
  then filled in with generated buildings.
- Road widths come from the game's road classes, not the real roads. Roads at the edge of the
  area end in turning heads. Landmark models (Badshahi Mosque, Chauburji) are not placed on this
  route.
- **Feels like the real place** (`js/real-world-view.js`):
  - Floating name boards stand over real places (GPO, High Court, Lahore Museum and others) as you drive past.
  - A banner names the road when you turn onto it and the landmark you are passing ("Mall Road, near General Post Office").
  - The minimap shows your live GPS coordinates, with a **Real view** link to the same spot on Google Maps (satellite) for comparison.
  - **M** opens a top-down street map with real road names, building footprints, parks and places, plus a "See this spot on Google Maps" button. You can drag and zoom it.
- Switching between the City Network and Real Mall Road reloads the page, so only one city is kept
  in memory.

Map data © OpenStreetMap contributors, under the ODbL. The map file is a derived database and stays
ODbL; see [assets/maps/README.md](assets/maps/README.md) for the licence and how to rebuild it from
OpenStreetMap with `tools/osm/osm-to-map.mjs`.

### City jobs

Press **K** (or click the job pill, top right) on the City Network route to open job requests. Requests expire and new ones arrive. Every job uses the GPS for its route.

| Job | Goal | What counts against you |
| --- | --- | --- |
| Parcel Delivery | Hand over at the kerb by the promised time | Fragile items (cake, eggs, mithai, laptop) are damaged by hard braking, fast cornering and crashes; arriving late cuts the fee |
| Courier Route | Three kerbside drops in one run | Lateness and damage, as for deliveries |
| Ride Hail | The passenger waits at the kerb and walks to the car; a fare meter runs | Comfort (and so the tip) falls with g-forces, speeding, crashes and offences; the passenger cancels if you take too long to arrive |
| City Tour | Pick up tourists, then make kerbside photo stops at landmarks | As for Ride Hail |
| Chai Run | Collect a tray at a dhaba and deliver it hot | Hard driving sloshes tea out, crashes spill it, and it cools following Newton's law of cooling |
| Driving Test | Drive an examiner route through a signal junction and a roundabout, then park at the kerb | A serious fault (crash, red light, STOP sign, wrong way, over 15 km/h above the limit) or more than 15 minor faults fails the test. Passing grants the licence that Ride Hail and City Tour require |

Pick-ups, drop-offs and handovers require stopping fully in the left (kerb) lane, outside junctions (left-hand traffic). Customers walk between the footpath and the car's left doors.

During a job, these offences are fined by e-challan: running a red light, speeding (more than 10 km/h over the posted limit for 3 s), rolling through a STOP sign, wrong-way driving, and driving on the footpath. Fuel is charged per km for the current vehicle. Net earnings go to the PKR balance (which never drops below 0). Your driver rating is the average of the last 20 jobs.

Posted limits: Ring Road 80 km/h, arterials 60, avenues 50, streets 30. The GPS panel shows the current limit.

**Realistic driving** (Settings, on by default) uses real-world acceleration for each vehicle (coupe 0–100 km/h in about 5.5 s, rickshaw 0–50 in about 10 s), braking of about 1 g, light rolling and aerodynamic drag, and a tyre grip limit when cornering. **S** brakes like a pedal: a light tap slows gently, and holding it reaches full braking within about 0.35 s (a hypercar stops from 100 km/h in about 30 m). **Space** is the emergency stop (about 21 m from 100 km/h). Steering follows a bicycle model, so at low speed the car turns on a radius of about 4–5 m for U-turns and junction turns, and at speed the tyre grip limit takes over. Lifting off the throttle slows the car through engine braking, and steering while braking no longer starts a drift (drift is on Shift). Turning it off restores the arcade handling.
