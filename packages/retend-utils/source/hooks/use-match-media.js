/** @import { SourceCell } from 'retend' */
import { Cell, getActiveRenderer, onSetup } from 'retend';
import { getGlobalContext } from 'retend/context';

const MATCH_MEDIA_CACHE_KEY = Symbol('hooks:useMatchMedia:queriesCache');

/**
 * Creates a reactive cell that tracks the result of a media query.
 *
 * @param {string} query - The media query string (e.g., '(min-width: 768px)').
 * @returns {Cell<boolean>} A reactive cell whose value is `true` if the media query matches, `false` otherwise.
 * @type {(query: string) => Cell<boolean>}
 *
 *  @example
 * import { useMatchMedia } from 'retend-utils/hooks';
 *
 * const isLargeScreen = useMatchMedia('(min-width: 1024px)');
 * isLargeScreen.listen((matches) => {
 *   console.log(matches ? 'Large screen detected' : 'Small screen detected');
 * });
 */
export const useMatchMedia = (query) => {
  const { globalData } = getGlobalContext();
  /** @type {Map<string, MatchMediaEntry> | undefined} */
  let queries = globalData.get(MATCH_MEDIA_CACHE_KEY);
  if (!queries) {
    queries = new Map();
    globalData.set(MATCH_MEDIA_CACHE_KEY, queries);
  }
  let entry = queries.get(query);
  if (!entry) {
    const renderer = getActiveRenderer();
    const { host: window } = renderer;
    const mediaQueryList =
      'matchMedia' in window ? window.matchMedia(query) : undefined;
    entry = {
      match: Cell.source(mediaQueryList ? mediaQueryList.matches : false),
      count: 0,
      mediaQueryList: undefined,
      listener: undefined,
    };
    queries.set(query, entry);
  }
  const data = entry;
  const cache = queries;
  onSetup(() => {
    const { host: window } = getActiveRenderer();
    if (!('matchMedia' in window)) return;
    if (data.count === 0) {
      const mediaQueryList = window.matchMedia(query);
      data.match.set(mediaQueryList.matches);
      /** @param {MediaQueryListEvent} event */
      const listener = (event) => data.match.set(event.matches);
      mediaQueryList.addEventListener('change', listener);
      // Kept with the shared entry, so whichever caller is last to go
      // removes it.
      data.mediaQueryList = mediaQueryList;
      data.listener = listener;
    }
    data.count++;
    return () => {
      data.count--;
      if (data.count === 0) {
        if (data.listener) {
          data.mediaQueryList?.removeEventListener('change', data.listener);
        }
        data.mediaQueryList = undefined;
        data.listener = undefined;
        if (cache.get(query) === data) cache.delete(query);
      }
    };
  });
  return Cell.derived(() => data.match.get());
};

/**
 * @typedef {object} MatchMediaEntry
 * @property {SourceCell<boolean>} match
 * @property {number} count
 * @property {MediaQueryList | undefined} mediaQueryList
 * @property {((event: MediaQueryListEvent) => void) | undefined} listener
 */
