-- StudentIoT4 remote LED command channel.
-- Existing public.sensor_readings and its policies are intentionally untouched.

create table public.device_control_operators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.device_control_operators enable row level security;
revoke all on table public.device_control_operators from anon, authenticated;
grant select (user_id, enabled) on table public.device_control_operators to authenticated;

create policy "Operators can read their own authorization"
on public.device_control_operators
for select
to authenticated
using ((select auth.uid()) = user_id);

create table public.device_commands (
  id uuid primary key default gen_random_uuid(),
  device_name text not null check (device_name = 'ESP32-01'),
  target text not null check (target in ('external_led', 'builtin_led')),
  desired_state boolean not null,
  status text not null default 'pending'
    check (status in ('pending', 'acknowledged', 'failed')),
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '60 seconds'),
  acknowledged_at timestamptz,
  constraint device_commands_expiry_window
    check (expires_at > created_at and expires_at <= created_at + interval '2 minutes')
);

create index device_commands_device_pending_idx
on public.device_commands (device_name, status, expires_at, created_at);

create index device_commands_device_created_idx
on public.device_commands (device_name, created_at desc);

create index device_commands_requested_by_idx
on public.device_commands (requested_by);

alter table public.device_commands enable row level security;
revoke all on table public.device_commands from anon, authenticated;

grant select (id, device_name, target, desired_state, status, created_at, expires_at, acknowledged_at)
on table public.device_commands to anon;

grant update (status, acknowledged_at)
on table public.device_commands to anon;

grant select (id, device_name, target, desired_state, status, created_at, expires_at, acknowledged_at)
on table public.device_commands to authenticated;

grant insert (device_name, target, desired_state, requested_by)
on table public.device_commands to authenticated;

create policy "ESP32 can read only live pending commands"
on public.device_commands
for select
to anon
using (
  device_name = 'ESP32-01'
  and status = 'pending'
  and expires_at > now()
);

create policy "Authorized operators can read command history"
on public.device_commands
for select
to authenticated
using (
  exists (
    select 1
    from public.device_control_operators o
    where o.user_id = (select auth.uid())
      and o.enabled = true
  )
);

create policy "Authorized operators can enqueue LED commands"
on public.device_commands
for insert
to authenticated
with check (
  requested_by = (select auth.uid())
  and device_name = 'ESP32-01'
  and status = 'pending'
  and expires_at > now()
  and expires_at <= now() + interval '2 minutes'
  and exists (
    select 1
    from public.device_control_operators o
    where o.user_id = (select auth.uid())
      and o.enabled = true
  )
);

create policy "ESP32 can acknowledge pending commands"
on public.device_commands
for update
to anon
using (
  device_name = 'ESP32-01'
  and status = 'pending'
  and expires_at > now()
)
with check (
  device_name = 'ESP32-01'
  and status in ('acknowledged', 'failed')
  and acknowledged_at is not null
);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'device_commands'
  ) then
    alter publication supabase_realtime add table public.device_commands;
  end if;
end
$$;
