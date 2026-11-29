-- Correct event type used for unauthorized-device security events and enforce per-user throttling.
CREATE OR REPLACE FUNCTION public.record_my_attendance_with_qr(p_organization_id uuid, p_token text, p_device_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'auth'
AS $function$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := now();
  v_date date := (now() at time zone 'Africa/Kinshasa')::date;
  v_emp public.employees%rowtype;
  v_att public.attendance%rowtype;
  v_attempt_count integer;
begin
  if v_user is null then raise exception 'Connexion requise'; end if;
  select * into v_emp from public.employees where auth_user_id=v_user and organization_id=p_organization_id and active=true limit 1;
  if v_emp.id is null then raise exception 'Aucun profil employé actif associé à cette entreprise'; end if;

  if p_token is null or length(p_token)<32 or not exists (
    select 1 from public.daily_qr_tokens q where q.organization_id=p_organization_id and q.valid_for=v_date and q.expires_at>v_now and q.token_value=p_token
  ) then
    v_attempt_count := public.consume_attendance_attempt_limit(v_user,'invalid_qr_scan',5);
    if v_attempt_count > 5 then
      if v_attempt_count = 6 then
        insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
        values(p_organization_id,v_emp.id,v_user,'invalid_qr_scan','high',
          'Limite de tentatives QR invalides atteinte : accès au pointage temporairement limité.',
          jsonb_build_object('date',v_date,'attempt_count',v_attempt_count,'window_minutes',10,'rate_limited',true));
      end if;
      return jsonb_build_object('action','blocked','reason','rate_limited',
        'message','Trop de tentatives avec un QR invalide. Attendez 10 minutes avant de réessayer.');
    end if;
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'invalid_qr_scan','warning',
      'Tentative de pointage avec un QR invalide ou expiré.',
      jsonb_build_object('date',v_date,'attempt_count',v_attempt_count));
    return jsonb_build_object('action','blocked','reason','invalid_qr',
      'message','QR expiré ou invalide. Scannez le QR du jour affiché à l’entreprise.');
  end if;

  if p_device_id is null or not exists (
    select 1 from public.employee_devices d where d.device_id=p_device_id and d.status='active'
      and d.organization_id=p_organization_id and d.employee_id=v_emp.id
  ) then
    v_attempt_count := public.consume_attendance_attempt_limit(v_user,'unauthorized_device',5);
    if v_attempt_count > 5 then
      if v_attempt_count = 6 then
        insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
        values(p_organization_id,v_emp.id,v_user,'unauthorized_device_scan','high',
          'Limite de tentatives depuis un appareil non autorisé atteinte.',
          jsonb_build_object('date',v_date,'attempt_count',v_attempt_count,'window_minutes',10,'rate_limited',true));
      end if;
      return jsonb_build_object('action','blocked','reason','rate_limited',
        'message','Trop de tentatives depuis un appareil non autorisé. Attendez 10 minutes ou contactez votre administrateur.');
    end if;
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'unauthorized_device_scan','high',
      'Tentative de pointage depuis un appareil non autorisé.',
      jsonb_build_object('date',v_date,'attempt_count',v_attempt_count));
    return jsonb_build_object('action','blocked','reason','unauthorized_device',
      'message','Cet appareil n’est pas autorisé. Demandez l’approbation de votre administrateur.');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_emp.id::text,0));
  if not exists (
    select 1 from public.employee_devices d where d.device_id=p_device_id and d.status='active'
      and d.organization_id=p_organization_id and d.employee_id=v_emp.id
  ) then
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'unauthorized_device_scan','high',
      'Appareil révoqué avant la validation du pointage.',jsonb_build_object('date',v_date));
    return jsonb_build_object('action','blocked','reason','unauthorized_device',
      'message','Cet appareil vient d’être révoqué. Actualisez la page et demandez une nouvelle autorisation si nécessaire.');
  end if;

  update public.employee_devices set last_seen_at=v_now
  where device_id=p_device_id and employee_id=v_emp.id and status='active';
  select * into v_att from public.attendance where employee_id=v_emp.id and attendance_date=v_date;
  if v_att.id is null then
    insert into public.attendance(organization_id,employee_id,attendance_date,arrival_at,source)
    values(p_organization_id,v_emp.id,v_date,v_now,'qr')
    on conflict(employee_id,attendance_date) do nothing returning * into v_att;
    if v_att.id is not null then
      insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
      values(p_organization_id,v_emp.id,v_user,'attendance_arrival','info','Pointage d’arrivée enregistré.',
        jsonb_build_object('date',v_date,'attendance_id',v_att.id));
      return jsonb_build_object('action','arrival','employee_name',v_emp.full_name,
        'attendance_date',v_date,'arrival_at',v_att.arrival_at,'departure_at',v_att.departure_at);
    end if;
    select * into v_att from public.attendance where employee_id=v_emp.id and attendance_date=v_date;
  end if;
  if v_att.arrival_at is not null and v_att.departure_at is null then
    if v_att.arrival_at > v_now - interval '60 seconds' then
      insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
      values(p_organization_id,v_emp.id,v_user,'repeat_scan_blocked','warning',
        'Scan répété trop rapidement après l’arrivée : départ non enregistré.',
        jsonb_build_object('date',v_date,'attendance_id',v_att.id,'minimum_gap_seconds',60));
      return jsonb_build_object('action','blocked','reason','duplicate_scan_too_soon',
        'message','Scan trop rapproché de l’arrivée. Attendez au moins 60 secondes avant d’enregistrer le départ.');
    end if;
    update public.attendance set departure_at=v_now where id=v_att.id returning * into v_att;
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'attendance_departure','info','Pointage de départ enregistré.',
      jsonb_build_object('date',v_date,'attendance_id',v_att.id));
    return jsonb_build_object('action','departure','employee_name',v_emp.full_name,
      'attendance_date',v_date,'arrival_at',v_att.arrival_at,'departure_at',v_att.departure_at);
  end if;
  insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
  values(p_organization_id,v_emp.id,v_user,'repeat_scan_blocked','warning',
    'Tentative de pointage supplémentaire bloquée : arrivée et départ déjà enregistrés.',
    jsonb_build_object('date',v_date,'attendance_id',v_att.id));
  return jsonb_build_object('action','blocked','reason','already_completed',
    'message','Arrivée et départ déjà enregistrés pour aujourd’hui.');
end
$function$
;
REVOKE ALL ON FUNCTION public.record_my_attendance_with_qr(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_my_attendance_with_qr(uuid,text,text) TO authenticated;
