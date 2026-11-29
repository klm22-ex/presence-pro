-- Serialize device approvals per employee and block accidental rapid double scans.
CREATE OR REPLACE FUNCTION public.admin_review_employee_device(p_employee_id uuid,p_device_id text,p_approve boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','auth'
AS $function$
declare v_org uuid; v_pending public.employee_devices%rowtype; v_revoked_count integer := 0;
begin
  if auth.uid() is null or coalesce(public.current_user_role(),'') not in ('owner','admin') then raise exception 'Droits administrateur requis'; end if;
  v_org := public.current_organization_id();
  perform 1 from public.employees where id=p_employee_id and organization_id=v_org for update;
  if not found then raise exception 'Employé introuvable dans cette organisation'; end if;
  select * into v_pending from public.employee_devices where employee_id=p_employee_id and device_id=p_device_id and organization_id=v_org and status='pending' for update;
  if not found then raise exception 'Demande d’appareil introuvable'; end if;
  if p_approve then
    update public.employee_devices set status='revoked',reviewed_at=now(),reviewed_by=auth.uid() where employee_id=p_employee_id and organization_id=v_org and status='active';
    get diagnostics v_revoked_count = row_count;
    update public.employee_devices set status='active',reviewed_at=now(),reviewed_by=auth.uid(),last_seen_at=now() where id=v_pending.id;
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(v_org,p_employee_id,auth.uid(),'device_approved','info','Nouvel appareil autorisé par un administrateur.',jsonb_build_object('device_label',v_pending.device_label,'previous_devices_revoked',v_revoked_count));
  else
    update public.employee_devices set status='rejected',reviewed_at=now(),reviewed_by=auth.uid() where id=v_pending.id;
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(v_org,p_employee_id,auth.uid(),'device_rejected','warning','Demande de changement d’appareil refusée.',jsonb_build_object('device_label',v_pending.device_label));
  end if;
  return jsonb_build_object('status',case when p_approve then 'active' else 'rejected' end);
end
$function$;
REVOKE ALL ON FUNCTION public.admin_review_employee_device(uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_review_employee_device(uuid,text,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_my_attendance_with_qr(p_organization_id uuid,p_token text,p_device_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','auth'
AS $function$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := now();
  v_date date := (now() at time zone 'Africa/Kinshasa')::date;
  v_emp public.employees%rowtype;
  v_att public.attendance%rowtype;
begin
  if v_user is null then raise exception 'Connexion requise'; end if;
  select * into v_emp from public.employees where auth_user_id=v_user and organization_id=p_organization_id and active=true limit 1;
  if v_emp.id is null then raise exception 'Aucun profil employé actif associé à cette entreprise'; end if;
  if p_token is null or length(p_token)<32 or not exists (
    select 1 from public.daily_qr_tokens q where q.organization_id=p_organization_id and q.valid_for=v_date and q.expires_at>v_now and q.token_value=p_token
  ) then
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'invalid_qr_scan','warning','Tentative de pointage avec un QR invalide ou expiré.',jsonb_build_object('date',v_date));
    return jsonb_build_object('action','blocked','reason','invalid_qr','message','QR expiré ou invalide. Scannez le QR du jour affiché à l’entreprise.');
  end if;
  if p_device_id is null or not exists (
    select 1 from public.employee_devices d where d.device_id=p_device_id and d.status='active' and d.organization_id=p_organization_id and d.employee_id=v_emp.id
  ) then
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'unauthorized_device','high','Tentative de pointage depuis un appareil non autorisé.',jsonb_build_object('date',v_date));
    return jsonb_build_object('action','blocked','reason','unauthorized_device','message','Cet appareil n’est pas autorisé. Demandez l’approbation de votre administrateur.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_emp.id::text || ':' || v_date::text,0));
  update public.employee_devices set last_seen_at=v_now where device_id=p_device_id and employee_id=v_emp.id and status='active';
  select * into v_att from public.attendance where employee_id=v_emp.id and attendance_date=v_date;
  if v_att.id is null then
    insert into public.attendance(organization_id,employee_id,attendance_date,arrival_at,source)
    values(p_organization_id,v_emp.id,v_date,v_now,'qr') on conflict(employee_id,attendance_date) do nothing returning * into v_att;
    if v_att.id is not null then
      insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
      values(p_organization_id,v_emp.id,v_user,'attendance_arrival','info','Pointage d’arrivée enregistré.',jsonb_build_object('date',v_date,'attendance_id',v_att.id));
      return jsonb_build_object('action','arrival','employee_name',v_emp.full_name,'attendance_date',v_date,'arrival_at',v_att.arrival_at,'departure_at',v_att.departure_at);
    end if;
    select * into v_att from public.attendance where employee_id=v_emp.id and attendance_date=v_date;
  end if;
  if v_att.arrival_at is not null and v_att.departure_at is null then
    if v_att.arrival_at > v_now - interval '60 seconds' then
      insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
      values(p_organization_id,v_emp.id,v_user,'repeat_scan_blocked','warning','Scan répété trop rapidement après l’arrivée : départ non enregistré.',jsonb_build_object('date',v_date,'attendance_id',v_att.id,'minimum_gap_seconds',60));
      return jsonb_build_object('action','blocked','reason','duplicate_scan_too_soon','message','Scan trop rapproché de l’arrivée. Attendez au moins 60 secondes avant d’enregistrer le départ.');
    end if;
    update public.attendance set departure_at=v_now where id=v_att.id returning * into v_att;
    insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
    values(p_organization_id,v_emp.id,v_user,'attendance_departure','info','Pointage de départ enregistré.',jsonb_build_object('date',v_date,'attendance_id',v_att.id));
    return jsonb_build_object('action','departure','employee_name',v_emp.full_name,'attendance_date',v_date,'arrival_at',v_att.arrival_at,'departure_at',v_att.departure_at);
  end if;
  insert into public.security_events(organization_id,employee_id,actor_user_id,event_type,severity,message,metadata)
  values(p_organization_id,v_emp.id,v_user,'repeat_scan_blocked','warning','Tentative de pointage supplémentaire bloquée : arrivée et départ déjà enregistrés.',jsonb_build_object('date',v_date,'attendance_id',v_att.id));
  return jsonb_build_object('action','blocked','reason','already_completed','message','Arrivée et départ déjà enregistrés pour aujourd’hui.');
end
$function$;
REVOKE ALL ON FUNCTION public.record_my_attendance_with_qr(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_my_attendance_with_qr(uuid,text,text) TO authenticated;
