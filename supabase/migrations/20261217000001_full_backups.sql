-- Full backups to Cloudflare R2 (admin only).
--
-- The site never runs the backup. An admin asks for one here; a worker on the
-- server host (deploy/backup/worker.sh, outside the app container, connected as
-- the database owner) claims the job, dumps, encrypts with a public key whose
-- private half only the owner keeps, uploads to R2, and records the result.
-- Clients can read the list (admins only) and call the two functions below:
-- nothing else, no insert/update/delete.
begin;

create table if not exists public.backup_jobs (
  id            uuid primary key default gen_random_uuid(),
  requested_by  uuid not null references public.profiles(id),
  status        text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  step          text not null default '',
  progress      int  not null default 0 check (progress between 0 and 100),
  size_bytes    bigint,
  object_key    text,
  sha256        text,
  error         text,
  request_ip    inet,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);
create index if not exists backup_jobs_created_idx on public.backup_jobs (created_at desc);
-- one job at a time, whoever asked
create unique index if not exists backup_jobs_one_active on public.backup_jobs ((true)) where status in ('queued', 'running');

alter table public.backup_jobs enable row level security;
revoke all on public.backup_jobs from public, anon, authenticated;
grant select on public.backup_jobs to authenticated;

create or replace function public.fn_is_active_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.status = 'active')
     and not coalesce(public.fn_is_switched(), false);
$$;
revoke all on function public.fn_is_active_admin() from public, anon;
grant execute on function public.fn_is_active_admin() to authenticated;

drop policy if exists backup_jobs_admin_read on public.backup_jobs;
create policy backup_jobs_admin_read on public.backup_jobs for select to authenticated
  using ((select public.fn_is_active_admin()));

-- Ask for a backup. The app checks the admin's password before calling this.
create or replace function public.fn_backup_request(p_ip text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_ip inet;
begin
  if not public.fn_is_active_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if exists (select 1 from public.backup_jobs where status in ('queued', 'running')) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  if (select count(*) from public.backup_jobs where created_at > now() - interval '24 hours') >= 6 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  begin v_ip := nullif(p_ip, '')::inet; exception when others then v_ip := null; end;
  insert into public.backup_jobs (requested_by, request_ip) values (auth.uid(), v_ip) returning id into v_id;
  insert into public.audit_logs (actor, action, entity, entity_id, ip_address)
    values (auth.uid(), 'backup.request', 'backup_jobs', v_id::text, v_ip);
  return jsonb_build_object('ok', true, 'id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'busy');
end $$;
revoke all on function public.fn_backup_request(text) from public, anon;
grant execute on function public.fn_backup_request(text) to authenticated;

-- Before a download link is made: admin, finished job, and a log line.
-- Returns the object key the link is signed for.
create or replace function public.fn_backup_download(p_id uuid, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_key text;
  v_ip inet;
begin
  if not public.fn_is_active_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select object_key into v_key from public.backup_jobs
   where id = p_id and status = 'done' and finished_at > now() - interval '89 days';
  if v_key is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  begin v_ip := nullif(p_ip, '')::inet; exception when others then v_ip := null; end;
  insert into public.audit_logs (actor, action, entity, entity_id, ip_address)
    values (auth.uid(), 'backup.download', 'backup_jobs', p_id::text, v_ip);
  return jsonb_build_object('ok', true, 'key', v_key);
end $$;
revoke all on function public.fn_backup_download(uuid, text) from public, anon;
grant execute on function public.fn_backup_download(uuid, text) to authenticated;

-- Worker side (database owner only; never granted to the API roles).
create or replace function public.fn_backup_claim() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  -- a job the worker lost (server restart) does not block the next one forever
  update public.backup_jobs set status = 'failed', error = 'stopped', finished_at = now()
   where status = 'running' and started_at < now() - interval '3 hours';
  update public.backup_jobs set status = 'running', started_at = now(), step = 'start', progress = 1
   where id = (select id from public.backup_jobs where status = 'queued' order by created_at limit 1 for update skip locked)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.fn_backup_finish(p_id uuid, p_ok boolean, p_size bigint, p_key text, p_sha text, p_error text)
returns void language plpgsql security definer set search_path = public as $$
declare
  j public.backup_jobs;
  a record;
  v_gb text;
begin
  update public.backup_jobs set
    status = case when p_ok then 'done' else 'failed' end,
    progress = case when p_ok then 100 else progress end,
    step = case when p_ok then 'done' else step end,
    size_bytes = p_size, object_key = p_key, sha256 = p_sha, error = left(p_error, 500), finished_at = now()
   where id = p_id and status = 'running'
  returning * into j;
  if j.id is null then return; end if;
  v_gb := to_char(coalesce(p_size, 0) / 1073741824.0, 'FM990.0');
  for a in select id from public.profiles where role = 'admin' and status = 'active' loop
    perform public.fn_notify(a.id, 'backup.finished', case when p_ok then jsonb_build_object(
      'ar', jsonb_build_object('title', 'اكتملت النسخة الاحتياطية', 'body', 'حُفظت نسخة كاملة مشفّرة على Cloudflare R2. الحجم: ' || v_gb || ' جيجا. التنزيل من صفحة النسخ الاحتياطي بعد إدخال كلمة المرور.'),
      'en', jsonb_build_object('title', 'Backup complete', 'body', 'A full encrypted backup is saved on Cloudflare R2. Size: ' || v_gb || ' GB. Download it from the backups page after entering your password.'),
      'link', '/admin/backups')
    else jsonb_build_object(
      'ar', jsonb_build_object('title', 'فشلت النسخة الاحتياطية', 'body', 'لم تكتمل النسخة الاحتياطية. افتح صفحة النسخ الاحتياطي لمعرفة السبب والمحاولة مرة أخرى.'),
      'en', jsonb_build_object('title', 'Backup failed', 'body', 'The backup did not finish. Open the backups page to see why and try again.'),
      'link', '/admin/backups')
    end);
  end loop;
end $$;

revoke all on function public.fn_backup_claim() from public, anon, authenticated, service_role;
revoke all on function public.fn_backup_finish(uuid, boolean, bigint, text, text, text) from public, anon, authenticated, service_role;

commit;
