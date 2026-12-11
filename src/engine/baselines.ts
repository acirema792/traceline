// The checks teams run today, kept so the eval can compare against them.
// Neither is used by the app to make a decision.

import type { ReleaseSnapshot } from './types';

export type BaselineVerdict = 'READY' | 'BLOCKED';

/** "Every requirement and test in the release is Done." */
export function statusOnly(snap: ReleaseSnapshot): BaselineVerdict {
  const all = [...snap.requirements, ...snap.tests];
  return all.length > 0 && all.every((i) => i.status === 'Done') ? 'READY' : 'BLOCKED';
}

/** "Every requirement has a test linked to it" (any link type, any result). */
export function linkOnly(snap: ReleaseSnapshot): BaselineVerdict {
  const testKeys = new Set(snap.tests.map((x) => x.key));
  return snap.requirements.length > 0 &&
    snap.requirements.every((r) => snap.links.some((l) => l.to === r.key && testKeys.has(l.from)))
    ? 'READY'
    : 'BLOCKED';
}
