-- FLEUR notifications. Safe to run again. Never drops or deletes tables or rows.
-- Everything is one transaction: if any check fails, nothing changes.
begin;
create table if not exists public.notification_outbox (id bigint generated always as identity);
create table if not exists public.notification_log (id bigint generated always as identity);

do $$
declare r record; bad text;
begin
  -- 1. Columns: add missing ones, then verify type, default and NOT NULL.
  for r in select * from (values
    ('notification_outbox','id','bigint','bigint generated always as identity',null,true),
    ('notification_outbox','order_id','bigint','bigint',null,true),
    ('notification_outbox','status','text','text',$d$'pending'$d$,true),
    ('notification_outbox','attempts','integer','int','0',true),
    ('notification_outbox','next_attempt_at','timestamp with time zone','timestamptz','now()',true),
    ('notification_outbox','locked_until','timestamp with time zone','timestamptz',null,false),
    ('notification_outbox','sent_at','timestamp with time zone','timestamptz',null,false),
    ('notification_outbox','last_error','text','text',null,false),
    ('notification_outbox','created_at','timestamp with time zone','timestamptz','now()',true),
    ('notification_log','id','bigint','bigint generated always as identity',null,true),
    ('notification_log','outbox_id','bigint','bigint',null,true),
    ('notification_log','attempt','integer','int',null,true),
    ('notification_log','ok','boolean','boolean',null,true),
    ('notification_log','error','text','text',null,false),
    ('notification_log','created_at','timestamp with time zone','timestamptz','now()',true)
  ) v(tbl, col, typ, ddl, def, nn) loop
    execute format('alter table public.%I add column if not exists %I %s %s', r.tbl, r.col, r.ddl,
                   case when r.def is null then '' else 'default ' || r.def end);
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tbl
                   and column_name = r.col and data_type = r.typ) then
      raise exception '%.% exists with a different type (expected %)', r.tbl, r.col, r.typ;
    end if;
    if r.def is not null then execute format('alter table public.%I alter column %I set default %s', r.tbl, r.col, r.def); end if;
    if r.nn then execute format('alter table public.%I alter column %I set not null', r.tbl, r.col); end if;
    if r.col = 'id' and not exists (select 1 from information_schema.columns where table_schema = 'public'
       and table_name = r.tbl and column_name = 'id' and (is_identity = 'YES' or column_default is not null)) then
      raise exception '%.id does not generate values by itself', r.tbl;
    end if;
  end loop;

  -- 2. An unexpected required column would make every new order fail.
  select string_agg(table_name || '.' || column_name, ', ') into bad from information_schema.columns
   where table_schema = 'public' and table_name in ('notification_outbox','notification_log')
     and column_name not in ('id','order_id','status','attempts','next_attempt_at','locked_until','sent_at','last_error','created_at','outbox_id','attempt','ok','error')
     and is_nullable = 'NO' and column_default is null and is_identity = 'NO';
  if bad is not null then raise exception 'Unexpected required columns: %', bad; end if;

  -- 3. Constraints: add the missing ones.
  for r in select * from (values
    ('notification_outbox','p','id','primary key (id)'),
    ('notification_outbox','u','order_id','unique (order_id)'),
    ('notification_outbox','f','order_id','foreign key (order_id) references public.orders(id) on delete cascade'),
    ('notification_log','p','id','primary key (id)'),
    ('notification_log','f','outbox_id','foreign key (outbox_id) references public.notification_outbox(id) on delete cascade')
  ) v(tbl, kind, col, ddl) loop
    if not exists (select 1 from pg_constraint c where c.conrelid = ('public.' || r.tbl)::regclass and c.contype = r.kind::"char"
        and c.conkey = array[(select attnum from pg_attribute where attrelid = c.conrelid and attname = r.col)]) then
      execute format('alter table public.%I add %s', r.tbl, r.ddl);
    end if;
  end loop;

  if not exists (select 1 from pg_constraint where conrelid = 'public.notification_outbox'::regclass and contype = 'c') then
    alter table public.notification_outbox add constraint notification_outbox_status_check
      check (status in ('pending','sending','sent','failed'));
  end if;
  select string_agg(conname || ': ' || pg_get_constraintdef(oid), '; ') into bad from pg_constraint
   where conrelid = 'public.notification_outbox'::regclass and contype = 'c'
     and not (conname = 'notification_outbox_status_check' and pg_get_constraintdef(oid) like all (array['%pending%','%sending%','%sent%','%failed%']));
  if bad is not null then raise exception 'Unexpected check constraint: %', bad; end if;

  -- 4. Row level security and admin-only read policies.
  alter table public.notification_outbox enable row level security;
  alter table public.notification_log enable row level security;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notification_outbox' and policyname = 'admin_read_outbox') then
    create policy admin_read_outbox on public.notification_outbox for select using ((select public.is_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notification_log' and policyname = 'admin_read_log') then
    create policy admin_read_log on public.notification_log for select using ((select public.is_admin()));
  end if;
  select string_agg(tablename || '.' || policyname, ', ') into bad from pg_policies
   where schemaname = 'public' and tablename in ('notification_outbox','notification_log')
     and not (policyname in ('admin_read_outbox','admin_read_log') and cmd = 'SELECT' and coalesce(qual,'') like '%is_admin%');
  if bad is not null then raise exception 'Unexpected policy, review it first: %', bad; end if;
end $$;

-- 5. Indexes, functions, trigger and permissions.
create index if not exists notification_outbox_next_attempt_at_idx on public.notification_outbox (next_attempt_at) where status in ('pending','sending');
create index if not exists notification_log_outbox_id_idx on public.notification_log (outbox_id);

create or replace function enqueue_order_notification() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notification_outbox (order_id) values (new.order_id) on conflict (order_id) do nothing;
  return new;
end $$;
create or replace trigger order_notification after insert on order_events
  for each row when (new.status = 'pending') execute function enqueue_order_notification();

create or replace function claim_notifications(p_limit int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  update public.notification_outbox set status = 'failed' where status = 'sending' and locked_until < now() and attempts >= 10;
  with c as (select id from public.notification_outbox
      where attempts < 10 and ((status = 'pending' and next_attempt_at <= now()) or (status = 'sending' and locked_until < now()))
      order by next_attempt_at limit p_limit for update skip locked),
  u as (update public.notification_outbox n set status = 'sending', attempts = n.attempts + 1,
      locked_until = now() + interval '2 minutes' from c where n.id = c.id returning n.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'attempt', u.attempts, 'order', to_jsonb(o) - 'tracking_token' - 'user_id',
      'items', (select jsonb_agg(to_jsonb(i) order by i.product_id) from public.order_items i where i.order_id = o.id))), '[]')
    into result from u join public.orders o on o.id = u.order_id;
  return result;
end $$;

create or replace function finish_notification(p_id bigint, p_attempt int, p_ok boolean, p_error text, p_retry_after int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notification_outbox set
    status = case when p_ok then 'sent' when attempts >= 10 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end, last_error = p_error, locked_until = null,
    next_attempt_at = now() + make_interval(secs => greatest(coalesce(p_retry_after, 0), least(60 * (2 ^ attempts), 21600)))
  where id = p_id and attempts = p_attempt and status = 'sending';
  if found then insert into public.notification_log (outbox_id, attempt, ok, error) values (p_id, p_attempt, p_ok, p_error); end if;
end $$;

revoke execute on function claim_notifications(int), finish_notification(bigint,int,boolean,text,int) from public, anon, authenticated;
grant execute on function claim_notifications(int), finish_notification(bigint,int,boolean,text,int) to service_role;
commit;

-- Result: one row per status, plus the trigger check.
select 'trigger installed' as item, count(*)::text as value from pg_trigger where tgname = 'order_notification'
union all select 'outbox ' || status, count(*)::text from public.notification_outbox group by status
union all select 'orders without a queue entry', count(*)::text from public.orders o
  where not exists (select 1 from public.notification_outbox n where n.order_id = o.id);
-- Retry failed ones by hand:
-- update public.notification_outbox set status='pending', attempts=0, next_attempt_at=now() where status='failed';
