/*
 * Mellow Miles entry point. Order matters: THREE first, then the systems the game uses,
 * then the rendering pipeline, then the game itself.
 */
import './three-global.js';
import '../js/vehicle-systems.js';
import '../js/pedestrian-system.js';
import '../js/road-network.js';
import '../js/junction-system.js';
import '../js/intersection-system.js';
import '../js/road-markings.js';
import '../js/traffic-signal-system.js';
import '../js/road-generator.js';
import '../js/city-traffic.js';
import '../js/route-navigation.js';
import '../js/mission-system.js';
import '../js/real-world-view.js';
import '../js/lahore-3d-map.js';
import './render-pipeline.js';
import './vehicle-models.js';
import './traffic-models.js';
import './city-materials.js';
import './attract-mode.js';
import './logbook.js';
import './game.js';
import './ui-manager.js';
