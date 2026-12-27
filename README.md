# FLEUR
1. `cp .env.example .env` and put in your Project URL and anon/publishable key (never the service role key).
2. `npm test` (mock database), then `npm run smoke` (your real database). Node 20.6+.
3. `npx vercel` to deploy. In Vercel, add SUPABASE_URL and SUPABASE_ANON_KEY under Settings, Environment Variables, then redeploy.
4. Cancel the SMOKE TEST order later from an admin account with `set_order_status`, or edit it in the Table Editor and restore stock.

## Telegram notifications
1. Run sql/002_notifications.sql in the SQL editor.
2. Create a bot with @BotFather, send it a message, then open https://api.telegram.org/bot<TOKEN>/getUpdates and copy chat.id.
3. Add the four new variables from .env.example to .env and to Vercel. Redeploy.
4. Place a test order, or run `npm run notify`.

Retries run with each new order and once a day (vercel.json). For every 5 minutes, enable pg_cron and pg_net in Supabase and run:

    select cron.schedule('fleur-notify', '*/5 * * * *', $$ select net.http_get(url := 'https://YOUR-SITE/api/notify',
      headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET')) $$);

Status: tables notification_outbox and notification_log.
