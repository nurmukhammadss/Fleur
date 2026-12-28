-- Run once in the Supabase SQL editor. Safe to run again. At most 3 orders per phone per hour.
create or replace function public.limit_orders() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.phone));
  if (select count(*) from public.orders where phone = new.phone and created_at > now() - interval '1 hour') >= 3
  then raise exception 'too_many_orders'; end if;
  return new;
end $$;
create or replace trigger orders_limit before insert on public.orders for each row execute function public.limit_orders();
