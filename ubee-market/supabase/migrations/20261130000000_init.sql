-- UBee Market — baseline schema.
-- Idempotent so it can be applied to a fresh project or an existing one.
-- Run through `supabase db push` or the SQL editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  npm text not null unique check (npm ~ '^[0-9]{5,20}$'),
  program text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  role text not null default 'mahasiswa' check (role in ('mahasiswa','seller','developer')),
  ktm_path text,
  verify_reason text,
  suspended boolean not null default false,
  warnings int not null default 0,
  created_at timestamptz default now()
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles,
  name text not null,
  description text not null,
  image_path text,
  moderation text not null check (moderation in ('safe','suspicious','prohibited'))
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles,
  name text not null,
  description text not null,
  category text not null,
  price int not null check (price between 1 and 100000000),
  stock int not null check (stock between 0 and 100000),
  image_path text,
  moderation text not null check (moderation in ('safe','suspicious','prohibited')),
  active boolean not null default true,
  sample boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles,
  seller_id uuid not null references public.profiles,
  items jsonb not null,
  total bigint not null,
  status text not null default 'pending' check (status in ('pending','confirmed','preparing','ready','completed','cancelled')),
  pickup text not null,
  pickup_proposed_by text not null default 'buyer' check (pickup_proposed_by in ('buyer','seller')),
  pickup_agreed boolean default false,
  payment text not null check (payment in ('cod','direct')),
  created_at timestamptz default now(),
  check (buyer_id <> seller_id)
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles,
  product_id uuid not null references public.products,
  order_id uuid not null references public.orders,
  rating int not null check (rating between 1 and 5),
  body text not null,
  moderation text not null check (moderation in ('safe','suspicious','prohibited')),
  unique (order_id, product_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles,
  recipient_id uuid not null references public.profiles,
  body text not null,
  moderation text not null check (moderation in ('safe','suspicious','prohibited')),
  created_at timestamptz default now()
);

create table if not exists public.blocks (
  owner uuid references public.profiles,
  target uuid references public.profiles,
  primary key (owner,target),
  check (owner <> target)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles,
  kind text not null,
  target_id uuid,
  reason text not null,
  status text default 'open',
  created_at timestamptz default now()
);

create table if not exists public.moderation (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles,
  kind text not null,
  target_id uuid,
  classification text not null check (classification in ('safe','suspicious','prohibited')),
  reason text not null,
  decision text,
  reviewer_id uuid references public.profiles,
  created_at timestamptz default now(),
  decided_at timestamptz
);

create table if not exists public.appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles,
  target_id uuid not null references public.moderation,
  reason text not null,
  status text default 'open',
  created_at timestamptz default now()
);

create table if not exists public.audit (
  id bigint generated always as identity primary key,
  actor uuid references public.profiles,
  target uuid,
  action text not null,
  detail jsonb default '{}',
  created_at timestamptz default now()
);

alter table public.products add column if not exists moderation_revision uuid not null default gen_random_uuid();
alter table public.stores add column if not exists moderation_revision uuid not null default gen_random_uuid();
alter table public.messages add column if not exists moderation_revision uuid not null default gen_random_uuid();
alter table public.reviews add column if not exists moderation_revision uuid not null default gen_random_uuid();
alter table public.moderation add column if not exists revision uuid;

create index if not exists products_seller_idx on public.products(seller_id);
create index if not exists orders_buyer_idx on public.orders(buyer_id);
create index if not exists orders_seller_idx on public.orders(seller_id);
create index if not exists messages_recipient_idx on public.messages(recipient_id);
create index if not exists moderation_user_idx on public.moderation(user_id);

create or replace function public.new_student()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, name, npm, program)
  values (
    new.id,
    left(trim(new.raw_user_meta_data->>'name'), 100),
    trim(new.raw_user_meta_data->>'npm'),
    left(trim(new.raw_user_meta_data->>'program'), 100)
  );
  return new;
end;
$$;

drop trigger if exists student_signup on auth.users;
create trigger student_signup
after insert on auth.users
for each row execute function public.new_student();

-- Deny-by-default for clients. The Edge gateway uses service_role.
do $$
declare t text;
begin
  foreach t in array array['profiles','stores','products','orders','reviews','messages','blocks','reports','moderation','appeals','audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end
$$;

-- Server-side gateway access. Without these grants the Edge Function cannot read or write.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Keep future tables usable by the gateway too.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('ktm-private', 'ktm-private', false, 5242880, array['image/jpeg','image/png']),
  ('market-private', 'market-private', false, 5242880, array['image/jpeg','image/png'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- No client storage policies for these buckets. Gateway only; KTM access is audited.
-- Roles: mahasiswa = verified buyer, seller = verified store owner, developer = staff with admin access.
-- New accounts start as mahasiswa. Only a developer may promote to seller via set_role.
-- Developer is granted manually in SQL.

-- Transactional order reservation. Price/stock/identity always derived on server.
-- Locks products in deterministic order to avoid deadlocks.
create or replace function public.create_market_orders(
  p_buyer uuid,
  p_cart jsonb,
  p_pickup text,
  p_payment text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  p public.products%rowtype;
  g record;
  lines jsonb := '[]';
begin
  if not exists (
    select 1 from public.profiles
    where id = p_buyer and status = 'approved' and not suspended
      and role in ('mahasiswa','seller')
  ) then
    raise exception 'Akun belum disetujui';
  end if;

  if jsonb_typeof(p_cart) <> 'object' or p_cart = '{}'
     or length(p_pickup) not between 1 and 150
     or p_payment not in ('cod','direct') then
    raise exception 'Pesanan tidak valid';
  end if;

  for r in select key, value from jsonb_each_text(p_cart) order by key loop
    if r.value !~ '^[1-9][0-9]{0,3}$' then
      raise exception 'Jumlah tidak valid';
    end if;

    select * into p from public.products where id = r.key::uuid for update;

    if not found
       or not p.active
       or p.moderation <> 'safe'
       or p.stock < r.value::int
       or p.seller_id = p_buyer
       or not exists (
         select 1
         from public.profiles pr
         join public.stores s on s.owner_id = pr.id
         where pr.id = p.seller_id
           and pr.role = 'seller'
           and pr.status = 'approved'
           and not pr.suspended
           and s.moderation = 'safe'
       )
       or exists (
         select 1 from public.blocks
         where (owner = p_buyer and target = p.seller_id)
            or (owner = p.seller_id and target = p_buyer)
       ) then
      raise exception 'Produk atau stok tidak tersedia';
    end if;

    update public.products set stock = stock - r.value::int where id = p.id;
    lines := lines || jsonb_build_array(jsonb_build_object(
      'product_id', p.id,
      'seller_id', p.seller_id,
      'name', p.name,
      'price', p.price,
      'qty', r.value::int
    ));
  end loop;

  for g in
    select x->>'seller_id' as seller,
           jsonb_agg(x - 'seller_id') as items,
           sum((x->>'price')::bigint * (x->>'qty')::int) as total
    from jsonb_array_elements(lines) x
    group by x->>'seller_id'
  loop
    insert into public.orders (buyer_id, seller_id, items, total, pickup, payment)
    values (p_buyer, g.seller::uuid, g.items, g.total, p_pickup, p_payment);
  end loop;
end;
$$;

create or replace function public.change_market_order(
  p_actor uuid,
  p_id uuid,
  p_next text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
  i jsonb;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_actor and status = 'approved' and not suspended
  ) then
    raise exception 'Akses ditolak';
  end if;

  select * into o from public.orders where id = p_id for update;

  if not found or p_actor not in (o.buyer_id, o.seller_id) then
    raise exception 'Pesanan tidak ditemukan';
  end if;

  if p_next = 'cancelled' and o.status in ('pending','confirmed') then
    for i in select value from jsonb_array_elements(o.items) order by value->>'product_id' loop
      update public.products
      set stock = stock + (i->>'qty')::int
      where id = (i->>'product_id')::uuid;
    end loop;
  elsif p_actor = o.seller_id and (
    (o.status = 'pending' and p_next = 'confirmed' and (o.pickup_proposed_by = 'buyer' or o.pickup_agreed))
    or (o.status = 'confirmed' and p_next = 'preparing')
    or (o.status = 'preparing' and p_next = 'ready')
    or (o.status = 'ready' and p_next = 'completed')
  ) then
    null;
  else
    raise exception 'Perubahan status tidak diizinkan';
  end if;

  update public.orders
  set status = p_next,
      pickup_agreed = case when p_next = 'confirmed' then true else pickup_agreed end
  where id = p_id;
end;
$$;

revoke all on function public.new_student() from public, anon, authenticated;
revoke all on function public.create_market_orders(uuid, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.change_market_order(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.create_market_orders(uuid, jsonb, text, text) to service_role;
grant execute on function public.change_market_order(uuid, uuid, text) to service_role;

-- Optional realtime: only safely delivered messages, recipient/sender with approved accounts.
create or replace function public.is_verified()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved' and not suspended
  );
$$;

revoke all on function public.is_verified() from public;
grant execute on function public.is_verified() to authenticated;

grant select on public.messages to authenticated;

create or replace function public.message_participant_allowed(p_sender uuid, p_recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() in (p_sender, p_recipient)
    and not exists (
      select 1 from public.blocks
      where (owner = p_sender and target = p_recipient)
         or (owner = p_recipient and target = p_sender)
    );
$$;

revoke all on function public.message_participant_allowed(uuid, uuid) from public;
grant execute on function public.message_participant_allowed(uuid, uuid) to authenticated;

drop policy if exists message_read on public.messages;
create policy message_read on public.messages
for select to authenticated
using (
  public.is_verified()
  and moderation = 'safe'
  and public.message_participant_allowed(sender_id, recipient_id)
);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end
$$;
