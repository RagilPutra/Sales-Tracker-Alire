-- Sign-in, sessions, user management and the read functions the application server calls.
-- Passwords are stored as bcrypt hashes (pgcrypto `crypt`) in `credentials`. Session tokens are
-- random, handed to the browser once as an httpOnly cookie, and stored here only as a SHA-256 hash.

create table public.credentials (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  password_hash text not null,
  updated_at    timestamptz not null default now()
);

create table public.sessions (
  token_hash text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_idx on public.sessions(user_id);

create table public.login_attempts (
  id       bigint generated always as identity primary key,
  username text not null,
  at       timestamptz not null default now()
);
create index login_attempts_idx on public.login_attempts(username, at);

-- One counter that moves whenever shared data changes. Browsers poll it to know when to reload.
create table public.app_state (id boolean primary key default true check (id), version bigint not null default 0);
insert into public.app_state(id) values (true);

create function public.bump_version() returns trigger
language plpgsql security definer set search_path = public as
$$ begin update app_state set version = version + 1; return null; end $$;

create trigger bump_daily_sales  after insert or update or delete on public.daily_sales      for each statement execute function public.bump_version();
create trigger bump_checkpoints  after insert or update or delete on public.sales_checkpoints for each statement execute function public.bump_version();
create trigger bump_plans        after insert or update or delete on public.target_plans      for each statement execute function public.bump_version();
create trigger bump_targets      after insert or update or delete on public.sales_targets     for each statement execute function public.bump_version();
create trigger bump_settings     after insert or update or delete on public.app_settings      for each statement execute function public.bump_version();
create trigger bump_notes        after insert or update or delete on public.daily_notes       for each statement execute function public.bump_version();
create trigger bump_profiles     after insert or update or delete on public.profiles          for each statement execute function public.bump_version();

---------------------------------------------------------------- helpers
create function public.valid_password(p text) returns boolean language sql immutable as
$$ select p is not null and length(p) between 10 and 72 $$;

---------------------------------------------------------------- sign in / out
-- Returns {ok:true, token, user} or {ok:false, reason:'invalid'|'locked'}. Never raises for a wrong
-- password, so the failed attempt is kept. 8 failures per username in 15 minutes lock it for the rest of that window.
create function public.app_login(p_username text, p_password text, p_ttl interval default interval '14 days') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_name  text := left(lower(btrim(coalesce(p_username, ''))), 40);
  v_user  profiles;
  v_hash  text;
  v_token text;
begin
  delete from login_attempts where at < now() - interval '1 day';
  delete from sessions where expires_at < now();

  if (select count(*) from login_attempts where username = v_name and at > now() - interval '15 minutes') >= 8 then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;

  select * into v_user from profiles where username = v_name;
  select password_hash into v_hash from credentials where user_id = v_user.id;
  if v_hash is null then
    perform crypt(coalesce(p_password, ''), gen_salt('bf', 10)); -- same cost whether or not the account exists
  end if;

  if v_user.id is null or not v_user.is_active or v_hash is null or crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    insert into login_attempts(username) values (v_name);
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  delete from login_attempts where username = v_name;
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into sessions(token_hash, user_id, expires_at)
  values (encode(digest(v_token, 'sha256'), 'hex'), v_user.id, now() + p_ttl);
  return jsonb_build_object('ok', true, 'token', v_token, 'user', to_jsonb(v_user));
end $$;

create function public.app_session_user(p_token text) returns uuid
language sql stable security definer set search_path = public as $$
  select s.user_id from sessions s join profiles p on p.id = s.user_id
  where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now() and p.is_active
$$;

create function public.app_logout(p_token text) returns void
language sql security definer set search_path = public as
$$ delete from sessions where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') $$;

create function public.app_me() returns jsonb
language sql stable security definer set search_path = public as
$$ select to_jsonb(p) from profiles p where p.id = app_uid() and p.is_active $$;

---------------------------------------------------------------- users (master only)
create function public.admin_create_user(p_username text, p_full_name text, p_password text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_name text := lower(btrim(coalesce(p_username, '')));
  v_id uuid;
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat mengelola pengguna'; end if;
  if v_name !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then raise exception 'INVALID: username 3-30 karakter: huruf, angka, titik, strip, garis bawah'; end if;
  if p_role not in ('master','admin','viewer') then raise exception 'INVALID: peran tidak dikenal'; end if;
  if not valid_password(p_password) then raise exception 'INVALID: kata sandi minimal 10 karakter'; end if;
  if exists(select 1 from profiles where username = v_name) then raise exception 'INVALID: username sudah dipakai'; end if;
  insert into profiles(username, full_name, role, is_active) values (v_name, btrim(coalesce(p_full_name, '')), p_role, true) returning id into v_id;
  insert into credentials(user_id, password_hash) values (v_id, crypt(p_password, gen_salt('bf', 10)));
  return v_id;
end $$;

-- The password itself is never logged; the change log only records who changed whose password.
-- Existing sessions of that account end immediately.
create function public.admin_set_password(p_id uuid, p_password text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat mengganti kata sandi'; end if;
  if not valid_password(p_password) then raise exception 'INVALID: kata sandi minimal 10 karakter'; end if;
  select username into v_name from profiles where id = p_id;
  if v_name is null then raise exception 'INVALID: pengguna tidak ditemukan'; end if;
  insert into credentials(user_id, password_hash) values (p_id, crypt(p_password, gen_salt('bf', 10)))
  on conflict (user_id) do update set password_hash = excluded.password_hash, updated_at = now();
  delete from sessions where user_id = p_id and p_id <> app_uid();
  insert into audit_logs(user_id, action, entity_type, entity_id) values (app_uid(), 'PASSWORD_RESET', 'profiles', v_name);
end $$;

-- Deactivating an account ends its sessions at once.
create function public.end_sessions_of_inactive() returns trigger
language plpgsql security definer set search_path = public as
$$ begin if not new.is_active then delete from sessions where user_id = new.id; end if; return new; end $$;
create trigger profiles_deactivate after update of is_active on public.profiles
for each row execute function public.end_sessions_of_inactive();

-- First account. Works only while there are no accounts at all (used once, at the first deployment).
create function public.app_bootstrap_master(p_username text, p_full_name text, p_password text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_name text := lower(btrim(coalesce(p_username, ''))); v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('bootstrap_master'));
  if exists(select 1 from profiles) then return false; end if;
  if v_name !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then raise exception 'INVALID: username tidak valid'; end if;
  if not valid_password(p_password) then raise exception 'INVALID: kata sandi minimal 10 karakter'; end if;
  insert into profiles(username, full_name, role, is_active) values (v_name, coalesce(nullif(btrim(p_full_name), ''), 'Master'), 'master', true) returning id into v_id;
  insert into credentials(user_id, password_hash) values (v_id, crypt(p_password, gen_salt('bf', 10)));
  return true;
end $$;

---------------------------------------------------------------- reads
create function public.app_version() returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is_active() then raise exception 'FORBIDDEN: belum masuk'; end if;
  return (select version from app_state);
end $$;

-- Everything the screens need, in one document. Raw column names; the browser maps them.
create function public.app_load() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is_active() then raise exception 'FORBIDDEN: belum masuk'; end if;
  return jsonb_build_object(
    'version', (select version from app_state),
    'daily_sales', coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('sales_checkpoints',
        coalesce((select jsonb_agg(to_jsonb(c) order by c.checkpoint_type) from sales_checkpoints c where c.daily_sales_id = d.id), '[]'::jsonb))
        order by d.business_date) from daily_sales d), '[]'::jsonb),
    'sales_targets', coalesce((select jsonb_agg(to_jsonb(t) order by t.business_date) from sales_targets t), '[]'::jsonb),
    'target_plans', coalesce((select jsonb_agg(to_jsonb(p) order by p.target_year) from target_plans p), '[]'::jsonb),
    'app_settings', coalesce((select jsonb_agg(to_jsonb(s)) from app_settings s), '[]'::jsonb),
    'daily_notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.business_date) from daily_notes n), '[]'::jsonb),
    'profiles', coalesce((select jsonb_agg(to_jsonb(u) order by u.created_at) from profiles u), '[]'::jsonb)
  );
end $$;

create function public.app_list_audit(p_page int, p_size int, p_entity_type text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat melihat log perubahan'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(a) order by a.id desc)
    from (select * from audit_logs where p_entity_type is null or entity_type = p_entity_type
          order by id desc limit least(greatest(p_size, 1), 200) offset greatest(p_page, 0) * least(greatest(p_size, 1), 200)) a
  ), '[]'::jsonb);
end $$;
