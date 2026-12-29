-- After saving lr_cron_secret in Supabase Vault. No secret goes into version control.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('lr-notifications', '* * * * *', $job$
  select net.http_post(
    url := 'https://lightrent.vercel.app/api/meldingen',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || decrypted_secret),
    body := '{}'::jsonb, timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets where name='lr_cron_secret'
    and exists(select from public.lr_queue where tries<6 and due<=now());
$job$);
