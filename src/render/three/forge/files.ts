import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export { forgeUrl } from './url';

/** Reads both the plain models in public/forge and the packed ones the build makes (tools/pack-models.ts). */
export const modelLoader = (): GLTFLoader => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
