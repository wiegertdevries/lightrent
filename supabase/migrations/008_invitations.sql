create table public.lr_invitations (
 id uuid primary key default gen_random_uuid(),
 email text not null unique,
 naam text not null,
 label text not null unique,
 status text not null default 'ready' check (status in ('ready','processing','sent','failed')),
 stage text, created_at timestamptz not null default now(), sent_at timestamptz,
 delivery_id uuid
);
alter table public.lr_invitations enable row level security;
revoke all on public.lr_invitations from public,anon,authenticated;
grant all on public.lr_invitations to service_role;
