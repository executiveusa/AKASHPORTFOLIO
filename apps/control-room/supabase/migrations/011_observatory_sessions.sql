-- Independent of legacy sphere_meetings. Apply before deploying the control room.
begin;
create table public.observatory_sessions (
  id uuid primary key,
  owner_email text not null,
  topic text not null,
  started_at timestamptz not null default now(),
  closed_at timestamptz,
  status text not null default 'running' check (status in ('running','ready','failed')),
  decisions text[] not null default '{}',
  coherence real check (coherence between 0 and 1),
  approval_required boolean not null default false,
  review text check (review in ('approved','rejected')),
  reviewed_at timestamptz,
  check ((review is null) = (reviewed_at is null)),
  check (review is null or (status = 'ready' and approval_required)),
  check ((status = 'running') = (closed_at is null)),
  check (status <> 'ready' or cardinality(decisions) > 0)
);
create index observatory_recent on public.observatory_sessions (owner_email, started_at desc);
alter table public.observatory_sessions enable row level security;
revoke all on public.observatory_sessions from public, anon, authenticated;
grant select, insert, update on public.observatory_sessions to service_role;
commit;
