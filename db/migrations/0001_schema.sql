-- Alire Sales Overview & Tracker — schema (plain PostgreSQL 14+)
create extension if not exists pgcrypto;

-- Money is stored as whole rupiah in numeric(16,0). NULL means "missing", never zero.

-- People who can sign in. Passwords live in `credentials`, never here, so that the change log
-- (which stores whole rows) can never contain a password hash.
create table public.profiles (
  id         uuid primary key default gen_random_uuid(),
  username   text not null unique check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  full_name  text not null default '',
  role       text not null default 'viewer' check (role in ('master','admin','viewer')),
  is_active  boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.daily_sales (
  id                      uuid primary key default gen_random_uuid(),
  business_date           date not null unique,
  year                    int generated always as (extract(year from business_date)::int) stored,
  daily_closing_net_sales numeric(16,0) check (daily_closing_net_sales between 0 and 10000000000000),
  data_status             text not null default 'empty' check (data_status in ('empty','partial','closed','complete')),
  source                  text not null default 'manual' check (source in ('manual','import')),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  created_by              uuid references public.profiles(id),
  updated_by              uuid references public.profiles(id)
);
create index daily_sales_year_idx on public.daily_sales(year);

create table public.sales_checkpoints (
  id                   uuid primary key default gen_random_uuid(),
  daily_sales_id       uuid not null references public.daily_sales(id) on delete cascade,
  checkpoint_type      smallint not null check (checkpoint_type between 1 and 3), -- 1=13:00 2=18:00 3=21:00
  cumulative_net_sales numeric(16,0) not null check (cumulative_net_sales between 0 and 10000000000000),
  decrease_reason      text,
  recorded_at          timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  created_by           uuid references public.profiles(id),
  updated_by           uuid references public.profiles(id),
  unique (daily_sales_id, checkpoint_type)
);

create table public.target_plans (
  target_year         int primary key,
  baseline_year       int not null,
  annual_growth_rate  numeric(6,2) not null check (annual_growth_rate between -50 and 500),
  allocation_method   text not null check (allocation_method in ('same_date','weekday_aligned')),
  baseline_method     text not null check (baseline_method in ('recorded_only','include_estimates')),
  baseline_total      numeric(18,0) not null,
  recorded_total      numeric(18,0) not null,
  annual_target       numeric(18,0) not null,
  monthly_targets     numeric(18,0)[] not null,
  monthly_baselines   numeric(18,0)[] not null,
  baseline_incomplete boolean not null,
  missing_days        int not null,
  generated_at        timestamptz not null default now(),
  confirmed_by        uuid references public.profiles(id),
  check (baseline_year < target_year)
);

create table public.sales_targets (
  id                 uuid primary key default gen_random_uuid(),
  target_year        int not null references public.target_plans(target_year) on delete cascade,
  business_date      date not null unique,
  mapped_date        date,
  annual_growth_rate numeric(6,2) not null,
  annual_target      numeric(18,0) not null,
  monthly_target     numeric(18,0) not null,
  daily_target       numeric(18,0) not null check (daily_target >= 0),
  allocation_weight  numeric(14,12) not null,
  weight_value       numeric(18,0) not null,
  target_source      text not null check (target_source in ('historical','fallback_month_weekday','fallback_year_weekday','fallback_year_average')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index sales_targets_year_idx on public.sales_targets(target_year);

create table public.audit_logs (
  id             bigint generated always as identity primary key,
  user_id        uuid,
  action         text not null,
  entity_type    text not null,
  entity_id      text not null,
  previous_value jsonb,
  new_value      jsonb,
  reason         text,
  created_at     timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs(created_at desc, id desc);

create table public.app_settings (
  id            uuid primary key default gen_random_uuid(),
  setting_key   text not null unique,
  setting_value jsonb not null,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id)
);

insert into public.app_settings(setting_key, setting_value) values
  ('businessName', '"Alire"'),
  ('currency', '"IDR"'),
  ('timezone', '"Asia/Jakarta"'),
  ('netSalesDefinition', '"Net Sales setelah diskon, sesuai laporan penjualan POS Alire. Gunakan kolom yang sama untuk data historis dan input harian."'),
  ('checkpointTimes', '["13:00","18:00","21:00"]'),
  ('weekendDays', '[0,6]'),
  ('minSegmentSamples', '20'),
  ('minOverallSamples', '30'),
  ('nearTargetPct', '85'),
  ('defaultGrowthPct', '15'),
  ('businessYear', '2027');

create table public.daily_notes (
  business_date date primary key,
  note          text not null check (length(note) between 1 and 300),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles(id)
);

