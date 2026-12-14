// Test clock frozen at 2026-10-25 10:00, before the expiry of the test quotes (209901-11 and 209901-12, expired on
// 2026-10-29). Time then moves forward normally. Import it first, before the worker.
const RealDate = Date;
const offset = RealDate.parse('2026-10-25T10:00:00+02:00') - RealDate.now();
class FrozenDate extends RealDate {
  constructor(...a) { super(...(a.length ? a : [RealDate.now() + offset])); }
  static now() { return RealDate.now() + offset; }
}
globalThis.Date = FrozenDate;
