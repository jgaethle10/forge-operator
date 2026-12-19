const STATES = {
  blocked: {
    label: 'BLOCKED',
    title: 'Unresolved dependencies found',
    appearance: 'warning',
    lozengeAppearance: 'warning',
    guidance: 'Resolve the visible blockers, then run the review again.'
  },
  incomplete: {
    label: 'INCOMPLETE',
    title: 'Review could not prove a clear path',
    appearance: 'warning',
    lozengeAppearance: 'warning',
    guidance: 'Inspect the uncertainty below before relying on this result.'
  },
  unavailable: {
    label: 'UNAVAILABLE',
    title: 'Review unavailable',
    appearance: 'error',
    lozengeAppearance: 'danger',
    guidance: 'Confirm access to this issue, then try again.'
  },
  done_no_visible_blockers: {
    label: 'CLEAR',
    title: 'No visible blockers found',
    appearance: 'success',
    lozengeAppearance: 'success',
    guidance: 'The issue is done, but this review is not a release approval.'
  },
  open_no_visible_blockers: {
    label: 'OPEN',
    title: 'No visible blockers found',
    appearance: 'information',
    lozengeAppearance: 'information',
    guidance: 'The issue is still open. This review is not a release approval.'
  }
};

const safeArray = value => Array.isArray(value) ? value.filter(x => typeof x === 'string') : [];
const safeCount = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

function buildReviewViewModel(result = {}) {
  const state = Object.hasOwn(STATES, result?.state) ? result.state : 'unavailable';
  const blockers = safeArray(result?.blockers);
  const cycles = safeArray(result?.cycles);
  const unknown = safeArray(result?.unknown);
  const config = STATES[state];
  return {
    state,
    ...config,
    reads: safeCount(result?.reads),
    edges: safeCount(result?.edges),
    blockers,
    cycles,
    unknown,
    detailCount: blockers.length + cycles.length + unknown.length
  };
}

export {buildReviewViewModel};
