export const MIN_REFERENCE_SIMILARITY = .65;
const THIN_SCHOOL_ITEMS = new Set(["pen", "pencil", "ruler"]);

export function foregroundCandidate(ranked) {
  const [leader, next] = ranked;
  return leader && THIN_SCHOOL_ITEMS.has(leader.label) && leader.score >= .30 &&
    leader.score - (next?.score ?? 0) >= .14 ? leader : null;
}

export function chooseForegroundLabel(primary, confirmation) {
  const first = foregroundCandidate(primary);
  const second = foregroundCandidate(confirmation);
  return first && second?.label === first.label
    ? {label: first.label, score: Math.min(first.score, second.score)} : null;
}

export function chooseVisualMatch(ranked, references, {threshold, margin}) {
  const [leader, next] = ranked;
  if (!leader || leader.label === "other") return null;
  const clear = leader.score >= threshold && leader.score - (next?.score ?? 0) >= margin;
  const first = references.get(leader.label);
  const second = next?.label !== "other" && next?.score >= .18 ? references.get(next.label) : undefined;
  if (Number.isFinite(first) && Number.isFinite(second) && Math.abs(first - second) >= .08) {
    const best = first > second ? leader : next;
    if (Math.max(first, second) >= MIN_REFERENCE_SIMILARITY && (!clear || best === leader)) {
      return {...best, online: true};
    }
  }
  return clear ? {...leader, online: first >= MIN_REFERENCE_SIMILARITY} : null;
}
