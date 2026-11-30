// In-page anchors for /lab entries (/lab/#keymash), made from each
// entry's name so there's no slug column to keep in sync. Renaming an
// entry changes its anchor; a repeated name gets -2, -3...
//
// Pass names in /lab's display order (made desc, created_at desc): the
// numbering of repeated names depends on it, and both /lab and the
// terminal's `random` must agree.
export function labAnchors(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const base =
      name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'experiment';
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}
