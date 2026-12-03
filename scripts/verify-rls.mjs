#!/usr/bin/env node
/**
 * Proves the `logs`, `lab`, `now` and `stuff` RLS policies actually work — not just that they
 * exist (blueprint.md §13, scaffold Definition of done #5).
 *
 * What it does, in order:
 *   1. Uses the SERVICE ROLE key to insert one throwaway unpublished
 *      test row into `logs`.
 *   2. Uses the ANON key to confirm that row is invisible via SELECT.
 *   3. Uses the ANON key to attempt an INSERT, and confirms it is
 *      rejected.
 *   4. Same three checks for `lab` and `stuff`.
 *   5. Anon UPDATE / DELETE, on rows anon can actually SEE (an invisible
 *      row would pass trivially):
 *        - `logs`, `lab` and `stuff`: a same-value UPDATE of a real published row
 *          (harmless even if RLS were broken) must affect 0 rows;
 *        - `now` (anon can read every row): seed a throwaway row, then
 *          anon UPDATE, DELETE and INSERT must all leave it untouched.
 *      The throwaway `now` row has an empty value, so /now never shows it.
 *      No published test rows are ever created: a publish fires the
 *      rebuild webhook and could put a test row on the live site.
 *   6. Uses the SERVICE ROLE key to delete every row it created,
 *      regardless of what happened above.
 *   7. Prints a PASS/FAIL summary and exits non-zero on any failure.
 *
 * Usage:
 *   SUPABASE_URL=https://xxxx.supabase.co \
 *   SUPABASE_ANON_KEY=... \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *   node scripts/verify-rls.mjs
 *
 * Pass the service role key as a shell env var, not in a .env file —
 * it must never end up on disk in this repo, even ignored. It is only
 * ever needed for this one-off, local, manual check.
 */

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;

for (const [name, value] of Object.entries({
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY,
})) {
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
}

const TEST_SLUG = `rls-test-${Date.now()}`;
const ANON_INSERT_SLUG = `rls-test-anon-insert-${Date.now()}`;
const LAB_TEST_NAME = `rls-test-lab-${Date.now()}`;
const LAB_ANON_INSERT_NAME = `rls-test-lab-anon-insert-${Date.now()}`;
const STUFF_TEST_NAME = `rls-test-stuff-${Date.now()}`;
const STUFF_ANON_INSERT_NAME = `rls-test-stuff-anon-insert-${Date.now()}`;
const NOW_TEST_KEY = `rls-test-now-${Date.now()}`;
const NOW_ANON_INSERT_KEY = `rls-test-now-anon-insert-${Date.now()}`;

const rest = (path) => `${SUPABASE_URL}/rest/v1/${path}`;

function headers(key, extra = {}) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

let failures = 0;

function report(label, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function cleanup() {
  await fetch(rest(`logs?slug=eq.${encodeURIComponent(TEST_SLUG)}`), {
    method: 'DELETE',
    headers: headers(SUPABASE_SERVICE_ROLE_KEY),
  }).catch(() => {});
  await fetch(rest(`logs?slug=eq.${encodeURIComponent(ANON_INSERT_SLUG)}`), {
    method: 'DELETE',
    headers: headers(SUPABASE_SERVICE_ROLE_KEY),
  }).catch(() => {});
  for (const name of [LAB_TEST_NAME, LAB_ANON_INSERT_NAME]) {
    await fetch(rest(`lab?name=eq.${encodeURIComponent(name)}`), {
      method: 'DELETE',
      headers: headers(SUPABASE_SERVICE_ROLE_KEY),
    }).catch(() => {});
  }
  for (const name of [STUFF_TEST_NAME, STUFF_ANON_INSERT_NAME]) {
    await fetch(rest(`stuff?name=eq.${encodeURIComponent(name)}`), {
      method: 'DELETE',
      headers: headers(SUPABASE_SERVICE_ROLE_KEY),
    }).catch(() => {});
  }
  for (const key of [NOW_TEST_KEY, NOW_ANON_INSERT_KEY]) {
    await fetch(rest(`now?key=eq.${encodeURIComponent(key)}`), {
      method: 'DELETE',
      headers: headers(SUPABASE_SERVICE_ROLE_KEY),
    }).catch(() => {});
  }
}

// RLS doesn't reject a forbidden UPDATE/DELETE with an error: the
// statement simply matches 0 rows. So "rejected" here means HTTP error,
// or success with nothing returned (Prefer: return=representation).
async function affectedRows(res) {
  if (!res.ok) return 0;
  const body = await res.json().catch(() => null);
  return Array.isArray(body) ? body.length : 0;
}

// Anon same-value UPDATE of one real published row in `table`. Writes
// the value it already has, so even a broken policy changes nothing.
async function checkPublishedUpdate(table, idField, field) {
  const pick = await fetch(rest(`${table}?select=${idField},${field}&published=eq.true&limit=1`), {
    headers: headers(SUPABASE_SERVICE_ROLE_KEY),
  });
  const rows = await pick.json().catch(() => []);
  if (!pick.ok || !rows.length) {
    console.log(`[SKIP] ${table}: anon UPDATE of a published row — no published rows to try`);
    return;
  }
  const row = rows[0];
  const res = await fetch(rest(`${table}?${idField}=eq.${encodeURIComponent(row[idField])}`), {
    method: 'PATCH',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify({ [field]: row[field] }),
  });
  const n = await affectedRows(res);
  report(`${table}: anon UPDATE of a published (visible) row is rejected`, n === 0, `HTTP ${res.status}, ${n} row(s) changed`);
}

// `now` is fully readable by anon, so writes are tested on a row anon
// can see: a throwaway one with an empty value (never shown on /now).
async function checkNow() {
  const seedRes = await fetch(rest('now'), {
    method: 'POST',
    headers: headers(SUPABASE_SERVICE_ROLE_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify({ key: NOW_TEST_KEY, value: '', sort_order: 999 }),
  });
  report('now: seed throwaway row (service role)', seedRes.ok, `HTTP ${seedRes.status}`);
  if (!seedRes.ok) {
    console.error(await seedRes.text());
    return;
  }

  const seen = await fetch(rest(`now?key=eq.${encodeURIComponent(NOW_TEST_KEY)}`), {
    headers: headers(SUPABASE_ANON_KEY),
  });
  const seenBody = await seen.json().catch(() => null);
  report(
    'now: anon can read the row (so the write checks below mean something)',
    seen.ok && Array.isArray(seenBody) && seenBody.length === 1,
    `HTTP ${seen.status}, ${Array.isArray(seenBody) ? seenBody.length : '?'} row(s)`
  );

  const updateRes = await fetch(rest(`now?key=eq.${encodeURIComponent(NOW_TEST_KEY)}`), {
    method: 'PATCH',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify({ value: 'rls test: this update should be rejected' }),
  });
  const updated = await affectedRows(updateRes);

  const deleteRes = await fetch(rest(`now?key=eq.${encodeURIComponent(NOW_TEST_KEY)}`), {
    method: 'DELETE',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
  });
  const deleted = await affectedRows(deleteRes);

  // the service role's view is the truth: the row must still be there, unchanged
  const after = await fetch(rest(`now?key=eq.${encodeURIComponent(NOW_TEST_KEY)}`), {
    headers: headers(SUPABASE_SERVICE_ROLE_KEY),
  });
  const afterBody = await after.json().catch(() => []);
  const row = Array.isArray(afterBody) ? afterBody[0] : undefined;
  report('now: anon UPDATE is rejected', updated === 0 && row?.value === '', `HTTP ${updateRes.status}, ${updated} row(s) changed`);
  report('now: anon DELETE is rejected', deleted === 0 && !!row, `HTTP ${deleteRes.status}, ${deleted} row(s) deleted`);

  const insertRes = await fetch(rest('now'), {
    method: 'POST',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify({ key: NOW_ANON_INSERT_KEY, value: '', sort_order: 999 }),
  });
  report('now: anon INSERT is rejected', !insertRes.ok, `HTTP ${insertRes.status}`);
}

// Same three checks for `lab`: seed an unpublished row, anon can't see
// it, anon can't insert.
async function checkLab() {
  const labRow = (name, published) => ({
    name,
    url: 'https://example.com',
    made: '2026-01-01',
    published,
  });

  const seedRes = await fetch(rest('lab'), {
    method: 'POST',
    headers: headers(SUPABASE_SERVICE_ROLE_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify(labRow(LAB_TEST_NAME, false)),
  });
  report('lab: seed unpublished test row (service role)', seedRes.ok, `HTTP ${seedRes.status}`);
  if (!seedRes.ok) {
    console.error(await seedRes.text());
    return;
  }

  const selectRes = await fetch(rest(`lab?name=eq.${encodeURIComponent(LAB_TEST_NAME)}`), {
    headers: headers(SUPABASE_ANON_KEY),
  });
  const selectBody = await selectRes.json().catch(() => null);
  report(
    'lab: anon SELECT cannot see the unpublished row',
    selectRes.ok && Array.isArray(selectBody) && selectBody.length === 0,
    `HTTP ${selectRes.status}, ${Array.isArray(selectBody) ? selectBody.length : '?'} row(s) returned`
  );

  const insertRes = await fetch(rest('lab'), {
    method: 'POST',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify(labRow(LAB_ANON_INSERT_NAME, true)),
  });
  report('lab: anon INSERT is rejected', !insertRes.ok, `HTTP ${insertRes.status}`);
}

// Same three checks for `stuff`. Like lab, no anon DELETE check: the
// only rows anon can see are real published items, which a broken policy
// would actually delete. The owner-only `for all` policy covers DELETE the
// same way it covers the UPDATE checked in checkPublishedUpdate (which
// prints SKIP until a real stuff item is published).
async function checkStuff() {
  const stuffRow = (name, published) => ({
    name,
    category: 'tools',
    why: 'rls verification row — safe to delete',
    published,
  });

  const seedRes = await fetch(rest('stuff'), {
    method: 'POST',
    headers: headers(SUPABASE_SERVICE_ROLE_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify(stuffRow(STUFF_TEST_NAME, false)),
  });
  report('stuff: seed unpublished test row (service role)', seedRes.ok, `HTTP ${seedRes.status}`);
  if (!seedRes.ok) {
    console.error(await seedRes.text());
    return;
  }

  const selectRes = await fetch(rest(`stuff?name=eq.${encodeURIComponent(STUFF_TEST_NAME)}`), {
    headers: headers(SUPABASE_ANON_KEY),
  });
  const selectBody = await selectRes.json().catch(() => null);
  report(
    'stuff: anon SELECT cannot see the unpublished row',
    selectRes.ok && Array.isArray(selectBody) && selectBody.length === 0,
    `HTTP ${selectRes.status}, ${Array.isArray(selectBody) ? selectBody.length : '?'} row(s) returned`
  );

  const insertRes = await fetch(rest('stuff'), {
    method: 'POST',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify(stuffRow(STUFF_ANON_INSERT_NAME, true)),
  });
  report('stuff: anon INSERT is rejected', !insertRes.ok, `HTTP ${insertRes.status}`);
}

async function main() {
  // 1. seed one unpublished row with the service role key
  const seedRes = await fetch(rest('logs'), {
    method: 'POST',
    headers: headers(SUPABASE_SERVICE_ROLE_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify({
      slug: TEST_SLUG,
      body: 'rls verification row — safe to delete',
      published: false,
    }),
  });
  report('seed unpublished test row (service role)', seedRes.ok, `HTTP ${seedRes.status}`);
  if (!seedRes.ok) {
    console.error(await seedRes.text());
    await cleanup();
    process.exit(1);
  }

  // 2. anon SELECT must not see it
  const selectRes = await fetch(rest(`logs?slug=eq.${encodeURIComponent(TEST_SLUG)}`), {
    headers: headers(SUPABASE_ANON_KEY),
  });
  const selectBody = await selectRes.json().catch(() => null);
  const invisible = selectRes.ok && Array.isArray(selectBody) && selectBody.length === 0;
  report(
    'anon SELECT cannot see the unpublished row',
    invisible,
    `HTTP ${selectRes.status}, ${Array.isArray(selectBody) ? selectBody.length : '?'} row(s) returned`
  );

  // 3. anon INSERT must be rejected
  const insertRes = await fetch(rest('logs'), {
    method: 'POST',
    headers: headers(SUPABASE_ANON_KEY, { Prefer: 'return=representation' }),
    body: JSON.stringify({
      slug: ANON_INSERT_SLUG,
      body: 'this insert should be rejected by RLS',
      published: true,
    }),
  });
  const insertRejected = !insertRes.ok;
  report('anon INSERT is rejected', insertRejected, `HTTP ${insertRes.status}`);
  if (!insertRejected) {
    console.error(
      'anon insert succeeded — RLS is not enforcing owner-only writes. Body:',
      await insertRes.text()
    );
  }

  await checkLab();
  await checkStuff();

  await checkPublishedUpdate('logs', 'id', 'title');
  await checkPublishedUpdate('lab', 'id', 'name');
  await checkPublishedUpdate('stuff', 'id', 'name');
  await checkNow();

  await cleanup();

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error('Unexpected error:', err);
  await cleanup();
  process.exit(1);
});
