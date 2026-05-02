// queue.js — bounded async queue with concurrency control.
//
// Drops tasks silently when full. Acceptable for visualization streams
// where missing an event is better than backing up.

export function createQueue(concurrency, maxPending) {
  let _active = 0;
  const _pending = [];
  let _dropped = 0;

  function _drain() {
    while (_active < concurrency && _pending.length) {
      const fn = _pending.shift();
      _active++;
      fn().catch(() => {}).finally(() => { _active--; _drain(); });
    }
  }

  function push(asyncFn) {
    if (_pending.length >= maxPending) { _dropped++; return false; }
    _pending.push(asyncFn);
    _drain();
    return true;
  }

  function stats() {
    return { active: _active, pending: _pending.length, dropped: _dropped };
  }

  return { push, stats };
}
