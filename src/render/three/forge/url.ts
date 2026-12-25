/** Fingerprint of everything in public/forge, set by vite.config.ts. Lets browsers keep the files forever and still see new art. */
declare const __ART__: string;
const version = typeof __ART__ === 'string' ? `?v=${__ART__}` : '';

/** Address of a file in public/forge. */
export const forgeUrl = (path: string): string => `${import.meta.env?.BASE_URL ?? './'}forge/${path}${version}`;
