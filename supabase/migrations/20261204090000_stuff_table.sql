-- /stuff: things worth keeping or recommending, published from /admin
-- like logs and lab (§11: the table is added now because the page needs
-- it). /links was folded in here: any item can carry a url.
--
-- One file, run once: table + RLS (same owner UUID as the other tables).
-- No seed rows; items are added through /admin.

create table stuff (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  category     text not null,          -- one of STUFF_CATEGORIES in src/lib/stuff-categories.ts
                                       -- (no DB check: adding a category is a code change only)
  why          text not null,          -- one plain-text line, not markdown
  url          text,                   -- optional; makes the name an outbound link
  since        smallint,               -- optional year
  published    boolean not null default false,
  published_at timestamptz,            -- set by /admin on FIRST publish, never cleared:
                                       -- drives the order and the "new" marker
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table stuff enable row level security;

create policy "anon reads published stuff"
  on stuff for select to anon
  using (published = true);

create policy "owner does everything on stuff"
  on stuff for all to authenticated
  using      (auth.uid() = '2e9f8673-d8d2-4827-80f9-500879ff3b48')
  with check (auth.uid() = '2e9f8673-d8d2-4827-80f9-500879ff3b48');
