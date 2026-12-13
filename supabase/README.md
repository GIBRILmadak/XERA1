# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Production migrations

The migrations in `migrations/` are the source of truth for database changes.
For the linked project, review the plan with `supabase db push --dry-run`, then
apply approved migrations with `supabase db push`. Do not apply SQL from the
top-level `sql/` directory directly; use that directory for historical design
and rollback references. Feed V2 migrations were reconciled into this
directory after a read-only schema comparison with production.

The production project does not have `pg_cron`. The daily Vercel cron route
invokes both Feed V2 retention RPCs before its other jobs.
