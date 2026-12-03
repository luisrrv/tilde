// /stuff's categories, in display order. Lives in code, not in a DB check
// constraint, so adding one is a one-line change with no migration. Keep
// names short, lowercase, one word: /stuff's sticky category line must fit
// on one line at 360px (about six of these).
export const STUFF_CATEGORIES = ['games', 'music', 'tools', 'websites'] as const;
