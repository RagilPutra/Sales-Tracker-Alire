-- Access model: the application server is the only client of this database and every write goes
-- through one of the functions below. Each function checks the signed-in user's role itself.
-- The server tells the database who is acting with `set_config('app.user_id', <uuid>, true)` inside
-- the transaction, after it has validated the session cookie (see 0003 and src/server/handlers.ts).

create function public.app_uid() returns uuid
language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function public.app_is_active() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from profiles where id = app_uid() and is_active) $$;

-- may enter and correct sales and notes (master or admin)
create function public.app_is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from profiles where id = app_uid() and is_active and role in ('master','admin')) $$;

create function public.app_is_master() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from profiles where id = app_uid() and is_active and role = 'master') $$;

create function public.app_today() returns date
language sql stable security definer set search_path = public as
$$ select (now() at time zone coalesce((select setting_value #>> '{}' from app_settings where setting_key = 'timezone'), 'Asia/Jakarta'))::date $$;


---------------------------------------------------------------- audit trail
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_entity text;
  v_date date;
begin
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return new;
  end if;
  if tg_table_name = 'sales_checkpoints' then
    select business_date into v_date from daily_sales where id = (v_row ->> 'daily_sales_id')::uuid;
    v_entity := coalesce(v_date::text, '?') || ' #' || (v_row ->> 'checkpoint_type');
  elsif tg_table_name = 'daily_sales' then
    v_entity := v_row ->> 'business_date';
  elsif tg_table_name = 'app_settings' then
    v_entity := v_row ->> 'setting_key';
  else
    v_entity := coalesce(v_row ->> 'username', v_row ->> 'id');
  end if;
  insert into audit_logs(user_id, action, entity_type, entity_id, previous_value, new_value, reason)
  values (app_uid(), tg_op, tg_table_name, v_entity, v_old, v_new, nullif(current_setting('app.change_reason', true), ''));
  return coalesce(new, old);
end $$;

create trigger audit_daily_sales after insert or update or delete on public.daily_sales
for each row execute function public.audit_row();
create trigger audit_checkpoints after insert or update or delete on public.sales_checkpoints
for each row execute function public.audit_row();
create trigger audit_profiles after insert or update or delete on public.profiles
for each row execute function public.audit_row();
create trigger audit_settings after update or delete on public.app_settings
for each row execute function public.audit_row();

create function public.audit_immutable() returns trigger language plpgsql as
$$ begin raise exception 'Audit log tidak dapat diubah atau dihapus'; end $$;
create trigger audit_logs_immutable before update or delete on public.audit_logs
for each row execute function public.audit_immutable();

---------------------------------------------------------------- daily input
create function public.refresh_day(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update daily_sales d set
    data_status = case
      when d.daily_closing_net_sales is not null and (select count(*) from sales_checkpoints c where c.daily_sales_id = d.id) = 3 then 'complete'
      when d.daily_closing_net_sales is not null then 'closed'
      when exists(select 1 from sales_checkpoints c where c.daily_sales_id = d.id) then 'partial'
      else 'empty' end,
    updated_at = clock_timestamp(),
    updated_by = app_uid()
  where d.id = p_id
$$;

create function public.valid_amount(p numeric) returns boolean language sql immutable as
$$ select p is not null and p = trunc(p) and p between 0 and 10000000000000 $$;

-- p_changes: [{"slot":1,"value":12500000,"expected":null}, ...]
create function public.save_checkpoints(p_date date, p_changes jsonb, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_day daily_sales;
  v_stored numeric[] := array[null, null, null]::numeric[];
  v_next numeric[];
  v_changed boolean[] := array[false, false, false];
  v_decrease boolean[] := array[false, false, false];
  v_any_decrease boolean := false;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  c record;
  a int; b int;
begin
  if not app_is_admin() then raise exception 'FORBIDDEN: hanya admin yang dapat menginput penjualan'; end if;
  if p_date is null or p_date > app_today() then raise exception 'INVALID: tanggal bisnis tidak boleh di masa depan'; end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) not between 1 and 3 then
    raise exception 'INVALID: tidak ada perubahan';
  end if;

  perform set_config('app.change_reason', coalesce(v_reason, ''), true);
  insert into daily_sales(business_date, source, created_by, updated_by)
  values (p_date, 'manual', app_uid(), app_uid()) on conflict (business_date) do nothing;
  select * into v_day from daily_sales where business_date = p_date for update;

  for c in select checkpoint_type t, cumulative_net_sales v from sales_checkpoints where daily_sales_id = v_day.id loop
    v_stored[c.t] := c.v;
  end loop;
  v_next := v_stored;
  v_next[3] := coalesce(v_day.daily_closing_net_sales, v_stored[3]);

  for c in select * from jsonb_to_recordset(p_changes) as x(slot int, value numeric, expected numeric) loop
    if c.slot is null or c.slot not between 1 and 3 then raise exception 'INVALID: checkpoint tidak dikenal'; end if;
    if v_changed[c.slot] then raise exception 'INVALID: checkpoint ganda'; end if;
    if not valid_amount(c.value) then raise exception 'INVALID: nilai penjualan harus bilangan bulat dan tidak negatif'; end if;
    if v_stored[c.slot] is distinct from c.expected then
      raise exception 'CONFLICT: data sudah diubah oleh pengguna lain. Muat ulang lalu periksa kembali.';
    end if;
    if v_stored[c.slot] is distinct from c.value then
      v_changed[c.slot] := true;
      v_next[c.slot] := c.value;
    end if;
  end loop;
  if not (v_changed[1] or v_changed[2] or v_changed[3]) then return; end if;

  for a in 1..2 loop
    for b in (a + 1)..3 loop
      if v_next[b] < v_next[a] and (v_changed[a] or v_changed[b]) then
        v_any_decrease := true;
        if v_changed[b] then v_decrease[b] := true; else v_decrease[a] := true; end if;
      end if;
    end loop;
  end loop;
  if v_any_decrease and coalesce(length(v_reason), 0) < 5 then
    raise exception 'REASON_REQUIRED: nilai kumulatif turun. Isi alasan koreksi (min. 5 karakter).';
  end if;

  for a in 1..3 loop
    if v_changed[a] then
      insert into sales_checkpoints(daily_sales_id, checkpoint_type, cumulative_net_sales, decrease_reason, created_by, updated_by)
      values (v_day.id, a, v_next[a], case when v_decrease[a] then v_reason end, app_uid(), app_uid())
      on conflict (daily_sales_id, checkpoint_type) do update set
        cumulative_net_sales = excluded.cumulative_net_sales,
        decrease_reason = excluded.decrease_reason,
        recorded_at = clock_timestamp(),
        updated_at = clock_timestamp(),
        updated_by = app_uid();
    end if;
  end loop;

  if v_changed[3] then
    update daily_sales set daily_closing_net_sales = v_next[3], source = 'manual' where id = v_day.id;
  end if;
  perform refresh_day(v_day.id);
  perform set_config('app.change_reason', '', true);
end $$;

create function public.delete_checkpoint(p_date date, p_slot int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not app_is_admin() then raise exception 'FORBIDDEN: hanya admin yang dapat mengoreksi penjualan'; end if;
  if coalesce(length(btrim(p_reason)), 0) < 5 then raise exception 'REASON_REQUIRED: isi alasan penghapusan (min. 5 karakter)'; end if;
  select id into v_id from daily_sales where business_date = p_date for update;
  perform set_config('app.change_reason', btrim(p_reason), true);
  delete from sales_checkpoints where daily_sales_id = v_id and checkpoint_type = p_slot;
  if not found then raise exception 'INVALID: checkpoint tidak ditemukan'; end if;
  if p_slot = 3 then update daily_sales set daily_closing_net_sales = null where id = v_id; end if;
  perform refresh_day(v_id);
  perform set_config('app.change_reason', '', true);
end $$;


create function public.import_daily_sales(p_year int, p_rows jsonb, p_mode text, p_reason text, p_filename text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_day daily_sales;
  v_vals numeric[];
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_inserted int := 0; v_updated int := 0; v_skipped int := 0;
  v_touched boolean;
  v_count int;
  a int;
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat mengimpor data'; end if;
  if p_mode not in ('skip','fill','overwrite') then raise exception 'INVALID: mode impor tidak dikenal'; end if;
  if p_mode = 'overwrite' and coalesce(length(v_reason), 0) < 5 then raise exception 'REASON_REQUIRED: menimpa data membutuhkan alasan'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 400 then raise exception 'INVALID: jumlah baris tidak wajar'; end if;
  if (select count(*) <> count(distinct e ->> 'date') from jsonb_array_elements(p_rows) e) then raise exception 'INVALID: tanggal duplikat'; end if;

  perform set_config('app.change_reason', coalesce(v_reason, 'impor ' || coalesce(p_filename, '')), true);

  for r in select * from jsonb_to_recordset(p_rows) as x(date date, closing numeric, cp1 numeric, cp2 numeric, cp3 numeric) loop
    if r.date is null or extract(year from r.date) <> p_year or r.date > app_today() then
      raise exception 'INVALID: tanggal % di luar tahun % atau di masa depan', r.date, p_year;
    end if;
    v_vals := array[r.cp1, r.cp2, r.cp3];
    if r.closing is null and r.cp1 is null and r.cp2 is null and r.cp3 is null then raise exception 'INVALID: baris % tanpa data', r.date; end if;
    if (r.closing is not null and not valid_amount(r.closing))
       or exists(select 1 from unnest(v_vals) u where u is not null and not valid_amount(u)) then
      raise exception 'INVALID: nilai tidak valid pada %', r.date;
    end if;

    select * into v_day from daily_sales where business_date = r.date for update;
    if not found then
      insert into daily_sales(business_date, daily_closing_net_sales, source, created_by, updated_by)
      values (r.date, r.closing, 'import', app_uid(), app_uid()) returning * into v_day;
      for a in 1..3 loop
        if v_vals[a] is not null then
          insert into sales_checkpoints(daily_sales_id, checkpoint_type, cumulative_net_sales, created_by, updated_by)
          values (v_day.id, a, v_vals[a], app_uid(), app_uid());
        end if;
      end loop;
      perform refresh_day(v_day.id);
      v_inserted := v_inserted + 1;
    elsif p_mode = 'skip' then
      v_skipped := v_skipped + 1;
    else
      v_touched := false;
      if r.closing is not null and r.closing is distinct from v_day.daily_closing_net_sales
         and (p_mode = 'overwrite' or v_day.daily_closing_net_sales is null) then
        update daily_sales set daily_closing_net_sales = r.closing, source = 'import' where id = v_day.id;
        v_touched := true;
      end if;
      for a in 1..3 loop
        if v_vals[a] is not null then
          if p_mode = 'overwrite' then
            insert into sales_checkpoints(daily_sales_id, checkpoint_type, cumulative_net_sales, created_by, updated_by)
            values (v_day.id, a, v_vals[a], app_uid(), app_uid())
            on conflict (daily_sales_id, checkpoint_type) do update
              set cumulative_net_sales = excluded.cumulative_net_sales, decrease_reason = null,
                  updated_at = clock_timestamp(), updated_by = app_uid()
              where sales_checkpoints.cumulative_net_sales <> excluded.cumulative_net_sales;
          else
            insert into sales_checkpoints(daily_sales_id, checkpoint_type, cumulative_net_sales, created_by, updated_by)
            values (v_day.id, a, v_vals[a], app_uid(), app_uid()) on conflict do nothing;
          end if;
          get diagnostics v_count = row_count;
          v_touched := v_touched or v_count > 0;
        end if;
      end loop;
      if v_touched then perform refresh_day(v_day.id); v_updated := v_updated + 1;
      else v_skipped := v_skipped + 1; end if;
    end if;
  end loop;

  insert into audit_logs(user_id, action, entity_type, entity_id, new_value, reason)
  values (app_uid(), 'IMPORT', 'historical_import', p_year::text,
          jsonb_build_object('file', p_filename, 'mode', p_mode, 'inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped), v_reason);
  perform set_config('app.change_reason', '', true);
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped);
end $$;

create function public.save_target_plan(p_plan jsonb, p_confirm_incomplete boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_year int := (p_plan ->> 'year')::int;
  v_base_year int := (p_plan ->> 'baselineYear')::int;
  v_growth numeric := (p_plan ->> 'growthPct')::numeric;
  v_method text := p_plan ->> 'baselineMethod';
  v_base numeric := (p_plan ->> 'baselineTotal')::numeric;
  v_annual numeric := (p_plan ->> 'annualTarget')::numeric;
  v_months numeric[];
  v_weights numeric[];
  v_recorded numeric; v_count int; v_year_days int; v_incomplete boolean;
  v_previous jsonb;
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat menetapkan target'; end if;
  select coalesce(sum(daily_closing_net_sales), 0), count(daily_closing_net_sales) into v_recorded, v_count
  from daily_sales where year = v_base_year;
  v_incomplete := v_count < make_date(v_base_year, 12, 31) - make_date(v_base_year, 1, 1) + 1;
  v_year_days := make_date(v_year, 12, 31) - make_date(v_year, 1, 1) + 1;

  if v_count = 0 then raise exception 'INVALID: belum ada data baseline'; end if;
  if v_incomplete and not coalesce(p_confirm_incomplete, false) then
    raise exception 'CONFIRM_REQUIRED: baseline belum lengkap, butuh konfirmasi manajemen';
  end if;
  if v_recorded <> (p_plan ->> 'recordedTotal')::numeric then
    raise exception 'CONFLICT: data baseline berubah. Hitung ulang target.';
  end if;
  if (not v_incomplete or v_method = 'recorded_only') and v_base <> v_recorded then
    raise exception 'INVALID: total baseline tidak sama dengan data tercatat';
  end if;
  if v_base < v_recorded then raise exception 'INVALID: total baseline lebih kecil dari data tercatat'; end if;
  if v_annual <> round(v_base * (1 + v_growth / 100)) then raise exception 'INVALID: target tahunan tidak sesuai rumus'; end if;

  select array_agg(e::numeric order by i) into v_months from jsonb_array_elements_text(p_plan -> 'months') with ordinality t(e, i);
  select array_agg(e::numeric order by i) into v_weights from jsonb_array_elements_text(p_plan -> 'monthBaselines') with ordinality t(e, i);
  if cardinality(v_months) <> 12 or cardinality(v_weights) <> 12 then raise exception 'INVALID: harus ada 12 bulan'; end if;
  if (select sum(x) from unnest(v_months) x) <> v_annual then raise exception 'INVALID: total bulanan tidak sama dengan target tahunan'; end if;
  if (select sum(x) from unnest(v_weights) x) <> v_base then raise exception 'INVALID: bobot bulanan tidak sama dengan baseline'; end if;
  if exists(select 1 from unnest(v_months, v_weights) u(m, w) where abs(m - v_annual * w / nullif(v_base, 0)) >= 1) then
    raise exception 'INVALID: target bulanan tidak proporsional';
  end if;

  select to_jsonb(p) into v_previous from target_plans p where target_year = v_year;
  delete from target_plans where target_year = v_year;

  insert into target_plans(target_year, baseline_year, annual_growth_rate, allocation_method, baseline_method, baseline_total,
                           recorded_total, annual_target, monthly_targets, monthly_baselines, baseline_incomplete, missing_days, confirmed_by)
  values (v_year, v_base_year, v_growth, p_plan ->> 'allocationMethod', v_method, v_base, v_recorded, v_annual, v_months, v_weights,
          v_incomplete, (make_date(v_base_year, 12, 31) - make_date(v_base_year, 1, 1) + 1) - v_count, app_uid());

  insert into sales_targets(target_year, business_date, mapped_date, annual_growth_rate, annual_target, monthly_target,
                            daily_target, allocation_weight, weight_value, target_source)
  select v_year, d.date, d."mappedDate", v_growth, v_annual, d."monthTarget", d."dailyTarget", d.weight, d."weightValue", d.source
  from jsonb_to_recordset(p_plan -> 'days')
    as d(date date, "mappedDate" date, "monthTarget" numeric, "dailyTarget" numeric, weight numeric, "weightValue" numeric, source text);

  if (select count(*) from sales_targets where target_year = v_year and extract(year from business_date) = v_year) <> v_year_days then
    raise exception 'INVALID: target harian tidak mencakup seluruh tahun';
  end if;
  if exists(
    select 1 from sales_targets where target_year = v_year
    group by extract(month from business_date)
    having sum(daily_target) <> v_months[extract(month from business_date)::int]
        or min(monthly_target) <> v_months[extract(month from business_date)::int]
        or max(monthly_target) <> v_months[extract(month from business_date)::int]
  ) then raise exception 'INVALID: total harian tidak sama dengan target bulanan'; end if;

  insert into audit_logs(user_id, action, entity_type, entity_id, previous_value, new_value)
  values (app_uid(), 'TARGET_GENERATE', 'target_plans', v_year::text, v_previous,
          (select to_jsonb(p) from target_plans p where target_year = v_year));
end $$;


create function public.update_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat mengubah pengaturan'; end if;
  v_ok := case
    when p_key in ('businessName','netSalesDefinition') then jsonb_typeof(p_value) = 'string' and length(p_value #>> '{}') between 1 and 1000
    when p_key = 'timezone' then exists(select 1 from pg_timezone_names where name = p_value #>> '{}')
    when p_key = 'currency' then p_value = '"IDR"'::jsonb
    when p_key = 'checkpointTimes' then jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) = 3
      and (select bool_and(e ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') from jsonb_array_elements_text(p_value) e)
      and (p_value ->> 0) < (p_value ->> 1) and (p_value ->> 1) < (p_value ->> 2)
    when p_key = 'weekendDays' then jsonb_typeof(p_value) = 'array'
      and (select coalesce(bool_and(e ~ '^[0-6]$'), true) from jsonb_array_elements_text(p_value) e)
    when p_key in ('minSegmentSamples','minOverallSamples') then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 366
    when p_key = 'nearTargetPct' then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 1 and 99
    when p_key = 'defaultGrowthPct' then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between -50 and 500
    when p_key = 'businessYear' then jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::numeric between 2020 and 2100
    else false end;
  if not coalesce(v_ok, false) then raise exception 'INVALID: nilai pengaturan % tidak valid', p_key; end if;
  update app_settings set setting_value = p_value, updated_at = now(), updated_by = app_uid() where setting_key = p_key;
end $$;


create function public.admin_update_profile(p_id uuid, p_full_name text, p_role text, p_is_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_master() then raise exception 'FORBIDDEN: hanya master yang dapat mengelola pengguna'; end if;
  if p_role not in ('master','admin','viewer') then raise exception 'INVALID: peran tidak dikenal'; end if;
  if p_id = app_uid() and (p_role <> 'master' or not p_is_active) then
    raise exception 'INVALID: Anda tidak dapat mencabut akses Anda sendiri';
  end if;
  update profiles set full_name = p_full_name, role = p_role, is_active = p_is_active where id = p_id;
  if not found then raise exception 'INVALID: pengguna tidak ditemukan'; end if;
end $$;


-- An empty note removes it. p_expected is the note the user was looking at (null = none).
create function public.save_day_note(p_date date, p_note text, p_expected text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old text;
  v_new text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not app_is_admin() then raise exception 'FORBIDDEN: hanya admin yang dapat mengisi catatan'; end if;
  if p_date is null or p_date > app_today() then raise exception 'INVALID: tanggal bisnis tidak boleh di masa depan'; end if;
  if length(v_new) > 300 then raise exception 'INVALID: catatan maksimal 300 karakter'; end if;

  perform pg_advisory_xact_lock(hashtext('daily_note:' || p_date::text));
  select note into v_old from daily_notes where business_date = p_date;
  if v_old is not distinct from v_new then return; end if;
  if v_old is distinct from p_expected then
    raise exception 'CONFLICT: catatan sudah diubah oleh pengguna lain. Muat ulang lalu periksa kembali.';
  end if;

  if v_new is null then
    delete from daily_notes where business_date = p_date;
  else
    insert into daily_notes(business_date, note, updated_by) values (p_date, v_new, app_uid())
    on conflict (business_date) do update set note = excluded.note, updated_at = clock_timestamp(), updated_by = app_uid();
  end if;

  insert into audit_logs(user_id, action, entity_type, entity_id, previous_value, new_value)
  values (app_uid(), case when v_old is null then 'INSERT' when v_new is null then 'DELETE' else 'UPDATE' end,
          'daily_notes', p_date::text,
          case when v_old is not null then jsonb_build_object('note', v_old) end,
          case when v_new is not null then jsonb_build_object('note', v_new) end);
end $$;

