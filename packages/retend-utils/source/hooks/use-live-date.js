/** @import { SourceCell } from 'retend' */
import { Cell, getActiveRenderer, onSetup } from 'retend';
import { getGlobalContext } from 'retend/context';

const RUNNING_TIMERS_KEY = 'hooks:useLiveDate:timers';

/**
 *
 * Tracks the current system date and time.
 *
 * @param {number} [interval] How often to update the date and time, in milliseconds.
 * Defaults to 1000 (1 second).
 *
 * @returns {Cell<Date>} A Cell containing the current date and time.
 *
 * @example
 * import { useLiveDate } from 'retend-utils/hooks';
 *
 * function MyClock() {
 *   const now = useLiveDate();
 *   const nowTimeStr = Cell.derived(() => now.get().toLocaleTimeString())
 *
 *   return (
 *     <div>
 *       The current time is: {nowTimeStr}
 *     </div>
 *   );
 * }
 */
export function useLiveDate(interval = 1000) {
  const { globalData } = getGlobalContext();

  /** @type {Map<number, LiveDateTimer>} */
  let runningTimers = globalData.get(RUNNING_TIMERS_KEY);
  if (!runningTimers) {
    runningTimers = new Map();
    globalData.set(RUNNING_TIMERS_KEY, runningTimers);
  }

  let timer = runningTimers.get(interval);
  if (!timer) {
    timer = { now: Cell.source(new Date()), count: 0, id: undefined };
    runningTimers.set(interval, timer);
  }
  const entry = timer;

  // The timer runs while at least one caller is set up, and stops when the
  // last one goes away.
  onSetup(() => {
    /** @type {{ host: Window }} */
    const { host: window } = getActiveRenderer();
    if (entry.count === 0) {
      entry.now.set(new Date());
      entry.id = window.setInterval(() => {
        entry.now.set(new Date());
      }, interval);
    }
    entry.count++;
    return () => {
      entry.count--;
      if (entry.count === 0) {
        window.clearInterval(entry.id);
        entry.id = undefined;
      }
    };
  });

  return entry.now;
}

/**
 * @typedef {object} LiveDateTimer
 * @property {SourceCell<Date>} now
 * @property {number} count
 * @property {number | undefined} id
 */
