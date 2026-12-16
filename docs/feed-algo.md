# XERA1 — Feed algorithm

## Current behaviour (2026-12-16)

This section describes the code as it is now and prevails over the dated phase
notes below.

- **Everyone gets the ranked pipeline.** `VITE_FEED_ALGO_V2=true` no longer
  selects the algorithm; it only enables the server signals: event recording,
  cross-device profile and seen history, audience reactions and similar tastes.
  On 2026-12-15 the production bundle was built with the flag off. Every server
  signal is optional: if one fails, the others and the local signals are used.
- **Real time spent.** A card reports its duration when it is left, the tab is
  hidden or the page closes. `dwellStrength` compares it to the reading time. A
  mere appearance on screen (`view`) is worth 0.25. A card counts as visible at
  60 %, or when it fills half the screen.
- **Score.** Affinity 12, engagement 6, freshness 5, proof quality 4, regularity
  2. Affinity signals add up, so missing ones do not dilute the others. Interest
  half-life is 7 days. Business multipliers are unchanged.
- **Order.** Unseen posts first, then posts seen in the last 14 days and the
  viewer's own posts older than a day, then quickly skipped posts. Nothing is
  dropped. The two-per-ten author limit relaxes when there are too few authors.
- **Boost cap.** Posts with a combined multiplier of ×3 or more take at most 5 of
  any 10 consecutive slots while other eligible unseen posts remain. The Terms
  state this rule: change both together.
- **Discovery.** About 15 % of slots, drawn in favour of recent, little-viewed
  posts.
- **Newcomers.** The first three posts of a member, for 14 days, get +5 on the base
  score and are drawn four times as often as discoveries. The list comes from
  `xera1_newcomer_posts` (migration `20261216120000_community_replies.sql`), which
  leaves out automated and suspended accounts. Without it, nobody is boosted. The
  Terms state this rule: change both together.
- **Sessions and paging.** Each load or refresh starts a new session and ranks
  again. Pages are read from the order kept in memory, then the feed continues
  chronologically. `feed_v2_snapshots` and `xera1_get_feed_v2_page` are no longer
  called.
- **Migration.** `supabase/migrations/20261215120000_feed_relevance_signals.sql`
  updates the profile and adds `xera1_feed_audience_stats` (at least 5 viewers)
  and `xera1_feed_similar_taste` (at least 2 similar members). It was executed on
  an in-memory PostgreSQL, not on production. Keep its event weights equal to
  `FEED_SIGNAL_WEIGHTS`; a test checks it.

# History

## Status and activation

Work is on branch `feed-algo-v2`. The V2 UI and RPC calls are guarded by
`VITE_FEED_ALGO_V2`; the flag is false unless the build environment sets the
exact string `true`. Keep it off until the migrations below have been reviewed
and applied manually. The application catches RPC failure and falls back to the
legacy Supabase feed. The viewer-profile RPC added in the performance pass is
also called only from this V2 candidate path. No SQL in this repository is run
automatically by the client or server.

## Current visibility multipliers

The tuning on `main` keeps Challenge Fata at ×5, changes an active Pro plan to
×3 for user-authored posts, and gives a paid, active Page Pro verification ×5
for page-authored posts. The Pro and Page Pro multipliers do not stack on one
post. Medium remains ×1.5 and Standard ×1.125. The paid-plan boosts affect the
ranking score; they do not guarantee a fixed number of impressions.

Phases 1–6 are implemented and committed on `feed-algo-v2`. Verification uses
synthetic tests and the repository's client lint/build; no database connection
or SQL execution was used. Full tests need temporary dummy Supabase server env
values because legacy tests import the server.

The schema was not available from the implementation environment. Every
database assumption below is based only on selects and RPC calls already in the
repository; verify it against the live catalog before applying a migration.

## Verified from repository code; not verified against PostgreSQL

- `public.content` is queried with `id`, `user_id`, `created_at`, `is_deleted`,
  `state`, `type`, `views`, `encouragements_count`, `tags`, `arc_id`,
  `day_number`, `is_validated_pro`, `title`, `description`, `media_url`, and
  `media_urls`. The code treats `id`, `user_id`, and ARC/page IDs as UUIDs,
  `created_at` as a timestamp, `tags` and opportunity intents as arrays, and
  `is_deleted` as a boolean.
- `public.followers` is queried with `follower_id` and `following_id` UUIDs.
- Feed cards join `users`, `arcs`, `professional_pages`, and
  `verified_badges`. `arcs` exposes `title`, `stage_level`, and
  `opportunity_intents` in current selects.
- `public.content_encouragements` is used for the viewer's existing likes.
  `toggle_courage(uuid, uuid)` is called with a Supabase Auth user ID.
- The repository migration protects `toggle_courage` by comparing its supplied
  ID to `auth.uid()`. The actual installed definition and grants still need
  verification.
- `increment_views(uuid)` is called by the client but its installed function
  body and grants are not in the checked-in migrations.
- Complete base DDL and RLS for `content`, `followers`, and `feedback_inbox`
  were not found in this checkout. In particular, the report insert's
  `sender_user_id` must be checked against a live `WITH CHECK (sender_user_id =
  auth.uid())` policy before relying on it.

## Phase 1 event contract

The additive table `public.feed_v2_events` stores only authenticated viewer ID,
an idempotency UUID, a tab-scoped session UUID, an allow-listed event type,
optional content/target UUIDs, bounded duration/completion values, and the
server insertion time. It deliberately stores no free-text search query,
location, device fingerprint, or arbitrary JSON metadata. Searches are counted
without retaining their text; the existing on-device search preference remains
local.

The batch RPC derives the viewer from `auth.uid()`, accepts at most 50 entries
per call, serializes the per-user quota check, and rejects more than 120 new
events in one minute. The unique `(viewer_id, event_id)` constraint makes
retries idempotent. Authenticated users have no direct table `INSERT` grant;
the fixed-search-path RPC is the write path. It derives identity from
`auth.uid()`, drops self-target follow/profile events and self-authored content
events, and returns only the inserted count. Client event values such as
visibility, duration, and completion are
self-reported signals, not verified facts. A client can still fabricate them;
the batch bound and rate limit only constrain abuse.

Events older than 90 days are deleted by
`xera1_purge_feed_events_v2()`. Production has no `pg_cron`; the authenticated
daily Vercel cron route invokes both retention functions before its other jobs.
Other environments must schedule both functions before enabling V2. The
matching `.down.sql` unschedules a legacy `pg_cron` job if present and drops
only the objects introduced by the forward migration.

The client records received/visible/engaged views separately, plus video
completion/replay, opens, search occurrence, encouragement changes, bookmarks,
shares, follows, quick skips, hides, and reports. The local preference ledger
uses stable keys for session views and toggleable
encouragement/bookmark/follow actions, so duplicate mounts do not increase
affinity and removals reverse the prior contribution. The server event writer
is best-effort and does not block feed interactions. If the flag is turned on
before the migrations exist, RPC errors are logged and the legacy feed remains
available.

The pre-existing local preference aggregates do not identify which old totals
came from a particular like or view. They are retained as-is; only interactions
recorded after this update can be reversed exactly.

## Phase 4 distribution and pagination

`distributeFeed` uses a stable hash of `(session_id, content_id)` to choose
roughly 15% of the candidates from the lower 75% of the ranked pool. No
uncontrolled random source is used. Exploration candidate IDs are exposed in
score details. Distribution applies a strict limit of two posts by an author
in every rolling ten-card window, then prefers different formats, states and
ARCs when eligible candidates allow it. If a candidate pool has too few
authors, the strict author rule can shorten the displayed order.

The first « Pour vous » page creates or reuses a snapshot keyed by authenticated
viewer, tab session, mode and filter. The RPC stores at most 200 ordered UUIDs
for 48 hours and returns 20 at a time. `SECURITY INVOKER` and `content` RLS
filter candidates on creation and on every page read. Deleted or newly
invisible items are skipped while the stored offset still advances, so a page
can contain fewer than 20 cards if visibility changes. The client also reapplies
its local hidden-author/content filters immediately before rendering. Snapshot
data contains only IDs; it is isolated with RLS and cleaned up after expiry.

The client falls back to the legacy recent feed if candidate loading, snapshot
creation or snapshot paging fails. A paging failure restarts from the legacy
feed; a manual refresh or filter change retries V2. The flag is still false by
default. Demo, Recent, Following, state, video and Saved filters keep their
existing paths. Ads remain interleaved after ranking.

The requested first-cohort exposure and adaptive expansion for new posts are
not enabled: this checkout has no verified shared exposure/engagement read
model or traffic baseline to set cohort sizes and expansion thresholds. New
posts enter the bounded recent candidate pool, but their exposure is not
centrally expanded based on measured rates. Set this only after Phase 6 data
and live schema review provide safe thresholds.

Phase 4 migration assumptions: the live `content` table has UUID `id` and
boolean `is_deleted`, authenticated users can select the eligible content rows
through existing RLS, and `auth.users(id)` is the identity reference. The
snapshot table itself is new. Production has no `pg_cron`; the daily Vercel
cron route invokes both cleanup RPCs before its other jobs. The tracked
migrations also formalize the schema that had previously been installed
outside Supabase migration history.
Snapshot retention is 48 hours; event retention remains 90 days.
New snapshots are limited to 10 creations per viewer per hour and 100 unexpired
rows per viewer, with a serialized trigger check. Clients can read only their
own snapshot rows and cannot update or delete them; insert privileges exclude
the expiry fields, which use server defaults. Expired snapshots are removed by
the daily cleanup job.

Phase 4 checks: `npm.cmd test` exited 0 (all suites passed; 12 feed tests),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1, 543.51 kB main
chunk warning). Full tests used the temporary dummy Supabase URL/service key;
the VAPID warning is from the existing placeholder configuration. Tests use
synthetic rankings and static migration contract checks; they do not execute
PostgreSQL or prove the live RLS policies. `psql` is not installed here.

## Phase 5 reliability and anti-abuse

Self-authored content interactions do not change local preferences, and the
event RPC drops self-authored content and self-target events using the
authenticated identity. Event insertion is available only through the fixed
search-path RPC, with a 50-event batch ceiling, idempotency, and a serialized
120-new-event/minute limit. The client queue is capped at 1,200 pending entries;
session and event-ID caches are bounded, and local event detail is pruned after
90 days (600 details maximum).

Snapshot rows are keyed by viewer/session/mode/filter, RLS-scoped, immutable to
the client, limited to 200 IDs, and expire after 48 hours. The insert trigger
allows at most 10 snapshots per hour and 100 rows per viewer. The ordered IDs
remain isolated by viewer. The Home page logs V2 failures, restarts with recent
content, and leaves non-V2 filters on their existing paths.

Mutual-engagement circles and coordinated accounts are not automatically
penalized. Events are client-reported and there is no verified abuse label or
traffic baseline in this checkout; thresholds based on them could suppress
legitimate collaboration. Phase 6 adds aggregate diagnostics only. A database
operator must verify the schema/function owner and policies from the read-only
queries above before applying the `SECURITY DEFINER` event writer.

Phase 5 checks: `npm.cmd test` exited 0 (all suites passed; 13 feed tests),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1, 543.97 kB main
chunk warning). Full tests used the temporary dummy Supabase URL/service key;
the existing placeholder VAPID warning remains. No PostgreSQL instance or
`psql` is available, so migration behavior and rate checks remain unexecuted
against a database.

## Phase 6 measurement

With V2 enabled, the client emits bounded, idempotent timings for candidate
fetches, snapshot pages (including card fetch), full initial feed loads, and
fallbacks. Durations are browser-reported and therefore useful for aggregate
monitoring, not authoritative server timings. No exception text, user IDs,
search strings, or arbitrary metadata are included in these telemetry events.

`xera1_feed_v2_metrics(p_since)` returns aggregate counts only and is executable
by `service_role` only. Its window is clamped to the latest 90 days. It reports
engaged views, video completion, encouragement/bookmark/follow changes, hides
and reports, delivered authors, content published in the seven days before
delivery, client latency percentiles, and fallback counts. `delivered_authors`
counts distinct authors observed in delivered events; `new_content_delivered`
is a publication-age proxy, not new-author exposure. The creator return metric
counts publishers with any recorded activity within seven days of a publication
in the matured cohort; it is a return proxy, not proof that a creator returned
to publish again.

Two abuse indicators are diagnostic aggregates: bidirectional pairs with at
least five follow/encouragement events in each direction, and viewer-minute
buckets with at least 100 accepted events. They do not reveal account IDs and
do not trigger automatic suppression. Self-reported events can be fabricated;
review the metrics with the live schema and enough traffic before setting any
policy. No baseline/control assignment or A/B test is implemented, and no
ranking gains are claimed.

Read a fourteen-day aggregate after applying all migrations with:
`SELECT public.xera1_feed_v2_metrics(now() - interval '14 days');`
The longer window lets the seven-day publisher-return cohort mature.
Run it in a trusted SQL editor context with the required function privilege.
The optional operator-only duration report is:
`SELECT public.xera1_feed_v2_watch_metrics(now() - interval '14 days');`
Event, snapshot, and viewer-profile RPC calls are made only by the
`VITE_FEED_ALGO_V2` path; turning the flag on requires a frontend rebuild. Keep
it unset (or anything other than the string `true`) for the legacy feed.
Aggregate metric functions are operator-only and are not called by the client.

The metrics scan uses the existing `created_at` event index. No additional
index was added without live row counts and an `EXPLAIN (ANALYZE, BUFFERS)`.
The migration contract test checks grants and expected metric names, but it does
not execute PostgreSQL.

Phase 6 checks: `npm.cmd test` exited 0 (all suites passed; 16 feed tests,
including legacy fallback and snapshot order),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1, 543.97 kB main
chunk warning). The full test command used temporary dummy Supabase server
values and printed the existing placeholder VAPID warning. No migration or
remote database query was executed.

## Phase 2 candidate pool

When V2 is explicitly enabled, « Pour vous » builds at most 200 candidates
from bounded batched queries: up to 80 recent, 35 trending over seven days, 30
matching tag seeds, 25 from preferred ARCs, 35 from up to 200 recent follow
IDs, 35 from up to 20 followed or positively preferred pages, and 25 from up to
20 ARCs whose declared professional intent matches the recruiter's or
investor's role. Actual combined candidates are capped at 200. Sources are
merged round-robin and deduplicated so early pools cannot crowd out every later
source. Existing RLS still filters content. Tag, ARC, and page seeds can use
the cross-device profile from Phase 10; local search tokens remain device-local
and event telemetry stores only that a search occurred.

Assumptions: `followers.created_at`, `content.tags` as an array compatible with
PostgREST `overlaps`, and `arcs.opportunity_intents`/`arcs.created_at` are
available with the documented types. These are used elsewhere in this codebase
or referenced in the initial request but are not confirmed against the live
catalog. Phase 10 adds event-backed tags, ARCs, and page interests to those
candidate seeds. The V2 candidate path is guarded by `VITE_FEED_ALGO_V2` and
demo mode always stays on the legacy path. A failure of an optional candidate
source leaves the remaining sources available; a recent-source or viewer
profile failure surfaces to the feed-level fallback.

Phase 2 checks: full `npm.cmd test` passed (including six feed algorithm tests),
`npm.cmd --prefix client run lint` exited 0 with existing warnings, and
`npm.cmd --prefix client run build` exited 0 with the existing >500 kB chunk
warning. Database query behavior remains unverified until tested against the
live schema, which must happen before the feature flag is enabled.

## Phase 3 score

V2 uses configured 72-hour freshness and preference half-lives. Its
deterministic base score is the weighted sum of normalized affinity, smoothed
engagement, proof quality, freshness, and regularity, minus bounded penalties.
Starting factor weights are 8, 6, 6, 4, and 3 respectively. Engagement counts
use a Beta prior (2 positive / 20 observations) and blend with recent local
content events. Affinity uses bounded preferences for type, state, author,
tags/search tokens, ARC, follow status, and allowed professional intent.
Quick skips and repeated exposure add bounded penalties; invalid or absent
values map to finite defaults. Follower counts and revenue are not read by the
score.

At the original Phase 3 implementation, the configured multipliers were Fata
5, Pro 5, Medium 1.5, and Standard 1.125. The current tuning is listed above.
Score details (normalized factors, contributions, penalties, multipliers, and
final score) are returned by `rankFeedDetailed`. Set `VITE_FEED_DEBUG=true` in a
dev build to inspect `window.__XERA1_FEED_SCORE_DETAILS__`; the flag has no
effect in production builds.

Phase 3 checks: full `npm.cmd test` passed (9 feed algorithm tests),
`npm.cmd --prefix client run lint` exited 0 with existing warnings, and
`npm.cmd --prefix client run build` exited 0 with the existing >500 kB chunk
warning. Database score parity is not yet present; Phase 4 persists the
client-computed order for stable cursor pages, and V2 remains disabled by
default.

Fata remains ×5. The later tuning changes the Pro multiplier from ×5 to ×3 and
adds a separate ×5 multiplier for active Page Pro verification. Medium remains
×1.5 and Standard ×1.125.

## Migration order

1. `supabase/migrations/20261213140001_feed_v2_events.sql`
2. `supabase/migrations/20261213140002_feed_v2_snapshots.sql`
3. `supabase/migrations/20261213140003_feed_v2_metrics.sql`
4. `supabase/migrations/20261213140004_feed_v2_profile.sql`
5. `supabase/migrations/20261213140005_feed_v2_watch_metrics.sql` (optional; operator diagnostics)

Roll back in reverse order after disabling the V2 flag:

1. `sql/20261213140000_feed_v2_watch_metrics.down.sql`
2. `sql/20261213130000_feed_v2_profile.down.sql`
3. `sql/20261213120000_feed_v2_metrics.down.sql`
4. `sql/20261213110000_feed_v2_snapshots.down.sql`
5. `sql/20261213100000_feed_v2_events.down.sql`

These forward migrations were checked against production's schema, RLS and
function grants on 2026-12-13. Do not run rollback SQL while a V2 client is
active.

## Read-only live-schema audit queries

These reusable read-only queries inspect the core tables and policies that
Feed V2 reads. The 2026-12-13 production audit also compared the Feed V2 tables,
constraints, RLS policies, function definitions and grants. The queries do not
change data or schema.

```sql
-- Columns, exact types, nullability, defaults and generated expressions.
SELECT table_name, ordinal_position, column_name, data_type, udt_name,
       is_nullable, column_default, is_generated, generation_expression
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = ANY (ARRAY[
      'content', 'followers', 'feedback_inbox', 'users', 'arcs',
      'professional_pages', 'verified_badges', 'content_encouragements',
      'arc_milestone_validations'
  ])
ORDER BY table_name, ordinal_position;

-- Primary/unique/foreign/check constraints and their exact definitions.
SELECT t.relname AS table_name, c.conname, c.contype,
       pg_get_constraintdef(c.oid, true) AS definition
FROM pg_catalog.pg_constraint c
JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname = ANY (ARRAY[
      'content', 'followers', 'feedback_inbox', 'users', 'arcs',
      'professional_pages', 'verified_badges', 'content_encouragements',
      'arc_milestone_validations'
  ])
ORDER BY t.relname, c.conname;

-- Index definitions, including partial predicates and uniqueness.
SELECT tablename, indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
      'content', 'followers', 'feedback_inbox', 'users', 'arcs',
      'professional_pages', 'verified_badges', 'content_encouragements',
      'arc_milestone_validations'
  ])
ORDER BY tablename, indexname;

-- RLS enabled/forced state and all policies.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = ANY (ARRAY[
      'content', 'followers', 'feedback_inbox', 'users', 'arcs',
      'professional_pages', 'verified_badges', 'content_encouragements',
      'arc_milestone_validations'
  ])
ORDER BY c.relname;

SELECT schemaname, tablename, policyname, permissive, roles,
       cmd, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
      'content', 'followers', 'feedback_inbox', 'users', 'arcs',
      'professional_pages', 'verified_badges', 'content_encouragements',
      'arc_milestone_validations'
  ])
ORDER BY tablename, policyname;

-- Table grants to roles (including authenticated, anon and service_role).
SELECT grantee, table_name, privilege_type, is_grantable
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = ANY (ARRAY[
      'content', 'followers', 'feedback_inbox', 'users', 'arcs',
      'professional_pages', 'verified_badges', 'content_encouragements',
      'arc_milestone_validations'
  ])
ORDER BY table_name, grantee, privilege_type;

-- Installed function definitions, owners, SECURITY DEFINER state and ACLs.
SELECT n.nspname AS schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) AS arguments,
       pg_get_function_result(p.oid) AS result,
       pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS security_definer,
       p.proacl AS acl, pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = ANY (ARRAY['increment_views', 'toggle_courage'])
ORDER BY p.proname, arguments;
```

At minimum, verify `content.id`/`content.user_id`/`content.is_deleted` types,
the snapshot RPC's need to select `content` through authenticated RLS,
`feedback_inbox` sender checks, and the installed `increment_views` and
`toggle_courage` bodies/grants. The implementation has not been validated
against those live results.

## Phase 7 — signal correctness

The first hardening pass corrects three ranking-signal issues without changing
the configured Fata or plan multipliers. Stored per-interaction events now keep
their original bounded weight; ranking applies one 72-hour half-life based on
the event timestamp. Aggregate preference maps still decay on the existing
three-hour update cadence. On first load, older local preference records are
upgraded to event-decay version 2 by approximately restoring the decay applied
by earlier versions, using their saved `updatedAt` and event timestamps. This
cannot recover precision already lost in old browser state.

Preference pruning now keeps the strongest positive and negative values by
absolute magnitude, with a stable key tie-break. Topic candidate seeds add tag
and search preferences rather than allowing search entries to overwrite tag
weights. Event reversals subtract the event's currently decayed contribution so
removing an old bookmark or encouragement does not erase newer affinity.

Phase 7 checks: `npm.cmd test` exited 0 (all suites passed; 18 feed tests),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1; main chunk warning).
The full test run used dummy Supabase server values and printed the existing
placeholder VAPID warning. At Phase 7, server events did not yet provide
cross-device ranking features; Phase 10 below adds a bounded viewer-profile
RPC. No production lift is claimed.

## Phase 8 — consumption and page identity

Video playback now records local preference signals at 25%, 50%, and 75%
completion, once per playback cycle, in addition to the existing completion
signal. Progress events are local-only; the server event schema is unchanged.
Page-authored content and linked page ARCs now contribute to a separate page
affinity, and the diversity author key uses `page_id` for PAGE_PRO posts instead
of the publishing user's account. Following or unfollowing a page updates the
local page preference ledger after the database operation succeeds.

The V2 candidate pool adds up to 35 recent posts from pages the viewer follows
or has positively engaged with. It obtains followed page IDs from
`page_followers(user_id, page_id)`; this table's live RLS and types have not been
verified here. If that optional query fails, other candidate sources continue
to work. At Phase 8, page post interactions remained in local browser
preferences; cross-device page affinity is added in Phase 10 below.

Phase 8 checks: `npm.cmd test` exited 0 (all suites passed; 19 feed tests),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1; main chunk warning).
The full test run used dummy Supabase server values and printed the existing
placeholder VAPID warning. No new SQL was created or applied.

## Phase 9 — recoverable event delivery

Feed telemetry now uses a per-viewer browser outbox capped at 1,200 validated
events. Events survive reloads, are removed only after a successful RPC response,
and are retried with exponential backoff up to eight attempts. Expired outbox
events are discarded after the existing 90-day retention window. Queues remain
separate by authenticated user and only the current Supabase session's queue is
sent. Auth changes resume delivery for the newly active viewer. Repeated
encouragement, bookmark, and follow state transitions receive a fresh event ID
so a like/unlike/like sequence in one session is not collapsed into one event.

The SQL schema and event RPC are unchanged. Browser storage can still be cleared
or unavailable, and client events remain self-reported; the outbox improves
delivery reliability but does not make the signals authoritative.

Phase 9 checks: `npm.cmd test` exited 0 (all suites passed; 21 feed tests),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1; main chunk warning).
The full test run used dummy Supabase server values and printed the existing
placeholder VAPID warning. No database query or migration was executed.

## Phase 10 — bounded cross-device profile

The V2 candidate loader reads event-backed author, page, ARC, type, state, and
tag affinities through `xera1_get_feed_v2_profile`. The RPC is `SECURITY
INVOKER`, requires `auth.uid()`, and reads only rows visible through the event
table's authenticated RLS policy. It uses at most the newest 500 events by
default (caller limit clamped to 1–1,000), ignores events older than 90 days,
applies a 72-hour half-life, resolves the latest bookmark/encouragement/follow
toggle, and returns at most 150 authors, 100 pages, 100 ARCs, 50 types, 50
states, and 100 tags. Scores are clamped to [-100, 100]. No search text is
stored or returned. The RPC cannot provide features for content hidden by the
caller's current `content` RLS.

Server features replace overlapping local aggregate values instead of being
added to them, preventing the same event from counting twice after delivery.
Local query tokens and per-content event signals remain device-local. The
candidate pool uses server tag, ARC, and page interests in its optional query
groups. If this required profile RPC fails, the V2 loader reports failure and
the existing Home fallback loads the legacy feed.

The migration assumes `content` has the repository-used `page_id`, `arc_id`,
`type`, `state`, and array-compatible `tags` columns and that authenticated RLS
permits the viewer's read of their interacted content. The implementation has
not been parsed or run by PostgreSQL here; static tests check the function
contract only. Review this SQL against the live schema before applying it. No
remote query or migration was run. The matching down migration drops only this
RPC and must be applied after disabling the V2 flag.

This pass also fixes local page-affinity decay, which was missing from the
three-hour aggregate decay map despite other preference dimensions decaying.
The regression test checks one 72-hour half-life.

Phase 10 checks: `npm.cmd test` exited 0 (all suites passed; 24 feed tests,
using `SUPABASE_URL=https://test.supabase.co` and a dummy service key),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1; 546.51 kB main
chunk warning). The test import prints the existing placeholder VAPID warning.
SQL runtime/RLS behavior remains unverified; no production ranking lift is
claimed. No migration or remote database call was executed.

## Performance follow-up — age-aware engagement confidence

Aggregate encouragements are capped at the observed view count, so an
inconsistent or inflated reaction counter cannot outrank every candidate.
Engagement uses the existing Beta prior (2 positives / 20 impressions), with
the effective lifetime views and reactions decaying together over a configured
168-hour half-life based on post age. This shrinks old aggregate rates toward
the prior as evidence gets stale; it does not pretend that the schema has
time-stamped impressions. Viewer-specific event signals still use their own
72-hour event decay. Fata ×5 remains unchanged. The current plan multipliers are
Pro ×3, Medium ×1.5, Standard ×1.125, and Page Pro verification ×5.

Tests compare same-rate fresh and old content, verify that reactions above view
count are capped, and reassert deterministic ordering and the configured
business multipliers. The age-based decay is an initial calibration proxy, not
a measured production optimum; impression-level engagement timestamps and a
controlled online experiment are needed to tune it.

The distribution stage now suppresses candidates whose decayed quick-skip
penalty is at least 1. A single skip starts at 4 and falls below that threshold
after about six days with the configured 72-hour half-life; repeated skips are
bounded. Diversity chooses a different format only when its score is within
8% (or 0.75 points) of the best eligible candidate, so format variety cannot
silently replace a much more relevant post. The hard two-per-creator/page limit
per rolling ten-card window is unchanged.

Engagement calibration checks: `npm.cmd test` exited 0 (all suites passed; 24
feed tests, using dummy Supabase server values),
`npm.cmd --prefix client run lint` exited 0 (22 existing warnings), and
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1; 546.65 kB main chunk
warning). The existing placeholder VAPID warning remains in the test run.

## Offline evaluation and online measurement

Run `npm.cmd run eval:feed-v2` for the deterministic 40-item labeled fixture.
It prints NDCG@10, precision/recall@10, creator coverage, freshness, type
diversity, negative-feedback suppression, and professional-page exposure, next
to a simple lifetime-view popularity baseline. The fixture encodes one
investor's saved topic, followed page, quick skip, and known relevant items;
its labels are synthetic and intentionally exercise those signals. The current
run reports V2 NDCG@10 0.9533, precision@10 1.00, recall@10 0.5556, freshness
within seven days 1.00, 9/35 candidate creators/pages covered (25.7%), two
distinct formats, no skipped item in the top ten, and 20% professional-page
exposure. The popularity baseline reports NDCG@10 0 and precision@10 0 on this
fixture, with slightly higher creator coverage (10/35) and three formats.
This is a regression fixture, not a representative offline quality estimate;
its labels and baseline are not independent production data, and it does not
compare against the legacy V1 feed.

No A/B assignment or production lift measurement exists yet. Before comparing
V1 and V2, use a stable viewer-level holdout with comparable exposure windows,
pre-register qualified watch time per visible impression as the primary metric,
and monitor hide/quick-skip/report rates, creator and page coverage, new-creator
exposure, fallback rate, and p95 feed latency as guardrails. Break out cold
start, professional-page, recruiter, and investor cohorts; use confidence
intervals and a pre-set stopping rule. Current client-reported events can guide
direction but are not authoritative labels. Do not claim a TikTok-level match
or production gain from these synthetic results.

The existing aggregate metrics RPC does not yet report engaged-view duration,
so the proposed watch-time primary metric cannot currently be read as a cohort
comparison. Phase 6 adds a bounded, aggregate-only duration RPC for operators;
stable V1/V2 assignment and cohort-specific reporting remain future work.

Offline evaluation checks: `npm.cmd test` exited 0 (all suites passed; 24
algorithm tests plus one labeled evaluation test, using dummy Supabase server
values), `npm.cmd --prefix client run lint` exited 0 (22 existing warnings),
`npm.cmd --prefix client run build` exited 0 (Vite 8.2.1; 547.07 kB main chunk
warning), and `npm.cmd run eval:feed-v2` exited 0 with the metrics above. The
full test run emitted the existing placeholder VAPID warning.

## Performance follow-up — watch-time diagnostics

The optional `xera1_feed_v2_watch_metrics(timestamptz)` function returns only
aggregate visible/engaged counts, engaged-view duration total/average/median/p95,
the engaged duration per visible event, five-second engaged views, and video
completion/watch-duration aggregates. The input window is clamped to 90 days.
It is `SECURITY DEFINER`, returns no viewer/content identifiers, and is
executable only by `service_role`. It does not perform cohort assignment or
prove watch-time causality; the durations are client-reported. Apply it after
the event table migration if operator reporting is needed. Its down migration
drops only this function.

Watch-time diagnostics checks: the SQL contract test verifies the aggregate
fields, retention clamp, service-role-only grant, and matching rollback. The
SQL has not been executed against PostgreSQL, and no database migration was
applied. The full `npm.cmd test` exited 0 (all suites passed; 25 feed algorithm
tests plus one offline evaluation test), `npm.cmd --prefix client run lint`
exited 0 (22 existing warnings), and `npm.cmd --prefix client run build` exited
0 (Vite 8.2.1; 547.07 kB main chunk warning). `npm.cmd run eval:feed-v2` exited
0 with NDCG@10 0.9533 and precision@10 1.00 on the synthetic fixture. The test
run emitted the existing placeholder VAPID warning.
