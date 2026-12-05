/**
 * Bracket maps from bidi-js 1.1.0 (MIT). Pair data is Unicode BidiBrackets.
 */
import { BIDI_BRACKETS_DATA as data } from "./bidi-brackets-data.js";
import { parseCharacterMap } from "./parse-character-map.js";

let openToClose, closeToOpen, canonical;

function parse() {
  if (!openToClose) {
    //const start = performance.now()
    const { map, reverseMap } = parseCharacterMap(data.pairs, true);
    openToClose = map;
    closeToOpen = reverseMap;
    canonical = parseCharacterMap(data.canonical, false).map;
    //console.log(`brackets parsed in ${performance.now() - start}ms`)
  }
}

/**
 * Get the opening bracket character corresponding to a given closing bracket character.
 * @param {string} char
 * @returns {string | null}
 */
export function openingToClosingBracket(char) {
  parse();
  return openToClose.get(char) || null;
}

/**
 * Get the closing bracket character corresponding to a given opening bracket character.
 * @param {string} char
 * @returns {string | null}
 */
export function closingToOpeningBracket(char) {
  parse();
  return closeToOpen.get(char) || null;
}

/**
 * Retrieves the canonical form of a bracket character.
 * @param {string} char
 * @returns {string | null}
 */
export function getCanonicalBracket(char) {
  parse();
  return canonical.get(char) || null;
}
