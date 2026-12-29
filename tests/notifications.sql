-- Isolated disposable PostgreSQL only
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select '10000000-0000-0000-0000-000000000001'::uuid $$;
create table klussen(id uuid primary key,naam text,bus_ids uuid[],generator_info jsonb,aangemaakt_door uuid,aangemaakt_door_naam text);
create table gear(id uuid primary key,naam text,eigenaar text);
create table bussen(like gear);
create table generators(like gear);
create table accessories(id uuid,naam text,gear_id uuid);
create table klus_gear(klus_id uuid references klussen on delete cascade, gear_id uuid);
create table klus_accessories(klus_id uuid references klussen on delete cascade,accessory_id uuid);
\ir ../supabase/migrations/006_eigenaarsmeldingen.sql
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid();
begin
 insert into auth.users values(a),(b);
 insert into lr_accounts(id,label,allow_mail,mail,allow_push,push) values(a,'A',true,true,true,true),(b,'B',false,true,true,true);
 insert into gear values(g,'Lamp','A');
 insert into bussen values(g,'Bus','B');
 insert into generators values(g,'Generator','B');
 insert into klussen(id,naam,bus_ids,generator_info) values(p,'Test',array[g],jsonb_build_array(jsonb_build_object('generator_id',g)));
 insert into klus_gear values(p,g);
 assert (select count(*)=2 from lr_requests);
 assert (select items ? ('bus:'||g) and items ? ('gen:'||g) and not items ? ('gear:'||g) from lr_requests where owner_id=b);
 assert (select count(*)=3 from lr_queue);
 update lr_requests set state='Geaccepteerd';
 update klussen set naam=naam;
 assert (select bool_and(state='Geaccepteerd') from lr_requests);
 update klussen set naam='Anders';
 assert (select bool_and(state='Open' and revision=2) from lr_requests);
 delete from klus_gear;
 assert (select state='Ingetrokken' from lr_requests where owner_id=a);
 insert into klus_gear values(p,g);
 delete from klussen;
 assert (select count(*)=3 and bool_and(event='Verwijderd') from lr_queue);
 update lr_queue set due=now();
 assert (select count(*)=3 from lr_claim());
 assert (select count(*)=0 from lr_claim());
 assert not has_table_privilege('authenticated','lr_accounts','select');
end $$;
