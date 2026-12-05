/** @import { HtmlOutputArtifact } from './server.js' */

/**
 * The pages made by the static build that only redirect to another page, so
 * that a rendered page of the same name can take their place. Kept out of the
 * package's exports.
 *
 * @type {WeakSet<HtmlOutputArtifact>}
 */
export const redirectPages = new WeakSet();
