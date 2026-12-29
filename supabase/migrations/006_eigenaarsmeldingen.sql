begin;
create table public.lr_accounts (
 id uuid primary key references auth.users on delete cascade,
 label text unique check (label <> ''),
 allow_push boolean not null default false, allow_mail boolean not null default false,
 push boolean not null default false, mail boolean not null default false,
 address text, pending text, token text, sent_at timestamptz, attempts int default 0
);
create table public.lr_devices (
 endpoint text primary key, account uuid references lr_accounts on delete cascade not null,
 keys jsonb not null
);
create table public.lr_requests (
 project uuid not null, owner_id uuid references lr_accounts on delete cascade not null,
 requester uuid, details jsonb not null, items jsonb not null,
 state text not null check(state in ('Open','Geaccepteerd','Aangepast','Geweigerd','Ingetrokken','Verwijderd')),
 accepted text[] not null default '{}', note text not null default '',
 revision int not null default 1, changed timestamptz not null default now(),
 primary key(project,owner_id)
);
create table public.lr_queue (
 id uuid primary key default gen_random_uuid(), project uuid not null,
 recipient uuid references lr_accounts on delete cascade not null,
 channel text not null, event text not null, due timestamptz default now(),
 tries int not null default 0, unique(project,recipient,channel)
);
do $$ declare t text; begin
 foreach t in array array['lr_accounts','lr_devices','lr_requests','lr_queue'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;

create function public.lr_creator() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if tg_op='INSERT' then new.aangemaakt_door:=coalesce(auth.uid(),new.aangemaakt_door);
 else new.aangemaakt_door:=old.aangemaakt_door; new.aangemaakt_door_naam:=old.aangemaakt_door_naam; end if;
 return new;
end $$;
create trigger lr_creator before insert or update on public.klussen for each row execute function public.lr_creator();

-- Snapshot everything in the same transaction, including deletion and the last item removed.
create function public.lr_sync() returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
 pid uuid; k jsonb; info jsonb; r record; prior public.lr_requests;
 actor uuid := auth.uid(); creator uuid; event_name text; gone boolean;
begin
 if tg_table_name='klussen' then pid:=coalesce(new.id,old.id);
 else pid:=coalesce(new.klus_id,old.klus_id); end if;
 select to_jsonb(j) into k from public.klussen j where j.id=pid for update;
 gone:=k is null;
 if gone and tg_table_name<>'klussen' then return null; end if;
 if gone then k:=to_jsonb(old); end if;
 creator:=coalesce(nullif(k->>'aangemaakt_door','')::uuid,actor);
 info:= k - array['updated_at','created_at','aangemaakt_door','aangemaakt_door_naam',
 'offerte_intro','offerte_notities','offerte_status','offerte_geldig_tot','interne_notities','bus_ids','generator_info'];
 -- Store only the visible subset and a fingerprint for detecting other project edits.
 info:=jsonb_build_object('name',k->>'naam','start',k->>'start_datum','end',k->>'eind_datum',
 'location',k->>'locatie','version',md5(info::text));
 for r in
 with assets as (
 select 'gear:'||g.id code,g.naam,g.eigenaar from public.klus_gear x join public.gear g on g.id=x.gear_id where x.klus_id=pid
 union all select 'acc:'||a.id,a.naam,g.eigenaar from public.klus_accessories x join public.accessories a on a.id=x.accessory_id join public.gear g on g.id=a.gear_id where x.klus_id=pid
 union all select 'bus:'||b.id,b.naam,b.eigenaar from public.bussen b where b.id::text in (select jsonb_array_elements_text(nullif(k->'bus_ids','null')))
 union all select 'gen:'||g.id,g.naam,g.eigenaar from public.generators g where g.id::text in (select v->>'generator_id' from jsonb_array_elements(nullif(k->'generator_info','null')) v)
 )
 select a.*,coalesce(jsonb_object_agg(s.code,s.naam) filter(where s.code is not null),'{}') basket
 from public.lr_accounts a left join assets s on a.label=s.eigenaar and not gone
 where a.label is not null or exists(select 1 from public.lr_requests prev where prev.project=pid and prev.owner_id=a.id) group by a.id
 loop
 select * into prior from public.lr_requests where project=pid and owner_id=r.id;
 if r.basket='{}' and (prior.project is null or prior.state in ('Ingetrokken','Verwijderd')) then continue; end if;
 if prior.project is null and r.id=creator then continue; end if;
 if prior.items=r.basket and prior.details=info and not gone then continue; end if;
 event_name:=case when gone then 'Verwijderd' when r.basket='{}' then 'Ingetrokken'
 when prior.project is null or prior.state='Ingetrokken' then 'Nieuw' else 'Gewijzigd' end;
 insert into public.lr_requests as q(project,owner_id,requester,details,items,state)
 values(pid,r.id,coalesce(prior.requester,creator),info,r.basket,
 case when event_name in ('Nieuw','Gewijzigd') then 'Open' else event_name end)
 on conflict(project,owner_id) do update set details=excluded.details,items=excluded.items,
 state=excluded.state,revision=q.revision+1,changed=now(),accepted='{}',note='';
 if actor is distinct from r.id then
 insert into public.lr_queue as q(project,recipient,channel,event,due)
 select pid,r.id,c,event_name,now()+interval '8 seconds'
 from (values ('mail',r.allow_mail and r.mail),('push',r.allow_push and r.push)) v(c,enabled) where enabled
 on conflict(project,recipient,channel) do update set id=gen_random_uuid(),event=case
 when q.event='Nieuw' and excluded.event='Gewijzigd' then 'Nieuw' else excluded.event end,
 tries=0,due=excluded.due;
 end if;
 end loop;
 return null;
end $$;
revoke all on function public.lr_sync() from public,anon,authenticated;
create trigger lr_project after insert or update or delete on public.klussen for each row execute function public.lr_sync();
create trigger lr_gear after insert or delete or update on public.klus_gear for each row execute function public.lr_sync();
create trigger lr_acc after insert or delete or update on public.klus_accessories for each row execute function public.lr_sync();

create function public.lr_claim() returns setof public.lr_queue language sql security definer set search_path=pg_catalog,public as $$
 update public.lr_queue set tries=tries+1,due=now()+interval '2 minutes' * (tries+1)
 where id in (select id from public.lr_queue where due<=now() and tries<6 order by due limit 12 for update skip locked)
 returning *
$$;
revoke all on function public.lr_claim() from public,anon,authenticated;
grant execute on function public.lr_claim() to service_role;
commit;
