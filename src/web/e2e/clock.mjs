// Preloaded into the suite's backend (playwright.config.ts): its day is the
// browser's TODAY, or tests about due dates would pass only for a while. Time
// still runs, as sessions and tokens need it to.
import { TODAY } from './env.ts';

const RealDate = Date;
const offset = Date.parse(TODAY) - RealDate.now();

globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length > 0) super(...args);
    else super(RealDate.now() + offset);
  }

  static now() {
    return RealDate.now() + offset;
  }
};
