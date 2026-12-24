import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Fingerprint of everything in public/forge, set by vite.config.ts. Lets browsers keep the files forever and still see new art. */
declare const __ART__: string;
const version = typeof __ART__ === 'string' ? `?v=${__ART__}` : '';

/** Address of a file in public/forge. */
export const forgeUrl = (path: string): string => `${import.meta.env?.BASE_URL ?? './'}forge/${path}${version}`;

/** Reads both the plain models in public/forge and the packed ones the build makes (tools/pack-models.ts). */
export const modelLoader = (): GLTFLoader => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
