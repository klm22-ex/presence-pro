
-- PrésencePro: employee contracts and dashboard alerts.
-- Idempotent so it can safely reconcile the already-provisioned live project
-- while also supporting clean deployments from migration history.

create table if not exists public.employee_contracts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  contract_type text not null check (contract_type in ('CDI','CDD','Stage','Consultance','Autre')),
  start_date date not null,
  end_date date,
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint employee_contracts_dates_valid check (end_date is null or end_date >= start_date),
  constraint employee_contracts_end_required check (
    (contract_type = 'CDI' and end_date is null)
    or (contract_type <> 'CDI' and end_date is not null)
  ),
  constraint employee_contracts_notes_length check (notes is null or char_length(notes) <= 1000)
);

create index if not exists employee_contracts_org_employee_dates_idx
  on public.employee_contracts (organization_id, employee_id, start_date desc);
create index if not exists employee_contracts_org_end_date_idx
  on public.employee_contracts (organization_id, end_date) where end_date is not null;
create index if not exists employee_contracts_employee_id_idx
  on public.employee_contracts (employee_id);
create index if not exists employee_contracts_created_by_idx
  on public.employee_contracts (created_by);

alter table public.employee_contracts enable row level security;
revoke all on table public.employee_contracts from anon, authenticated;
grant select on table public.employee_contracts to authenticated;
drop policy if exists employee_contracts_read_scoped on public.employee_contracts;
create policy employee_contracts_read_scoped
  on public.employee_contracts for select to authenticated
  using (
    organization_id = (select public.current_organization_id())
    and (select public.current_user_role()) in ('owner','admin','manager','viewer')
  );

create or replace function public.admin_add_employee_contract(
  p_employee_id uuid,
  p_contract_type text,
  p_start_date date,
  p_end_date date default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_org uuid;
  v_active boolean;
  v_hire_date date;
  v_contract_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentification requise'; end if;
  if coalesce(public.current_user_role(),'') not in ('owner','admin','manager') then
    raise exception 'Permission insuffisante';
  end if;
  if p_contract_type is null or p_contract_type not in ('CDI','CDD','Stage','Consultance','Autre') then
    raise exception 'Type de contrat invalide';
  end if;
  if p_start_date is null then raise exception 'Date de début invalide'; end if;
  if (p_contract_type = 'CDI' and p_end_date is not null)
     or (p_contract_type <> 'CDI' and (p_end_date is null or p_end_date < p_start_date)) then
    raise exception 'Dates de contrat invalides';
  end if;
  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'Les notes ne peuvent pas dépasser 1000 caractères';
  end if;

  select organization_id, active, hire_date
    into v_org, v_active, v_hire_date
    from public.employees
    where id = p_employee_id
    for update;
  if not found then raise exception 'Employé introuvable'; end if;
  if v_org is distinct from public.current_organization_id() then
    raise exception 'Employé hors de votre organisation';
  end if;
  if not v_active then raise exception 'Impossible d’ajouter un contrat à un employé inactif'; end if;
  if v_hire_date is not null and p_start_date < v_hire_date then
    raise exception 'Le contrat ne peut pas commencer avant la date d’entrée actuelle';
  end if;

  if exists (
    select 1 from public.employee_contracts c
    where c.employee_id = p_employee_id
      and daterange(c.start_date, coalesce(c.end_date + 1, 'infinity'::date), '[)')
          && daterange(p_start_date, coalesce(p_end_date + 1, 'infinity'::date), '[)')
  ) then
    raise exception 'Ce contrat chevauche une période déjà enregistrée';
  end if;

  insert into public.employee_contracts
    (organization_id, employee_id, contract_type, start_date, end_date, notes, created_by)
  values
    (v_org, p_employee_id, p_contract_type, p_start_date, p_end_date, nullif(btrim(p_notes), ''), auth.uid())
  returning id into v_contract_id;
  return v_contract_id;
end;
$function$;

create or replace function public.admin_get_contract_alerts()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_org uuid;
  v_today date := (now() at time zone 'Africa/Kinshasa')::date;
  v_horizon date;
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Authentification requise'; end if;
  if coalesce(public.current_user_role(),'') not in ('owner','admin','manager','viewer') then
    raise exception 'Permission insuffisante';
  end if;
  v_org := public.current_organization_id();
  if v_org is null then raise exception 'Organisation introuvable'; end if;
  v_horizon := v_today + 30;

  with latest_started as (
    select distinct on (c.employee_id)
      c.employee_id, c.contract_type, c.start_date, c.end_date, e.full_name
    from public.employee_contracts c
    join public.employees e on e.id = c.employee_id
    where c.organization_id = v_org
      and e.organization_id = v_org
      and e.active = true
      and c.start_date <= v_today
    order by c.employee_id, c.start_date desc, c.created_at desc
  ),
  relevant as (
    select l.*
    from latest_started l
    where not exists (
      select 1
      from public.employee_contracts next_c
      where next_c.employee_id = l.employee_id
        and next_c.organization_id = v_org
        and next_c.start_date > l.start_date
        and l.end_date is not null
        and next_c.start_date <= l.end_date + 1
    )
  ),
  expiring as (
    select * from relevant
    where end_date between v_today and v_horizon
    order by end_date asc, full_name asc
  )
  select jsonb_build_object(
    'expired_count', (select count(*) from relevant where end_date < v_today),
    'expiring_count', (select count(*) from expiring),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'employee_id', employee_id,
        'employee_name', full_name,
        'contract_type', contract_type,
        'end_date', end_date
      ) order by end_date asc, full_name asc)
      from (select * from expiring limit 10) shown
    ), '[]'::jsonb),
    'as_of', v_today,
    'horizon', v_horizon
  ) into v_result;

  return v_result;
end;
$function$;

revoke all on function public.admin_add_employee_contract(uuid,text,date,date,text) from public, anon;
grant execute on function public.admin_add_employee_contract(uuid,text,date,date,text) to authenticated;
revoke all on function public.admin_get_contract_alerts() from public, anon;
grant execute on function public.admin_get_contract_alerts() to authenticated;
