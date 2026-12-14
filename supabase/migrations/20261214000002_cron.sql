-- Beauty Date · tareas programadas (necesita la extensión pg_cron: Database → Extensions)
-- Recordatorios: cada 15 minutos se preparan los de las citas que empiezan dentro de reminder_hours.
-- Avisos antiguos: se borran a los 90 días.
create extension if not exists pg_cron;
select cron.schedule('bd-recordatorios', '*/15 * * * *', $$select public.queue_reminders()$$);
select cron.schedule('bd-limpiar-avisos', '41 3 * * *', $$delete from public.notifications where created_at < now() - interval '90 days'$$);
