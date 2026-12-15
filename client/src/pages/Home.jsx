import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import ContentCard from '../components/ContentCard';
import AdCard from '../components/AdCard';
import { Avatar, CardSkeleton, EmptyState, IconLink } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { fetchEncouraged, fetchFeed, fetchFollowing } from '../services/data';
import { useUnread } from '../hooks/useUnread';
import Landing from './Landing';
import LiveRail from '../components/LiveRail';
import Announcements from '../components/Announcements';
import { distributeFeed, rankFeedDetailed } from '../services/feedAlgo';
import { loadBadgeSets } from '../services/badges';
import { countNewer, feedPrefs, fetchActiveAds, fetchFeedByIds, fetchFeedPage, fetchFeedV2SnapshotPage, fetchForYouCandidates, fetchSavedContent, interleaveAds } from '../services/feed';
import { FEED_ALGO_V2_ENABLED, getFeedEventId, getFeedSessionId, queueFeedEvent } from '../services/feedEvents';
import { runFeedWithFallback } from '../services/feedFallback';
import { isFeedScrollTrackingActive, pauseFeedScrollTracking, readFeedScrollPosition, readFeedView, resumeFeedScrollTracking, saveFeedScrollPosition, saveFeedView } from '../services/feedViewState';
import { displayName } from '../lib/format';
import NativeHome, { NativeWelcome } from './NativeHome';
import BrandLoader from '../components/BrandLoader';

/** Filtres du fil. `ranked` : classé par l'algorithme XERA1 (sinon chronologique). */
const FILTERS = [
  { key: 'all', label: 'Pour vous', icon: 'dynamic_feed', ranked: true },
  { key: 'recent', label: 'Récent', icon: 'schedule' },
  { key: 'following', label: 'Abonnements', icon: 'group', auth: true },
  { key: 'success', label: '#Victoire', icon: 'trending_up' },
  { key: 'failure', label: '#Bloqué', icon: 'report' },
  { key: 'pause', label: '#Pause', icon: 'pause_circle' },
  { key: 'video', label: 'Vidéos', icon: 'movie' },
  { key: 'saved', label: 'Enregistrés', icon: 'bookmark', auth: true },
];
const PAGE = 20;
const FEED_WINDOW_SIZE = 19;
const FEED_CONTENT_CACHE_SIZE = 32;
const FEED_ROW_GAP = 14;
const ESTIMATED_POST_HEIGHT = 620;
const ESTIMATED_AD_HEIGHT = 360;

function feedReference(content) {
  return { id: content.id, user_id: content.user_id, created_at: content.created_at, type: content.type };
}

function hasFeedDetails(content) {
  return Boolean(content && typeof content === 'object' && ('title' in content || 'description' in content || 'media_url' in content || 'users' in content));
}

function createContentCache(contents = []) {
  return Object.fromEntries(contents.slice(0, FEED_CONTENT_CACHE_SIZE).map((content) => [content.id, content]));
}

function extendContentCache(cache, contents) {
  const merged = { ...cache };
  contents.forEach((content) => { merged[content.id] = content; });
  const entries = Object.entries(merged).slice(-FEED_CONTENT_CACHE_SIZE);
  return Object.fromEntries(entries);
}

function estimatedRowHeight(row) {
  return row.kind === 'ad' ? ESTIMATED_AD_HEIGHT : ESTIMATED_POST_HEIGHT;
}

function FeedRows({ rows, contentCache, rowHeights, initialStart, restoreScrollTop, onRangeChange, onHeightsChange, onNeedContent, renderRow }) {
  const listRef = useRef(null);
  const [range, setRange] = useState(() => {
    const start = Math.max(0, Math.min(initialStart || 0, Math.max(0, rows.length - FEED_WINDOW_SIZE)));
    return { start, end: Math.min(rows.length, start + FEED_WINDOW_SIZE) };
  });
  const rangeRef = useRef(range);
  const frame = useRef(0);
  const restorePending = useRef(restoreScrollTop !== null);

  const layout = useMemo(() => {
    const offsets = [];
    let total = 0;
    rows.forEach((row, index) => {
      offsets.push(total);
      total += Number(rowHeights[row.key]) || estimatedRowHeight(row);
      if (index < rows.length - 1) total += FEED_ROW_GAP;
    });
    return { offsets, total };
  }, [rows, rowHeights]);

  const updateRange = useCallback(() => {
    const list = listRef.current;
    if (!list || !rows.length) return;
    if (restorePending.current && Math.abs(window.scrollY - restoreScrollTop) > 1) return;
    restorePending.current = false;
    const listTop = list.getBoundingClientRect().top + window.scrollY;
    const midpoint = Math.max(0, window.scrollY + window.innerHeight / 2 - listTop);
    let low = 0;
    let high = layout.offsets.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (layout.offsets[middle] <= midpoint) low = middle;
      else high = middle - 1;
    }
    const start = Math.max(0, Math.min(low - Math.floor(FEED_WINDOW_SIZE / 2), rows.length - FEED_WINDOW_SIZE));
    const next = { start, end: Math.min(rows.length, start + FEED_WINDOW_SIZE) };
    if (next.start !== rangeRef.current.start || next.end !== rangeRef.current.end) {
      rangeRef.current = next;
      setRange(next);
      onRangeChange(next.start);
    }
  }, [layout.offsets, onRangeChange, restoreScrollTop, rows.length]);

  const scheduleRangeUpdate = useCallback(() => {
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      updateRange();
    });
  }, [updateRange]);

  useEffect(() => {
    window.addEventListener('scroll', scheduleRangeUpdate, { passive: true });
    window.addEventListener('resize', scheduleRangeUpdate);
    return () => {
      window.removeEventListener('scroll', scheduleRangeUpdate);
      window.removeEventListener('resize', scheduleRangeUpdate);
      if (frame.current) window.cancelAnimationFrame(frame.current);
    };
  }, [scheduleRangeUpdate]);

  useLayoutEffect(() => {
    updateRange();
  }, [updateRange]);

  useEffect(() => {
    if (restoreScrollTop === null) return;
    if (Math.abs(window.scrollY - restoreScrollTop) <= 1) restorePending.current = false;
    updateRange();
  }, [restoreScrollTop, updateRange]);

  useEffect(() => {
    const missingIds = rows
      .slice(range.start, range.end)
      .filter((row) => row.kind === 'post' && !contentCache[row.content.id])
      .map((row) => row.content.id);
    if (missingIds.length) onNeedContent(missingIds);
  }, [contentCache, onNeedContent, range.end, range.start, rows]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !('ResizeObserver' in window)) return undefined;
    const observer = new ResizeObserver((entries) => {
      const nextHeights = { ...rowHeights };
      let changed = false;
      let scrollAdjustment = 0;
      for (const entry of entries) {
        const index = Number(entry.target.dataset.feedIndex);
        const row = rows[index];
        if (!row) continue;
        const height = entry.target.getBoundingClientRect().height;
        const previous = Number(nextHeights[row.key]) || estimatedRowHeight(row);
        if (height <= 0 || Math.abs(height - previous) < 1) continue;
        if (entry.target.getBoundingClientRect().bottom <= 0) scrollAdjustment += height - previous;
        nextHeights[row.key] = height;
        changed = true;
      }
      if (changed) {
        onHeightsChange(nextHeights);
        if (scrollAdjustment) window.scrollBy(0, scrollAdjustment);
      }
    });
    list.querySelectorAll('[data-feed-index]').forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [onHeightsChange, range.end, range.start, rowHeights, rows]);

  return (
    <div ref={listRef} className="feed-list feed-list--virtual" style={{ display: 'block', position: 'relative', height: layout.total }}>
      {rows.slice(range.start, range.end).map((row, offset) => {
        const index = range.start + offset;
        return (
          <div
            key={row.key}
            data-feed-index={index}
            className="feed-window-item"
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${layout.offsets[index]}px)` }}
          >
            {renderRow(row, index)}
          </div>
        );
      })}
    </div>
  );
}

function rankCandidates(items, context) {
  const result = rankFeedDetailed(items, context);
  if (import.meta.env.DEV && import.meta.env.VITE_FEED_DEBUG === 'true') {
    globalThis.__XERA1_FEED_SCORE_DETAILS__ = result.details;
  }
  return result.items;
}

const feedClock = () => globalThis.performance?.now?.() ?? Date.now();

function recordFeedTiming(userId, sessionId, eventType, scope, startedAt) {
  const durationMs = Math.max(0, Math.round(feedClock() - startedAt));
  queueFeedEvent(userId, {
    event_type: eventType,
    session_id: sessionId,
    event_id: getFeedEventId(userId, sessionId, eventType, scope),
    duration_ms: durationMs,
  });
}

export default function Home() {
  const { user: me, loading } = useAuth();
  if (loading) return <main className="main app-loading"><BrandLoader label="Connexion à XERA1…" /></main>;
  if (Capacitor.isNativePlatform()) return me ? <NativeHome user={me} feed={<Feed key={me.id} embedded />} /> : <NativeWelcome />;
  if (!me) return <Landing />;
  return <Feed key={me.id} />;
}

/** Bloc « Quoi de neuf ? » en tête du fil (façon LinkedIn, vocabulaire XERA1). */
function Composer({ user }) {
  return (
    <section className="card feed-composer">
      <div className="feed-composer-top">
        <Link to={`/u/${user.id}`} aria-label="Mon profil">
          <Avatar user={user} size={46} />
        </Link>
        <Link to="/creer/preuve" className="feed-composer-input">
          <span>Qu’avez-vous construit aujourd’hui, {displayName(user).split(' ')[0]} ?</span>
        </Link>
      </div>
      <div className="feed-composer-actions">
        <Link to="/creer/preuve" className="feed-composer-action is-success">
          <Icon name="trending_up" /> Preuve du jour
        </Link>
        <Link to="/creer/preuve" className="feed-composer-action is-media">
          <Icon name="photo_library" /> Photo / vidéo
        </Link>
        <Link to="/creer/arc" className="feed-composer-action is-arc">
          <Icon name="flag" /> Nouvel ARC
        </Link>
        <Link to="/live/nouveau" className="feed-composer-action is-live">
          <Icon name="live_tv" /> Live
        </Link>
      </div>
    </section>
  );
}

function Feed({ embedded = false }) {
  const { user } = useAuth();
  const userId = user?.id;
  const { toast } = useUi();
  const unread = useUnread(user);
  const initialView = useRef(readFeedView(userId)).current;
  const canRestoreView = Array.isArray(initialView?.items) && FILTERS.some(({ key }) => key === initialView.filter);
  const initialItems = useRef(canRestoreView ? initialView.items.map(feedReference) : null).current;
  const initialContentCache = useRef(canRestoreView
    ? initialView.contentCache && typeof initialView.contentCache === 'object' && !Array.isArray(initialView.contentCache)
      ? Object.fromEntries(Object.entries(initialView.contentCache).slice(-FEED_CONTENT_CACHE_SIZE))
      : createContentCache(initialView.items.filter(hasFeedDetails))
    : {}).current;
  const [filter, setFilter] = useState(canRestoreView ? initialView.filter : 'all');
  const [items, setItems] = useState(initialItems);
  const [contentCache, setContentCache] = useState(initialContentCache);
  const [cursor, setCursor] = useState(canRestoreView ? initialView.cursor : null);
  const [hasMore, setHasMore] = useState(canRestoreView ? initialView.hasMore : false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [encouraged, setEncouraged] = useState(new Set());
  const [ads, setAds] = useState(canRestoreView ? initialView.ads || [] : []);
  const [hiddenAds, setHiddenAds] = useState(() => new Set(canRestoreView ? initialView.hiddenAdIds || [] : []));
  const [rowHeights, setRowHeights] = useState(canRestoreView ? initialView.rowHeights || {} : {});
  const [windowStart, setWindowStart] = useState(canRestoreView ? initialView.windowStart || 0 : 0);
  const [fresh, setFresh] = useState(canRestoreView ? initialView.fresh || 0 : 0);
  const [reload, setReload] = useState(0);
  const followed = useRef([]);
  const feedSnapshot = useRef(canRestoreView ? initialView.snapshot || null : null);
  const v2Fallback = useRef(false);
  const previousFilter = useRef(filter);
  const restoringView = useRef(canRestoreView ? initialView : null);
  const viewReady = useRef(canRestoreView);
  const sentinel = useRef();
  const topRef = useRef();
  const newestAt = useRef(canRestoreView ? initialView.newestAt || null : null);
  const meta = FILTERS.find((f) => f.key === filter) || FILTERS[0];

  /** Retire du fil ce que l'utilisateur a masqué (preuves, auteurs). */
  const visible = useCallback(
    (list) => {
      const hidden = feedPrefs.hidden(userId);
      const muted = feedPrefs.muted(userId);
      return list.filter((c) => !hidden.has(c.id) && !muted.has(c.user_id));
    },
    [userId],
  );

  const withEncouraged = useCallback(
    async (list) => {
      if (!userId || !list.length) return;
      const set = await fetchEncouraged(userId, list.map((c) => c.id));
      setEncouraged((prev) => new Set([...prev, ...set]));
    },
    [userId],
  );
  const pendingContent = useRef(new Set());
  const onRangeChange = useCallback((start) => setWindowStart(start), []);
  const onHeightsChange = useCallback((heights) => setRowHeights(heights), []);
  const loadMissingContent = useCallback(async (ids) => {
    const requested = [...new Set(ids)]
      .filter((id) => !contentCache[id] && !pendingContent.current.has(id))
      .slice(0, FEED_WINDOW_SIZE);
    if (!requested.length) return;
    requested.forEach((id) => pendingContent.current.add(id));
    try {
      const loaded = await fetchFeedByIds(requested);
      const loadedIds = new Set(loaded.map((content) => content.id));
      setContentCache((previous) => extendContentCache(previous, loaded));
      if (loaded.length) withEncouraged(loaded);
      const missing = requested.filter((id) => !loadedIds.has(id));
      if (missing.length) setItems((previous) => (previous || []).filter((item) => !missing.includes(item.id)));
    } catch (error) {
      toast('error', 'Publications indisponibles', error?.message || 'Réessayez dans un instant.');
    } finally {
      requested.forEach((id) => pendingContent.current.delete(id));
    }
  }, [contentCache, toast, withEncouraged]);

  // Publicités XERA1 actives (une fois).
  useEffect(() => {
    if (restoringView.current) return undefined;
    fetchActiveAds().then(setAds).catch(() => setAds([]));
    return undefined;
  }, []);

  useLayoutEffect(() => {
    if (!restoringView.current) return undefined;
    resumeFeedScrollTracking();
    withEncouraged(Object.values(initialContentCache));
    window.scrollTo({ top: readFeedScrollPosition(userId) });
    return undefined;
  }, [initialContentCache, userId, withEncouraged]);

  useEffect(() => {
    resumeFeedScrollTracking();
    const savePosition = () => {
      if (isFeedScrollTrackingActive()) saveFeedScrollPosition(userId, window.scrollY);
    };
    const saveBeforeLinkNavigation = (event) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest('a[href]');
      if (!link) return;
      const destination = new URL(link.href, window.location.href);
      if (destination.origin === window.location.origin && destination.pathname !== window.location.pathname) {
        pauseFeedScrollTracking(userId, window.scrollY);
      }
    };
    const saveBeforeHistoryNavigation = () => {
      if (window.location.pathname !== '/') {
        pauseFeedScrollTracking(userId, readFeedScrollPosition(userId));
      }
    };
    window.addEventListener('scroll', savePosition, { passive: true });
    document.addEventListener('click', saveBeforeLinkNavigation, true);
    window.addEventListener('popstate', saveBeforeHistoryNavigation);
    return () => {
      savePosition();
      window.removeEventListener('scroll', savePosition);
      document.removeEventListener('click', saveBeforeLinkNavigation, true);
      window.removeEventListener('popstate', saveBeforeHistoryNavigation);
    };
  }, [userId]);

  useEffect(() => {
    if (!viewReady.current || !Array.isArray(items)) return;
    saveFeedView(userId, {
      filter,
      items,
      contentCache,
      cursor,
      hasMore,
      snapshot: feedSnapshot.current,
      fresh,
      newestAt: newestAt.current,
      ads,
      hiddenAdIds: [...hiddenAds],
      rowHeights,
      windowStart,
    });
  }, [userId, filter, items, contentCache, cursor, hasMore, fresh, ads, hiddenAds, rowHeights, windowStart]);

  useEffect(() => {
    const cachedIds = new Set(Object.keys(contentCache));
    setEncouraged((previous) => {
      const next = new Set([...previous].filter((id) => cachedIds.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [contentCache]);

  // Première page (à chaque filtre).
  useEffect(() => {
    let alive = true;
    if (restoringView.current && restoringView.current.filter === filter && reload === 0) return undefined;
    restoringView.current = null;
    viewReady.current = false;
    if (previousFilter.current !== filter) {
      previousFilter.current = filter;
      v2Fallback.current = false;
    }
    feedSnapshot.current = null;
    setContentCache({});
    setItems(null);
    setFresh(0);
    setHasMore(false);
    (async () => {
      try {
        let list;
        let raw;
        if (filter === 'saved') {
          raw = await fetchSavedContent(userId);
          list = raw;
        } else if (filter === 'following') {
          followed.current = userId ? await fetchFollowing(userId) : [];
          raw = followed.current.length ? await fetchFeedPage({ userIds: followed.current, limit: PAGE }) : [];
          list = visible(raw);
        } else if (filter === 'all') {
          const loadLegacyForYou = async () => {
            const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
            const [recent, follows, badgeSets, trending] = await Promise.all([
              fetchFeedPage({ limit: 60 }),
              userId ? fetchFollowing(userId) : [],
              loadBadgeSets(),
              fetchFeed({ order: 'top', since: weekAgo, limit: 30 }).catch(() => []),
            ]);
            const fromFollows = follows.length ? await fetchFeedPage({ userIds: follows.slice(0, 200), limit: 30 }).catch(() => []) : [];
            followed.current = follows;
            const pool = [...new Map([...recent, ...trending, ...fromFollows].map((content) => [content.id, content])).values()];
            return { raw: recent, list: rankCandidates(visible(pool), { user, followedIds: new Set(follows), badgeSets }) };
          };

          if (FEED_ALGO_V2_ENABLED && !v2Fallback.current) {
            const v2StartedAt = feedClock();
            const sessionId = getFeedSessionId(userId, 'for_you', 'all');
            const result = await runFeedWithFallback(async () => {
              const candidatesStartedAt = feedClock();
              const [candidatePool, badgeSets] = await Promise.all([fetchForYouCandidates({ userId, user }), loadBadgeSets()]);
              recordFeedTiming(userId, sessionId, 'candidate_fetch', 'candidate-pool', candidatesStartedAt);
              const follows = candidatePool.followingIds;
              followed.current = follows;
              const ranked = rankFeedDetailed(visible(candidatePool.items), {
                user,
                followedIds: new Set(follows),
                followedPageIds: new Set(candidatePool.followingPageIds || []),
                serverProfile: candidatePool.profile,
                badgeSets,
              });
              if (import.meta.env.DEV && import.meta.env.VITE_FEED_DEBUG === 'true') {
                globalThis.__XERA1_FEED_SCORE_DETAILS__ = ranked.details;
              }
              const distributed = distributeFeed(ranked.items, ranked.details, { sessionId });
              const pageStartedAt = feedClock();
              const page = await fetchFeedV2SnapshotPage({
                sessionId,
                mode: 'for_you',
                filter: 'all',
                candidateIds: distributed.items.map((content) => content.id),
                offset: 0,
                limit: PAGE,
              });
              const pageContent = await fetchFeedByIds(page.contentIds);
              recordFeedTiming(userId, sessionId, 'snapshot_page', 'offset:0', pageStartedAt);
              recordFeedTiming(userId, sessionId, 'feed_load', 'initial-load', v2StartedAt);
              const pageList = visible(pageContent);
              return {
                raw: pageContent,
                list: pageList,
                snapshot: { sessionId, nextOffset: page.nextOffset, total: page.total, hasMore: page.hasMore },
              };
            }, loadLegacyForYou, (error) => {
              console.warn('V2 feed snapshot unavailable; falling back to recent posts:', error?.message || 'RPC unavailable');
              recordFeedTiming(userId, sessionId, 'feed_fallback', 'fallback', v2StartedAt);
              feedSnapshot.current = null;
              v2Fallback.current = true;
            });
            ({ raw, list } = result.value);
            if (!result.usedFallback) {
              feedSnapshot.current = result.value.snapshot;
              for (const content of list) {
                queueFeedEvent(userId, {
                  event_type: 'delivered',
                  content_id: content.id,
                  session_id: sessionId,
                  event_id: getFeedEventId(userId, sessionId, 'delivered', content.id),
                });
              }
            }
          } else {
            ({ raw, list } = await loadLegacyForYou());
          }
        } else {
          raw = await fetchFeedPage({ filter: filter === 'recent' ? 'all' : filter, limit: PAGE });
          list = visible(raw);
        }
        if (!alive) return;
        viewReady.current = true;
        setItems(list.map(feedReference));
        setContentCache(createContentCache(list));
        const timestamps = raw.map((content) => content.created_at).filter(Boolean);
        const oldest = timestamps.length ? timestamps.reduce((min, value) => (!min || value < min ? value : min), null) : null;
        newestAt.current = raw.reduce((m, c) => (!m || c.created_at > m ? c.created_at : m), null);
        setCursor(oldest);
        setHasMore(filter !== 'saved' && (feedSnapshot.current ? feedSnapshot.current.hasMore : raw.length >= (filter === 'all' ? 60 : PAGE)));
        withEncouraged(list.slice(0, FEED_CONTENT_CACHE_SIZE));
      } catch {
        if (alive) {
          viewReady.current = true;
          setItems([]);
          toast('error', 'Fil indisponible', 'Vérifiez votre connexion puis réessayez.');
        }
      }
    })();
    return () => {
      alive = false;
    };
    // `user` complet volontairement exclu : seul l'identifiant compte (évite de
    // recharger tout le fil à chaque mise à jour du profil).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, userId, reload]);

  // Pages suivantes (défilement infini).
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || (!cursor && !feedSnapshot.current)) return;
    setLoadingMore(true);
    const v2StartedAt = feedClock();
    const v2SessionId = feedSnapshot.current?.sessionId;
    try {
      if (FEED_ALGO_V2_ENABLED && feedSnapshot.current) {
        const snapshot = feedSnapshot.current;
        const page = await fetchFeedV2SnapshotPage({
          sessionId: snapshot.sessionId,
          mode: 'for_you',
          filter: 'all',
          offset: snapshot.nextOffset,
          limit: PAGE,
        });
        const raw = await fetchFeedByIds(page.contentIds);
        recordFeedTiming(userId, snapshot.sessionId, 'snapshot_page', `offset:${snapshot.nextOffset}`, v2StartedAt);
        const seen = new Set((items || []).map((content) => content.id));
        const next = visible(raw).filter((content) => !seen.has(content.id));
        setItems((prev) => [...(prev || []), ...next.map(feedReference)]);
        setContentCache((prev) => extendContentCache(prev, next));
        const timestamps = [...(items || []), ...raw].map((content) => content.created_at).filter(Boolean);
        setCursor(timestamps.length ? timestamps.reduce((min, value) => (!min || value < min ? value : min), null) : cursor);
        feedSnapshot.current = { ...snapshot, nextOffset: page.nextOffset, total: page.total, hasMore: page.hasMore };
        setHasMore(page.hasMore);
        for (const content of next) {
          queueFeedEvent(userId, {
            event_type: 'delivered',
            content_id: content.id,
            session_id: snapshot.sessionId,
            event_id: getFeedEventId(userId, snapshot.sessionId, 'delivered', content.id),
          });
        }
        withEncouraged(next);
        return;
      }
      const f = filter === 'all' || filter === 'recent' ? 'all' : filter;
      const raw = await fetchFeedPage({ filter: f, before: cursor, limit: PAGE, userIds: filter === 'following' ? followed.current : undefined });
      const seen = new Set((items || []).map((c) => c.id));
      const next = visible(raw).filter((c) => !seen.has(c.id));
      setItems((prev) => [...(prev || []), ...next.map(feedReference)]);
      setContentCache((prev) => extendContentCache(prev, next));
      setCursor(raw[raw.length - 1]?.created_at || null);
      setHasMore(raw.length >= PAGE);
      withEncouraged(next);
    } catch (error) {
      if (feedSnapshot.current) {
        console.warn('V2 feed page unavailable; restarting with recent posts:', error?.message || 'RPC unavailable');
        recordFeedTiming(userId, v2SessionId, 'feed_fallback', 'fallback', v2StartedAt);
        feedSnapshot.current = null;
        v2Fallback.current = true;
        setItems(null);
        setReload((value) => value + 1);
        toast('info', 'Fil actualisé', 'La pagination personnalisée est indisponible ; les publications récentes sont affichées.');
      } else {
        toast('error', 'Chargement impossible', 'Réessayez dans un instant.');
      }
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, cursor, filter, items, userId, visible, withEncouraged, toast]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || !('IntersectionObserver' in window)) return undefined;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && loadMore(), { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore]);

  // Nouvelles preuves publiées pendant la lecture (toutes les 60 s, onglet visible).
  useEffect(() => {
    if (filter === 'saved') return undefined;
    const t = setInterval(async () => {
      if (document.hidden || !newestAt.current) return;
      setFresh(await countNewer(newestAt.current).catch(() => 0));
    }, 60000);
    return () => clearInterval(t);
  }, [filter, items]);

  // Masquer / ne plus voir depuis une carte : on nettoie le reste du fil.
  const onHide = useCallback(
    (content, why) => {
      if (why === 'muted') setItems((prev) => (prev || []).filter((c) => c.user_id !== content.user_id));
      else setItems((prev) => (prev || []).filter((c) => c.id !== content.id));
      setContentCache((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => (
        why === 'muted' ? prev[id].user_id !== content.user_id : id !== content.id
      ))));
    },
    [],
  );

  function showFresh() {
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    v2Fallback.current = false;
    setReload((r) => r + 1);
  }

  function refreshFeed() {
    v2Fallback.current = false;
    setReload((value) => value + 1);
  }

  const rows = useMemo(() => {
    if (!items) return [];
    const liveAds = filter === 'saved' ? [] : ads.filter((a) => !hiddenAds.has(a.id));
    return interleaveAds(items, liveAds);
  }, [items, ads, hiddenAds, filter]);

  const renderRow = useCallback((row, index) => {
    if (row.kind === 'ad') {
      return <AdCard ad={row.ad} onHide={(ad) => setHiddenAds((current) => new Set([...current, ad.id]))} />;
    }
    const content = contentCache[row.content.id];
    if (!content) {
      return (
        <div
          className="feed-window-placeholder"
          style={{ height: rowHeights[row.key] || estimatedRowHeight(row) }}
          role="status"
          aria-label="Chargement de la publication"
        >
          <span className="spinner" />
        </div>
      );
    }
    return <ContentCard content={content} index={index} encouraged={encouraged.has(content.id)} onHide={onHide} />;
  }, [contentCache, encouraged, onHide, rowHeights]);

  const empty = {
    following: ['group_add', 'Rien de neuf chez vos abonnements', 'Suivez des bâtisseurs depuis Explorer pour voir leurs avancées ici.'],
    saved: ['bookmark', 'Aucune preuve enregistrée', 'Touchez l’icône signet d’une preuve pour la retrouver ici.'],
    video: ['movie', 'Aucune vidéo pour le moment', 'Montrez votre projet en mouvement : publiez une preuve vidéo.'],
  }[filter] || ['auto_awesome', 'Aucune preuve pour le moment', 'Soyez le premier à partager votre progression.'];

  const FeedRoot = embedded ? 'div' : 'main';

  return (
    <>
      {!embedded && <TopBar
        brand
        title="Accueil"
        actions={
          <>
            <IconLink to="/explorer" icon="search" label="Rechercher" className="mobile-only" />
            <IconLink to="/notifications" icon="notifications" label="Notifications" badge={unread.notifications} className="mobile-only" />
          </>
        }
      />}
      <FeedRoot className={`feed${embedded ? ' feed--embedded' : ' main'}`}>
        <div ref={topRef} className="feed-head">
          {!embedded && <Composer user={user} />}

          <Link to="/fata" className="fata-strip">
            <img src="/icons/fata.webp" alt="" />
            <div className="grow">
              <strong>Challenge Fata × XERA1</strong>
              <span>Trois actions sur XERA1, 6 mois de Fata Pro et un badge à la clé.</span>
            </div>
            <Icon name="chevron_right" />
          </Link>

          <Announcements />
          <LiveRail />

          <div className="feed-filters">
            <div className="chip-row" role="tablist" aria-label="Filtrer le fil">
              {FILTERS.filter((f) => !f.auth || user).map((f) => (
                <button key={f.key} role="tab" aria-selected={filter === f.key} className={`chip${filter === f.key ? ' is-active' : ''} chip--${f.key}`} onClick={() => setFilter(f.key)}>
                  <Icon name={f.icon} filled={filter === f.key} />
                  {f.label}
                </button>
              ))}
            </div>
            <button className="icon-btn feed-refresh" onClick={refreshFeed} aria-label="Actualiser le fil" title="Actualiser">
              <Icon name="refresh" />
            </button>
          </div>
          {meta.ranked && <p className="feed-hint"><Icon name="insights" size={15} /> Classé pour vous selon vos encouragements, vos abonnements et l’élan des projets.</p>}
        </div>

        {fresh > 0 && (
          <button className="feed-fresh" onClick={showFresh}>
            <Icon name="arrow_upward" size={18} /> {fresh > 9 ? '9+' : fresh} nouvelle{fresh > 1 ? 's' : ''} preuve{fresh > 1 ? 's' : ''}
          </button>
        )}

        {items === null ? (
          <div className="stack">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            art="empty"
            animation="thinking"
            icon={empty[0]}
            title={empty[1]}
            text={empty[2]}
            action={
              filter !== 'saved' && (
                <Link to="/creer/preuve" className="btn btn--primary">
                  <Icon name="add" /> Publier une preuve
                </Link>
              )
            }
          />
        ) : (
          <FeedRows
            rows={rows}
            contentCache={contentCache}
            rowHeights={rowHeights}
            initialStart={windowStart}
            restoreScrollTop={restoringView.current ? readFeedScrollPosition(userId) : null}
            onRangeChange={onRangeChange}
            onHeightsChange={onHeightsChange}
            onNeedContent={loadMissingContent}
            renderRow={renderRow}
          />
        )}

        {hasMore && (
          <div ref={sentinel} className="feed-more">
            {loadingMore ? <span className="spinner" /> : <button className="btn btn--sm" onClick={loadMore}>Voir plus de preuves</button>}
          </div>
        )}
        {items?.length > 0 && !hasMore && filter !== 'saved' && (
          <div className="feed-end">
            <span className="feed-end-line" />
            <span>
              <Icon name="task_alt" size={16} /> Vous êtes à jour
            </span>
            <span className="feed-end-line" />
          </div>
        )}
      </FeedRoot>
    </>
  );
}
