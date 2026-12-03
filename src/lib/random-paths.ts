import { supabase } from './supabase';
import { labAnchors } from './lab-anchor';

// Places the terminal's `random` command can land (§7): every published
// log entry, lab experiment and /stuff category. The layout asks for this on every page,
// so the queries run once per build (one shared promise) and every page
// gets the same list. Best-effort: a failed query just means fewer
// places to land, never a failed build.
async function load(): Promise<string[]> {
  const paths: string[] = [];
  try {
    const { data } = await supabase.from('logs').select('slug').eq('published', true);
    paths.push(...(data ?? []).map((row) => `/log/${row.slug}/`));
  } catch {}
  try {
    // same order as /lab, so the anchors match
    const { data } = await supabase
      .from('lab')
      .select('name')
      .eq('published', true)
      .order('made', { ascending: false })
      .order('created_at', { ascending: false });
    paths.push(...labAnchors((data ?? []).map((row) => row.name as string)).map((a) => `/lab/#${a}`));
  } catch {}
  try {
    // one landing spot per category that has published items
    const { data } = await supabase.from('stuff').select('category').eq('published', true);
    const categories = new Set((data ?? []).map((row) => row.category as string));
    paths.push(...[...categories].map((c) => `/stuff/#${c}`));
  } catch {}
  return paths;
}

let cached: Promise<string[]> | null = null;
export function getRandomPaths(): Promise<string[]> {
  cached ??= load();
  return cached;
}
