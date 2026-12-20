/** Fit up to four complete cards in the actual available content width. */
export function visibleSellerCards(width: number, staffCount: number, minCardWidth = 260, gap = 12): number {
  const capacity = Math.max(1, Math.floor((Math.max(0, width) + gap) / (minCardWidth + gap)));
  return Math.max(1, Math.min(4, staffCount, capacity));
}
