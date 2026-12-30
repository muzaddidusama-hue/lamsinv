create table if not exists public.sms_company_recipients (
  phone text primary key,
  enabled boolean not null default true
);
insert into public.sms_company_recipients (phone) values ('01521546444'), ('01712598468')
on conflict (phone) do nothing;

create table if not exists public.sms_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('bill', 'bulk')),
  bill_ref text,
  chalan_id text,
  phone text not null,
  message text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'failed', 'unknown')),
  reason text,
  recipient_type text not null default 'manual',
  manual_send boolean not null default false,
  retry_of uuid references public.sms_delivery_logs(id)
);
create index if not exists sms_delivery_logs_created_idx on public.sms_delivery_logs (kind, created_at desc, id);
create index if not exists sms_delivery_logs_bill_idx on public.sms_delivery_logs (bill_ref);
create unique index if not exists sms_delivery_bill_auto_idx on public.sms_delivery_logs (chalan_id, phone)
  where kind = 'bill' and retry_of is null and not manual_send and recipient_type in ('customer', 'company');
alter table public.sms_company_recipients enable row level security;
alter table public.sms_delivery_logs enable row level security;
revoke all on public.sms_company_recipients, public.sms_delivery_logs from anon, authenticated;
grant all on public.sms_company_recipients, public.sms_delivery_logs to service_role;
