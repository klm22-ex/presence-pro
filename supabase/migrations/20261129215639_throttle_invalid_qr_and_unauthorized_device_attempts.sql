-- Throttle repeated invalid QR and unauthorized-device attempts per authenticated agent.
CREATE TABLE IF NOT EXISTS public.attendance_attempt_limits (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_type text NOT NULL CHECK (attempt_type IN ('invalid_qr_scan','unauthorized_device')),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,attempt_type)
);
ALTER TABLE public.attendance_attempt_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_attempt_limits FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.consume_attendance_attempt_limit(p_user_id uuid,p_attempt_type text,p_max_attempts integer DEFAULT 5)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','auth'
AS $function$
declare v_count integer;
begin
  if p_user_id is null then raise exception 'Utilisateur requis'; end if;
  if p_attempt_type not in ('invalid_qr_scan','unauthorized_device') then raise exception 'Type de tentative invalide'; end if;
  if p_max_attempts < 1 or p_max_attempts > 20 then raise exception 'Limite invalide'; end if;
  insert into public.attendance_attempt_limits(user_id,attempt_type,window_started_at,attempt_count,last_attempt_at)
  values(p_user_id,p_attempt_type,now(),1,now())
  on conflict(user_id,attempt_type) do update
    set window_started_at=case when public.attendance_attempt_limits.window_started_at<=now()-interval '10 minutes' then now() else public.attendance_attempt_limits.window_started_at end,
        attempt_count=case when public.attendance_attempt_limits.window_started_at<=now()-interval '10 minutes' then 1 else public.attendance_attempt_limits.attempt_count+1 end,
        last_attempt_at=now()
  returning attempt_count into v_count;
  return v_count;
end
$function$;
REVOKE ALL ON FUNCTION public.consume_attendance_attempt_limit(uuid,text,integer) FROM PUBLIC,anon,authenticated;
