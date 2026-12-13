# XERA1 — Feed algorithm V2

## Status and activation

Work is on branch `feed-algo-v2`. The V2 UI and RPC calls are guarded by
`VITE_FEED_ALGO_V2`; the flag is false unless the build environment sets the
exact string `true`. Keep it off until the migrations below have been reviewed
and applied manually. The application catches RPC failure and falls back to the
legacy Supabase feed. No SQL in this repository is run automatically by the
client or server.

Phases 1–3 are implemented and committed. Phases 4–6 are pending.
Verification for Phase 1: full `npm.cmd test` passed (with temporary dummy
Supabase server env values because several legacy tests import the server);
client lint passed with existing warnings; client build passed with the
existing large-chunk warning. No database connection or SQL execution was used.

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
retries idempotent. Self-target follow/profile events are dropped; self-authored
content events must also be excluded from recommendation scoring because this
RPC intentionally does not bypass the content table's RLS to inspect authors.
Client event values such as visibility, duration, and completion are
self-reported signals, not verified facts. A client can still fabricate them;
the batch bound and rate limit only constrain abuse.

Events older than 90 days are deleted by
`xera1_purge_feed_events_v2()`. The forward migration schedules this daily if
`pg_cron` is installed and permitted; otherwise an operator must schedule the
function externally before enabling V2. Verify that a purge schedule exists.
The matching `.down.sql` unschedules the job where possible and drops only the
objects introduced by the forward migration.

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

## Remaining implementation phases

1. Distribution — deterministic session exploration, author diversity and
   one immutable ordered candidate snapshot paginated in 20-item slices.
2. Reliability — event quotas, retention job, exclusions and explicit fallback.
3. Measurement — feature flag remains off by default; report only measured
   results and do not enable an A/B test unless traffic is sufficient.

## Phase 2 candidate pool

When V2 is explicitly enabled, « Pour vous » builds at most 200 candidates
from bounded batched queries: 80 recent, 35 trending over seven days, 30 matching
local topic seeds, 25 from locally preferred ARCs, 35 from up to 200 recent
follow IDs, and 25 from up to 20 ARCs whose declared professional intent matches
the recruiter's or investor's role. Sources are merged round-robin and
deduplicated so early pools cannot crowd out every later source. Existing RLS
still filters content. Local search tokens are used only as topic candidate
seeds; event telemetry stores only that a search occurred.

Assumptions: `followers.created_at`, `content.tags` as an array compatible with
PostgREST `overlaps`, and `arcs.opportunity_intents`/`arcs.created_at` are
available with the documented types. These are used elsewhere in this codebase
or referenced in the initial request but are not confirmed against the live
catalog. The V2 candidate path is guarded by `VITE_FEED_ALGO_V2` and demo mode
always stays on the legacy path. A failure of an optional candidate source
leaves the remaining sources available; a recent-source failure surfaces to the
feed-level fallback.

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

Fata and paid-plan multipliers retain their exact values as exported
configuration constants: Fata 5, Pro 5, Medium 1.5, Standard 1.125. Score
details (normalized factors, contributions, penalties, multipliers, and final
score) are returned by `rankFeedDetailed`. Set `VITE_FEED_DEBUG=true` in a dev
build to inspect `window.__XERA1_FEED_SCORE_DETAILS__`; the flag has no effect in
production builds.

Phase 3 checks: full `npm.cmd test` passed (9 feed algorithm tests),
`npm.cmd --prefix client run lint` exited 0 with existing warnings, and
`npm.cmd --prefix client run build` exited 0 with the existing >500 kB chunk
warning. Database score parity is not yet present; Phase 4 persists the
client-computed order for stable cursor pages, and V2 remains disabled by
default.

Fata ×5 and plan boosts remain `5`, `5`, `1.5`, and `1.125` as currently
configured. Their behavior is not changed by this implementation.

## Migration order

1. `sql/20261213100000_feed_v2_events.sql`
2. Later feed candidate/scoring migration(s), only after their assumptions are
   checked against the installed schema.

Rollback for step 1:
`sql/20261213100000_feed_v2_events.down.sql`. Disable the V2 flag before any
rollback. Never run the down migration while the V2 client is active.
