-- ================= كواليس — إدارة (سوبر أدمن) =================
create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  name text,
  pass_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_sessions (
  token text primary key,
  admin_id uuid not null references public.admin_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  expires_at timestamptz not null
);

create table if not exists public.admin_audit (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  admin_id uuid,
  admin_name text,
  action text not null,
  restaurant_id text,
  details jsonb
);

create table if not exists public.app_settings (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

alter table public.shops add column if not exists custom_domain text;

alter table public.admin_users enable row level security;
alter table public.admin_sessions enable row level security;
alter table public.admin_audit enable row level security;
alter table public.app_settings enable row level security;
revoke all on public.admin_users from anon, authenticated;
revoke all on public.admin_sessions from anon, authenticated;
revoke all on public.admin_audit from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;

-- ---------- جلسة السوبر أدمن ----------
create or replace function public._admin_row(p_token text)
returns public.admin_users
language plpgsql security definer set search_path = public
as $$
declare a public.admin_users;
begin
  select u.* into a
  from public.admin_sessions s join public.admin_users u on u.id = s.admin_id
  where s.token = p_token and s.expires_at > now() and u.active
  limit 1;
  if a.id is null then
    raise exception 'ADMINSESSION الجلسة انتهت — ادخل تاني' using errcode = '28000';
  end if;
  update public.admin_sessions set last_seen_at = now() where token = p_token;
  return a;
end $$;

create or replace function public.admin_setup(p_pass text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from public.admin_users;
  if n > 0 then raise exception 'SETUPDONE الإعداد خلص — ادخل بالباسورد'; end if;
  if length(coalesce(p_pass,'')) < 8 then raise exception 'PASSSHORT الباسورد 8 حروف على الأقل'; end if;
  insert into public.admin_users(username, name, pass_hash) values ('zizo', 'زيزو', crypt(p_pass, gen_salt('bf')));
  insert into public.admin_audit(admin_name, action) values ('زيزو', 'setup');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_need_setup()
returns boolean language sql security definer set search_path = public as $$
  select not exists (select 1 from public.admin_users);
$$;

create or replace function public.admin_login(p_username text, p_pass text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users; t text; un text := lower(btrim(coalesce(p_username,'')));
begin
  perform public._rl_check('admin_login', coalesce(un,'-'), 8, 15);
  select * into a from public.admin_users where lower(username) = un and active limit 1;
  if a.id is null or a.pass_hash is null or crypt(coalesce(p_pass,''), a.pass_hash) <> a.pass_hash then
    raise exception 'BADLOGIN اسم المستخدم أو الباسورد غلط' using errcode = '28P01';
  end if;
  perform public._rl_clear('admin_login', coalesce(un,'-'));
  t := encode(gen_random_bytes(24), 'hex');
  insert into public.admin_sessions(token, admin_id, created_at, last_seen_at, expires_at)
  values (t, a.id, now(), now(), now() + interval '30 days');
  insert into public.admin_audit(admin_id, admin_name, action) values (a.id, a.name, 'login');
  return jsonb_build_object('token', t, 'username', a.username, 'name', coalesce(a.name, a.username));
end $$;

create or replace function public.admin_me(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users;
begin
  a := public._admin_row(p_token);
  return jsonb_build_object('id', a.id, 'username', a.username, 'name', coalesce(a.name, a.username));
end $$;

create or replace function public.admin_logout(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  delete from public.admin_sessions where token = p_token;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- المحلات ----------
create or replace function public.admin_shops(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users;
begin
  a := public._admin_row(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'restaurant_id', s.restaurant_id,
      'name', s.name,
      'phone', s.phone,
      'active', s.active,
      'subscription_until', s.subscription_until,
      'custom_domain', s.custom_domain,
      'created_at', s.created_at,
      'orders', (select count(*) from public.orders o where o.restaurant_id = s.restaurant_id),
      'last_order', (select max(o.created_at) from public.orders o where o.restaurant_id = s.restaurant_id),
      'items', coalesce((select jsonb_array_length(m.menu->'items') from public.restaurant_menus m where m.restaurant_id = s.restaurant_id), 0)
    ) order by s.created_at)
    from public.shops s), '[]'::jsonb);
end $$;

create or replace function public.admin_stats(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users; out jsonb;
begin
  a := public._admin_row(p_token);
  select jsonb_build_object(
    'shops', (select count(*) from public.shops),
    'active_shops', (select count(*) from public.shops where active),
    'orders', (select count(*) from public.orders),
    'revenue', (select coalesce(sum(total),0) from public.orders where status <> 'cancelled'),
    'customers', (select count(*) from public.customers),
    'top_shop', coalesce((
      select s.name from public.shops s
      order by (select count(*) from public.orders o where o.restaurant_id = s.restaurant_id) desc
      limit 1), '—')
  ) into out;
  return out;
end $$;

create or replace function public.admin_shop_create(p_token text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.admin_users;
  rid text := lower(btrim(coalesce(p_payload->>'slug','')));
  nm text := btrim(coalesce(p_payload->>'name',''));
  ph text := btrim(coalesce(p_payload->>'phone',''));
  ad text := btrim(coalesce(p_payload->>'address',''));
  dom text := lower(btrim(coalesce(p_payload->>'custom_domain','')));
  hrs jsonb := coalesce(p_payload->'hours','[]'::jsonb);
  sub timestamptz := nullif(btrim(coalesce(p_payload->>'subscription_until','')),'')::timestamptz;
  code text;
begin
  a := public._admin_row(p_token);
  if nm = '' then raise exception 'NAME اسم المحل مطلوب'; end if;
  if rid = '' or rid !~ '^[a-z0-9][a-z0-9-]{1,30}$' then
    raise exception 'SLUG اللينك لازم حروف إنجليزي صغيرة وأرقام وشرطة';
  end if;
  if exists (select 1 from public.shops where restaurant_id = rid) then
    raise exception 'EXISTS اللينك ده مستخدم';
  end if;
  if dom <> '' and exists (select 1 from public.shops where lower(custom_domain) = dom) then
    raise exception 'DOMAIN الدومين ده مربوط بمحل تاني';
  end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.shops(restaurant_id, name, phone, active, access_code_hash, custom_domain, subscription_until, created_at)
  values (rid, nm, ph, true, crypt(code, gen_salt('bf')), nullif(dom,''), sub, now());
  insert into public.restaurant_menus(restaurant_id, menu, version)
  values (rid, jsonb_build_object(
    'shop', jsonb_build_object('name', nm, 'phone', ph, 'address', ad, 'hours', hrs,
      'closed', false, 'open24', false, 'showDeliveryFee', true),
    'items','[]'::jsonb, 'categories','[]'::jsonb, 'zones','[]'::jsonb,
    'addons','[]'::jsonb, 'offers','[]'::jsonb, 'texts','{}'::jsonb, 'photos','{}'::jsonb), 1);
  insert into public.admin_audit(admin_id, admin_name, action, restaurant_id, details)
  values (a.id, a.name, 'shop_create', rid, jsonb_build_object('name', nm, 'domain', dom));
  return jsonb_build_object('restaurant_id', rid, 'access_code', code, 'name', nm, 'custom_domain', nullif(dom,''));
end $$;

create or replace function public.admin_shop_update(p_token text, p_restaurant text, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users; s public.shops; dom text;
begin
  a := public._admin_row(p_token);
  select * into s from public.shops where restaurant_id = p_restaurant;
  if s.restaurant_id is null then raise exception 'NOTFOUND المحل مش موجود'; end if;

  dom := lower(btrim(coalesce(p_patch->>'custom_domain', s.custom_domain, '')));
  if dom <> '' and exists (select 1 from public.shops where lower(custom_domain) = dom and restaurant_id <> p_restaurant) then
    raise exception 'DOMAIN الدومين ده مربوط بمحل تاني';
  end if;

  update public.shops set
    name = coalesce(nullif(btrim(coalesce(p_patch->>'name','')), ''), name),
    phone = coalesce(nullif(btrim(coalesce(p_patch->>'phone','')), ''), phone),
    custom_domain = nullif(dom, ''),
    active = coalesce((p_patch->>'active')::boolean, active),
    subscription_until = case when p_patch ? 'subscription_until'
      then nullif(btrim(coalesce(p_patch->>'subscription_until','')), '')::timestamptz
      else subscription_until end
  where restaurant_id = p_restaurant;

  if p_patch ? 'shop' then
    update public.restaurant_menus
    set menu = jsonb_set(menu, '{shop}', coalesce(menu->'shop','{}'::jsonb) || (p_patch->'shop'), true)
    where restaurant_id = p_restaurant;
  end if;

  insert into public.admin_audit(admin_id, admin_name, action, restaurant_id, details)
  values (a.id, a.name, 'shop_update', p_restaurant, p_patch);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_impersonate(p_token text, p_restaurant text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users; t text;
begin
  a := public._admin_row(p_token);
  if not exists (select 1 from public.shops where restaurant_id = p_restaurant) then
    raise exception 'NOTFOUND المحل مش موجود';
  end if;
  t := encode(gen_random_bytes(24), 'hex');
  insert into public.shop_sessions(token, restaurant_id, created_at, last_seen_at, expires_at, role, who)
  values (t, p_restaurant, now(), now(), now() + interval '2 hours', 'manager', 'كواليس — إدارة');
  insert into public.admin_audit(admin_id, admin_name, action, restaurant_id)
  values (a.id, a.name, 'impersonate', p_restaurant);
  return jsonb_build_object('token', t, 'restaurant_id', p_restaurant, 'expires_in_minutes', 120);
end $$;

create or replace function public.admin_audit_list(p_token text, p_limit int default 100)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users;
begin
  a := public._admin_row(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object('at', x.at, 'admin', x.admin_name, 'action', x.action,
      'restaurant_id', x.restaurant_id, 'details', x.details) order by x.at desc)
    from (select * from public.admin_audit order by at desc limit greatest(1, least(coalesce(p_limit,100), 500))) x), '[]'::jsonb);
end $$;

-- ---------- الدومين الرئيسي ----------
create or replace function public.admin_main_domain(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare a public.admin_users;
begin
  a := public._admin_row(p_token);
  return coalesce((select value from public.app_settings where key = 'main_domain'), '');
end $$;

create or replace function public.admin_set_main_domain(p_token text, p_domain text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.admin_users;
begin
  a := public._admin_row(p_token);
  insert into public.app_settings(key, value, updated_at) values ('main_domain', lower(btrim(coalesce(p_domain,''))), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.admin_audit(admin_id, admin_name, action, details)
  values (a.id, a.name, 'main_domain', jsonb_build_object('domain', p_domain));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.app_public()
returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('main_domain', coalesce((select value from public.app_settings where key = 'main_domain'), ''));
$$;

-- الصلاحيات
grant execute on function public.admin_need_setup() to anon, authenticated;
grant execute on function public.admin_setup(text) to anon, authenticated;
grant execute on function public.admin_login(text, text) to anon, authenticated;
grant execute on function public.admin_me(text) to anon, authenticated;
grant execute on function public.admin_logout(text) to anon, authenticated;
grant execute on function public.admin_shops(text) to anon, authenticated;
grant execute on function public.admin_stats(text) to anon, authenticated;
grant execute on function public.admin_shop_create(text, jsonb) to anon, authenticated;
grant execute on function public.admin_shop_update(text, text, jsonb) to anon, authenticated;
grant execute on function public.admin_impersonate(text, text) to anon, authenticated;
grant execute on function public.admin_audit_list(text, int) to anon, authenticated;
grant execute on function public.admin_main_domain(text) to anon, authenticated;
grant execute on function public.admin_set_main_domain(text, text) to anon, authenticated;
grant execute on function public.app_public() to anon, authenticated;
revoke all on function public._admin_row(text) from anon, authenticated;
