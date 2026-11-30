-- Messagerie privée entre un agent et les responsables de son organisation.
-- Les messages ne sont accessibles qu'à l'agent concerné et aux rôles RH autorisés.

create table if not exists public.employee_admin_conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  subject text not null default 'Échange avec l’administration',
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint employee_admin_conversations_one_per_employee unique (employee_id)
);

create table if not exists public.employee_admin_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.employee_admin_conversations(id) on delete cascade,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  sender_type text not null check (sender_type in ('employee','admin')),
  body text not null check (char_length(trim(body)) between 1 and 3000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists employee_admin_conversations_org_updated_idx
  on public.employee_admin_conversations(organization_id, updated_at desc);
create index if not exists employee_admin_messages_conversation_created_idx
  on public.employee_admin_messages(conversation_id, created_at);

alter table public.employee_admin_conversations enable row level security;
alter table public.employee_admin_messages enable row level security;

grant select, insert on public.employee_admin_conversations to authenticated;
grant select, insert on public.employee_admin_messages to authenticated;
grant update (read_at) on public.employee_admin_messages to authenticated;

drop policy if exists "employee_admin_conversations_read_participants" on public.employee_admin_conversations;
create policy "employee_admin_conversations_read_participants"
on public.employee_admin_conversations for select to authenticated
using (
  exists (
    select 1 from public.employees e
    where e.id = employee_admin_conversations.employee_id
      and e.organization_id = employee_admin_conversations.organization_id
      and e.auth_user_id = (select auth.uid())
  )
  or exists (
    select 1 from public.profiles p
    where p.organization_id = employee_admin_conversations.organization_id
      and p.id = (select auth.uid())
      and p.role in ('owner','admin','manager')
  )
);

drop policy if exists "employee_can_start_own_conversation" on public.employee_admin_conversations;
create policy "employee_can_start_own_conversation"
on public.employee_admin_conversations for insert to authenticated
with check (
  exists (
    select 1 from public.employees e
    where e.id = employee_admin_conversations.employee_id
      and e.organization_id = employee_admin_conversations.organization_id
      and e.auth_user_id = (select auth.uid()) and e.active = true
  )
);

drop policy if exists "employee_admin_messages_read_participants" on public.employee_admin_messages;
create policy "employee_admin_messages_read_participants"
on public.employee_admin_messages for select to authenticated
using (
  exists (
    select 1
    from public.employee_admin_conversations c
    join public.employees e on e.id = c.employee_id and e.organization_id = c.organization_id
    where c.id = employee_admin_messages.conversation_id
      and (
        e.auth_user_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid())
            and p.organization_id = c.organization_id
            and p.role in ('owner','admin','manager')
        )
      )
  )
);

drop policy if exists "participants_can_send_messages" on public.employee_admin_messages;
create policy "participants_can_send_messages"
on public.employee_admin_messages for insert to authenticated
with check (
  sender_user_id = (select auth.uid())
  and exists (
    select 1
    from public.employee_admin_conversations c
    join public.employees e on e.id = c.employee_id and e.organization_id = c.organization_id
    where c.id = employee_admin_messages.conversation_id
      and (
        (sender_type = 'employee' and e.auth_user_id = (select auth.uid()) and e.active = true)
        or
        (sender_type = 'admin' and exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid())
            and p.organization_id = c.organization_id
            and p.role in ('owner','admin','manager')
        ))
      )
  )
);

drop policy if exists "participants_mark_received_messages_read" on public.employee_admin_messages;
create policy "participants_mark_received_messages_read"
on public.employee_admin_messages for update to authenticated
using (
  sender_user_id <> (select auth.uid())
  and read_at is null
  and exists (
    select 1
    from public.employee_admin_conversations c
    join public.employees e on e.id = c.employee_id and e.organization_id = c.organization_id
    where c.id = employee_admin_messages.conversation_id
      and (
        e.auth_user_id = (select auth.uid())
        or exists (
          select 1 from public.profiles p
          where p.id = (select auth.uid())
            and p.organization_id = c.organization_id
            and p.role in ('owner','admin','manager')
        )
      )
  )
)
with check (
  sender_user_id <> (select auth.uid())
  and read_at is not null
);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'employee_admin_messages'
  ) then
    alter publication supabase_realtime add table public.employee_admin_messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'employee_admin_conversations'
  ) then
    alter publication supabase_realtime add table public.employee_admin_conversations;
  end if;
end $$;
