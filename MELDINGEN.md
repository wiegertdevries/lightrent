# LightRent | Meldingen

## Activeren

1. Controleer de doelomgeving en maak een herstelpunt. Test eerst op een aparte database met dezelfde tabellen als productie na migratie 005. Voer alleen `supabase/migrations/006_eigenaarsmeldingen.sql` uit. Het bestand in tests is uitsluitend voor een lege testdatabase.
2. Stel in Vercel de volgende servervariabelen in. Gebruik afzonderlijke geheimen voor test en productie. Geef nooit een productie-servicekey aan previews.
   - SUPABASE_SERVICE_ROLE_KEY voor het project dat bij NEXT_PUBLIC_SUPABASE_URL hoort
   - LR_ADMINS met door komma's gescheiden Supabase-gebruikers-ID’s. Deze gebruikers moeten ook de rol admin hebben.
   - VAPID_PUBLIC_KEY en VAPID_PRIVATE_KEY uit `npx web-push generate-vapid-keys`. Bewaar hetzelfde sleutelpaar bij volgende releases. Stel VAPID_SUBJECT in op een mailto-adres van de beheerder.
   - RESEND_API_KEY en LR_FROM voor een geverifieerde afzender bij Resend
   - LR_ORIGIN op https://lightrent.vercel.app of het definitieve HTTPS-domein
   - LR_CRON_SECRET met een willekeurig geheim van minstens 32 bytes
3. Deploy opnieuw. Zet hetzelfde cron-geheim in Supabase Vault onder lr_cron_secret. Controleer het domein in `supabase/ops/notifications-cron.sql` en voer dat script alleen uit voor de bijbehorende omgeving. Het roept de server maximaal eens per minuut aan wanneer werk klaarligt. Controleer mislukte taken met `select channel, count(*) from lr_queue where tries >= 6 group by channel`.
4. Koppel in Admin → Meldingen beheren de labels van de inventaris aan de juiste gebruikers. Controleer ontbrekende en dubbele namen. Gebruik één uniek label per persoon. Activeer de toegestane kanalen. Laat elke eigenaar onder Meldingen → Voorkeuren toestemming geven op elk eigen toestel en het e-mailadres bevestigen. Gebruik geen gedeeld toestel voor push.
5. Test met twee accounts en testmateriaal. Maak een klus aan met gear van de ander, controleer beide kanalen en het openen van de aanvraag. Accepteer een deel, controleer de uitkomst als aanvrager en wijzig de datum. De oude goedkeuring moet verlopen. Verwijder vervolgens eerst het materiaal en daarna bij een nieuwe aanvraag het project. Controleer ook een uitgeschakeld kanaal en een tweede toestel.

## Gedrag

Een opgeslagen koppeling aan een klus geldt als aanvraag, ook bij een optie. Alleen nieuwe gebeurtenissen na koppeling worden verwerkt. Eigen materiaal van de maker wordt overgeslagen. Snelle wijzigingen worden per project, eigenaar en kanaal gebundeld. Beide kanalen werken onafhankelijk. Het bericht bevat geen klant- of materiaalgegevens. Details zijn zichtbaar na inloggen.

Een eigenaar kan een selectie accepteren of alles weigeren en een toelichting toevoegen. De uitkomst staat ook bij de aanvrager onder Meldingen. Dit is een afzonderlijk besluit. De aanvrager verwerkt geweigerde onderdelen zelf in de paklijst en offerte. De bestaande planning blokkeert geen conflicten. Een overdracht van inventarislabels vereist controle van nog openstaande aanvragen.

## Testen

Gebruik `npm run test:db` voor de geïsoleerde PGlite-test of de GitHub-workflow op PostgreSQL 16. Test echte bezorging apart. Voor pauzeren van verzending gebruik je `select cron.unschedule('lr-notifications')`. Beoordeel de wachtrij vóór hervatting.
