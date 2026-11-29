-- Share the employee lock with device registration to serialize approval and re-request flows.
CREATE OR REPLACE FUNCTION public.admin_review_employee_device(p_employee_id uuid,p_device_id text,p_approve boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','auth'
AS $function$
declare v_org uuid; v_pending public.employee_devices%rowtype; v_revoked_count integer := 0;
begin
  if auth.uid() is null or coalesce(public.current_user_role(),'') not in ('owner','admin') then raise exception 'Droits administrateur requis'; end if;
  v_org := public.current_organization_id();
  -- Use the same per-employee advisory lock as request_my_employee_device.
  perform pg_advisory_xact_lock(hashtextextended(p_employee_id::text,0));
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
