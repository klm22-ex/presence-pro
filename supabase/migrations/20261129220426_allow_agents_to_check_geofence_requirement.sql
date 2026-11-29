create or replace function public.get_my_geofence_requirement(p_organization_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public','auth'
as $function$
declare
  v_enabled boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise';
  end if;

  if not exists (
    select 1 from public.employees e
    where e.auth_user_id = auth.uid()
      and e.organization_id = p_organization_id
      and e.active = true
  ) then
    raise exception 'Accès refusé';
  end if;

  select coalesce(s.geofence_enabled,false)
    into v_enabled
  from public.organization_settings s
  where s.organization_id = p_organization_id;

  return coalesce(v_enabled,false);
end;
$function$;

revoke all on function public.get_my_geofence_requirement(uuid) from public, anon;
grant execute on function public.get_my_geofence_requirement(uuid) to authenticated;
