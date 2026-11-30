create or replace function public.get_daily_company_qr(p_organization_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions', 'auth'
as $function$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_date date := (v_now at time zone 'Africa/Kinshasa')::date;
  v_day_end timestamptz := ((v_date + 1)::timestamp at time zone 'Africa/Kinshasa');
  v_token text;
  v_exp timestamptz;
begin
  if v_user is null then raise exception 'Connexion requise'; end if;
  if not exists (
    select 1 from public.profiles
    where id=v_user and organization_id=p_organization_id
      and role in ('owner','admin')
  ) then
    raise exception 'Accès administrateur requis';
  end if;

  select token_value,expires_at into v_token,v_exp
  from public.daily_qr_tokens
  where organization_id=p_organization_id and valid_for=v_date
  for update;

  if not found then
    v_token := encode(gen_random_bytes(32),'hex');
    v_exp := least(v_now + interval '60 seconds',v_day_end);
    insert into public.daily_qr_tokens(organization_id,token_value,valid_for,expires_at,created_by)
    values(p_organization_id,v_token,v_date,v_exp,v_user)
    on conflict(organization_id,valid_for) do nothing;

    select token_value,expires_at into v_token,v_exp
    from public.daily_qr_tokens
    where organization_id=p_organization_id and valid_for=v_date
    for update;
  end if;

  if v_exp is null or v_exp <= v_now then
    v_token := encode(gen_random_bytes(32),'hex');
    v_exp := least(v_now + interval '60 seconds',v_day_end);
    update public.daily_qr_tokens
      set token_value=v_token, expires_at=v_exp, created_by=v_user
    where organization_id=p_organization_id and valid_for=v_date;
  end if;

  return jsonb_build_object('token',v_token,'organization_id',p_organization_id,
    'valid_for',v_date,'expires_at',v_exp,'rotation_seconds',60);
end;
$function$;

revoke all on function public.get_daily_company_qr(uuid) from public, anon;
grant execute on function public.get_daily_company_qr(uuid) to authenticated;