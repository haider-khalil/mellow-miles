/*
 * Exposes modern Three.js (ES modules) as the global `THREE` that the game scripts use.
 * Addons the game needs are attached to it under their old global names.
 */
import * as THREE_NS from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Every canvas texture in the game is colour data (facades, signs, sky, asphalt), so they are
// tagged sRGB for correct colour management.
class CanvasTexture extends THREE_NS.CanvasTexture {
  constructor(...args) {
    super(...args);
    this.colorSpace = THREE_NS.SRGBColorSpace;
  }
}

const THREE = Object.assign({}, THREE_NS, { GLTFLoader, MeshoptDecoder, SkeletonUtils, CanvasTexture });
window.THREE = THREE;
export default THREE;
