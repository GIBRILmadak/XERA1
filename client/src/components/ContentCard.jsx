import { useEffect, useRef, useState } from 'react';
import { dwellStrength, recordInteraction } from '../services/feedAlgo';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon';
import MentionField from './MentionField';
import { Avatar, Badge, Button, IconButton, Sheet, UserName } from './ui';
import { compact, displayName, STATE_META, timeAgo } from '../lib/format';
import { extractHashtags } from '../lib/hashtags';
import { countView, deleteContent, fetchArcCollaborators, isEncouraged, notifyMentionedContent, toggleEncouragement, updateContent } from '../services/data';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { PUBLIC_SITE } from '../services/api';
import { playMobileFeedback } from '../services/mobileFeedback';
import { SUPER_ADMIN_ID, canReceiveSupport } from '../services/badges';
import { openSupport } from '../services/payments';
import { setTraceValidation } from '../services/pages';
import { useMyPages } from '../hooks/useMyPages';
import C2PABadge from './C2PABadge';
import MediaViewer from './MediaViewer';
import { supabase } from '../services/supabase';
import { REPORT_REASONS, feedPrefs, reportContent } from '../services/feed';
import { getFeedEventId, getFeedSessionId, queueFeedEvent } from '../services/feedEvents';
import { noteOpenedPost } from '../lib/visitSource';
import { useBadgeSets } from './Badges';
import LinkifiedText from './LinkifiedText';
import { hasAutoTitle, titleFromText } from '../lib/proofText';
import { REPLIES_CHANGED, replyCount } from '../services/community';

export function StateBadge({ state }) {
  const meta = STATE_META[state];
  if (!meta) return null;
  return (
    <Badge tone={meta.tone} icon={meta.icon}>
      {meta.label}
    </Badge>
  );
}

/** Hashtags d'état de l'ADN XERA (ancienne interface : #Victoire, #Bloqué, #Pause). */
const STATE_TAG = { success: '#Victoire', failure: '#Bloqué', pause: '#Pause' };

const ENGAGED_AFTER_MS = 1500;
const QUICK_SKIP_MIN_MS = 250;
const VISIBILITY_STEPS = Array.from({ length: 21 }, (_, index) => index / 20);

/** Carte lue : 60 % visible, ou elle remplit la moitié de l'écran (cartes plus hautes que lui). */
function isReadable(entry) {
  return entry.isIntersecting
    && (entry.intersectionRatio >= 0.6 || entry.intersectionRect.height >= window.innerHeight * 0.5);
}

/** Vidéo du fil : se lance en muet quand elle est visible, se met en pause sinon. */
function FeedVideo({ src, poster, onOpen, onPlaybackEvent }) {
  const ref = useRef();
  const lastTime = useRef(0);
  const completedCycle = useRef(false);
  const cycle = useRef(0);
  const watchedProgress = useRef(new Set());
  const [muted, setMuted] = useState(true);
  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    const io = 'IntersectionObserver' in window
      ? new IntersectionObserver(
          ([e]) => {
            if (e.isIntersecting && e.intersectionRatio >= 0.6) v.play().catch(() => {});
            else v.pause();
          },
          { threshold: [0, 0.6] },
        )
      : null;
    io?.observe(v);
    return () => {
      io?.disconnect();
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  }, []);
  return (
    <div className="post-video">
      <video
        ref={ref}
        src={src}
        poster={poster || undefined}
        muted={muted}
        loop
        playsInline
        preload="metadata"
        controls={!muted}
        onClick={(e) => e.stopPropagation()}
        onTimeUpdate={(event) => {
          const video = event.currentTarget;
          const duration = Number(video.duration);
          const current = Number(video.currentTime);
          if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(current)) return;
          if (current + 0.5 < lastTime.current) {
            cycle.current += 1;
            completedCycle.current = false;
            watchedProgress.current.clear();
            onPlaybackEvent?.('video_replay', { duration_ms: Math.round(duration * 1000), completion_rate: 0, cycle: cycle.current });
          }
          const completionRate = Math.min(1, current / duration);
          const threshold = [0.25, 0.5, 0.75].find((value) => completionRate >= value && !watchedProgress.current.has(value));
          if (threshold !== undefined) {
            watchedProgress.current.add(threshold);
            onPlaybackEvent?.('video_progress', {
              duration_ms: Math.round(current * 1000),
              completion_rate: completionRate,
              cycle: cycle.current,
              threshold,
            });
          }
          if (!completedCycle.current && completionRate >= 0.9) {
            completedCycle.current = true;
            onPlaybackEvent?.('video_completion', { duration_ms: Math.round(current * 1000), completion_rate: completionRate, cycle: cycle.current });
          }
          lastTime.current = current;
        }}
      />
      <button type="button" className="post-video-sound" onClick={(e) => (e.stopPropagation(), setMuted((m) => !m))} aria-label={muted ? 'Activer le son' : 'Couper le son'}>
        <Icon name={muted ? 'volume_off' : 'volume_up'} size={18} />
      </button>
      <button type="button" className="post-video-expand" onClick={(event) => { event.stopPropagation(); onOpen?.(); }} aria-label="Ouvrir la vidéo en plein écran">
        <Icon name="open_in_full" size={17} />
        <span>Ouvrir</span>
      </button>
    </div>
  );
}

/**
 * Carte d'une preuve (trace de progression) dans le fil.
 * `onHide(content, why)` : la carte est retirée du fil (masquée, auteur masqué, supprimée…).
 */
export default function ContentCard({ content, encouraged, milestone, index = 0, allowValidation = false, sponsored = false, onHide }) {
  const { user } = useAuth();
  const feedSessionId = user?.id ? getFeedSessionId(user.id) : null;
  const { toast } = useUi();
  const badgeSets = useBadgeSets();
  const navigate = useNavigate();
  const [on, setOn] = useState(Boolean(encouraged));
  const [busyEnc, setBusyEnc] = useState(false);

  // État réel relu depuis la base (après actualisation, il reste « encouragé »).
  useEffect(() => {
    if (encouraged !== undefined) {
      setOn(Boolean(encouraged));
      return undefined;
    }
    if (!user) return undefined;
    let alive = true;
    isEncouraged(user.id, content.id).then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, [user, content.id, encouraged]);
  const [count, setCount] = useState(Number(content.encouragements_count ?? content.encouragements ?? 0));
  const [replies, setReplies] = useState(undefined); // null : réponses indisponibles
  const [expanded, setExpanded] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [viewer, setViewer] = useState(null);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(null);
  const [editing, setEditing] = useState(null);
  const [local, setLocal] = useState({});
  const [saved, setSaved] = useState(() => feedPrefs.saved(user?.id).has(content.id));
  const [burst, setBurst] = useState(0);
  const lastTap = useRef(0);
  const arc = content.arcs;
  const [collaborators, setCollaborators] = useState([]);
  const mine = user && user.id === content.user_id && !content.page;
  const isAdmin = user?.id === SUPER_ADMIN_ID;

  useEffect(() => {
    let active = true;
    if (!arc?.id) {
      setCollaborators([]);
      return undefined;
    }
    fetchArcCollaborators(arc.id)
      .then((members) => active && setCollaborators(members))
      .catch(() => {
        if (active) setCollaborators([]);
      });
    return () => {
      active = false;
    };
  }, [arc?.id]);

  useEffect(() => {
    let active = true;
    replyCount(content.id).then((value) => active && setReplies(value));
    const onChange = ({ detail }) => {
      if (detail.contentId === content.id) setReplies((value) => Math.max(0, (value || 0) + detail.change));
    };
    window.addEventListener(REPLIES_CHANGED, onChange);
    return () => {
      active = false;
      window.removeEventListener(REPLIES_CHANGED, onChange);
    };
  }, [content.id]);

  function gone(why) {
    setRemoved(true);
    onHide?.(content, why);
  }

  async function saveEdit(e) {
    e.preventDefault();
    try {
      const metadata = { ...(content.metadata || {}), mentions: editing.mentions || [] };
      const title = (editing.autoTitle && titleFromText(editing.description)) || editing.title.trim();
      if (extractHashtags(title).length) {
        toast('error', 'Placez les hashtags dans le texte, pas dans le titre.');
        return;
      }
      const tags = extractHashtags(editing.description);
      await updateContent(content.id, { title, description: editing.description.trim(), state: editing.state, tags, metadata });
      await notifyMentionedContent(content.id, editing.mentions || []);
      setLocal({ title, description: editing.description.trim(), state: editing.state, tags, metadata });
      setEditing(null);
      toast('success', 'Preuve modifiée');
    } catch (err) {
      toast('error', 'Modification impossible', err.message);
    }
  }
  async function remove() {
    setMenu(false);
    if (!window.confirm('Supprimer définitivement cette preuve ? Cette action est irréversible.')) return;
    try {
      await deleteContent(content.id);
      gone('deleted');
      toast('success', 'Preuve supprimée');
    } catch (err) {
      toast('error', 'Suppression impossible', err.message);
    }
  }
  const [validation, setValidation] = useState({ valid: Boolean(content.is_validated_pro), pageId: content.validated_by_page_id || content.validator?.id || null, validator: content.validator || null });
  // Sceau de validation : le propriétaire d'une page pro peut valider la preuve d'un autre membre.
  const myPages = useMyPages(allowValidation && user && content.author_type !== 'PAGE_PRO' && user.id !== content.user_id ? user.id : null);

  async function toggleSeal(page) {
    const granting = !(validation.valid && validation.pageId === page.id);
    try {
      await setTraceValidation(content.id, page.id, granting);
      setValidation(granting ? { valid: true, pageId: page.id, validator: { id: page.id, name: page.name, slug: page.slug } } : { valid: false, pageId: null, validator: null });
      toast('success', granting ? 'Sceau accordé' : 'Validation révoquée', granting ? `Preuve validée par ${page.name}.` : undefined);
    } catch (e) {
      toast('error', 'Action impossible', e.message);
    }
  }

  async function adminHide() {
    setMenu(false);
    const reason = window.prompt('Motif du masquage (visible par l’équipe)');
    if (reason === null) return;
    const { error } = await supabase
      .from('content')
      .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_reason: reason.trim() || null, deleted_by: user.id })
      .eq('id', content.id);
    if (error) return toast('error', 'Masquage impossible', error.message);
    gone('moderated');
    toast('success', 'Contenu masqué', 'Il n’est plus visible publiquement.');
  }
  const isPagePost = content.author_type === 'PAGE_PRO' && content.page;
  const isPageVerified = Boolean(isPagePost && (content.page.is_verified || badgeSets.pages.has(content.page.id)));
  const author = isPagePost ? { id: content.page.id, name: content.page.name, avatar: content.page.avatar_url } : content.users || {};
  const authorName = isPagePost ? content.page.name : displayName(content.users);
  const authorLink = isPagePost ? `/page/${content.page.slug || content.page.id}` : `/u/${content.user_id}`;
  const media = content.media_url || content.media_urls?.[0];
  const isVideo = content.type === 'video' || /\.(mp4|webm|mov)(\?|$)/i.test(media || '');
  const long = (content.description || '').length > 220;
  const question = String(content.metadata?.question || '').trim();
  const collaborationMembers = collaborators.length > 0
    ? [
        arc?.users || { id: arc?.user_id, name: 'Créateur du projet' },
        ...collaborators.filter((member) => member.id !== arc?.user_id),
      ]
    : [];
  const c2paMetadata =
    content.metadata?.c2pa ||
    content.metadata?.C2PA ||
    content.metadata?.c2pa_metadata ||
    content.metadata?.c2paMetadata ||
    content.metadata?.provenance ||
    content.c2pa_metadata ||
    content.c2paMetadata;
  const aiGenerated = Boolean(
    content.metadata?.is_ai === true ||
    content.metadata?.isAI === true ||
    content.metadata?.ai_generated === true ||
    content.metadata?.aiGenerated === true ||
    c2paMetadata?.isAI === true ||
    c2paMetadata?.is_ai === true,
  );
  const hasC2PAData = Boolean(
    c2paMetadata?.hasC2PA ||
    c2paMetadata?.provenance ||
    c2paMetadata?.source ||
    c2paMetadata?.raw ||
    c2paMetadata?.manifest_store ||
    c2paMetadata?.manifests,
  );
  const cardRef = useRef();
  const url = `${PUBLIC_SITE}/share/${content.id}`;

  // Distingue la visibilité initiale, la vue engagée et le passage rapide.
  useEffect(() => {
    if (!user || !cardRef.current || !('IntersectionObserver' in window)) return undefined;
    let timer;
    let visibleAt = null;
    let readable = false;
    let skipReported = false;
    let engagedReported = false;
    const sessionId = getFeedSessionId(user.id);
    const send = (eventType, metrics) => queueFeedEvent(user.id, {
      event_id: getFeedEventId(user.id, sessionId, eventType, content.id),
      session_id: sessionId,
      event_type: eventType,
      content_id: content.id,
      target_user_id: content.user_id,
      ...metrics,
    });
    const start = () => {
      if (visibleAt !== null || !readable || document.hidden) return;
      visibleAt = Date.now();
      send('visible');
      timer = setTimeout(() => {
        countView(content.id);
        recordInteraction(user.id, content, 'view', { eventId: getFeedEventId(user.id, sessionId, 'engaged_view', content.id) });
      }, ENGAGED_AFTER_MS);
    };
    // La durée n'est connue qu'au départ : carte quittée, onglet masqué ou page fermée.
    const stop = () => {
      if (visibleAt === null) return;
      clearTimeout(timer);
      const duration = Date.now() - visibleAt;
      visibleAt = null;
      if (engagedReported || duration < QUICK_SKIP_MIN_MS) return;
      if (duration >= ENGAGED_AFTER_MS) {
        engagedReported = true;
        send('engaged_view', { duration_ms: duration });
        recordInteraction(user.id, content, 'dwell', {
          eventId: getFeedEventId(user.id, sessionId, 'dwell', content.id),
          strength: dwellStrength(content, duration),
        });
      } else if (!skipReported && !document.hidden) {
        skipReported = true;
        send('quick_skip', { duration_ms: duration });
        recordInteraction(user.id, content, 'quick_skip', { eventId: getFeedEventId(user.id, sessionId, 'quick_skip', content.id) });
      }
    };
    const onVisibilityChange = () => (document.hidden ? stop() : start());
    const io = new IntersectionObserver((entries) => {
      readable = isReadable(entries[entries.length - 1]);
      if (readable) start();
      else stop();
    }, { threshold: VISIBILITY_STEPS });
    io.observe(cardRef.current);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', stop);
    return () => {
      stop();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, content.id]);

  async function toggle(force) {
    if (!user) {
      toast('info', 'Connectez-vous', 'Créez un compte pour encourager les bâtisseurs.');
      return;
    }
    if (busyEnc) return;
    const next = force ?? !on;
    if (next === on) return;
    setOn(next);
    setCount((c) => Math.max(0, c + (next ? 1 : -1)));
    setBusyEnc(true);
    try {
      const res = await toggleEncouragement(user.id, content.id);
      // La base fait foi : état et total renvoyés par toggle_courage.
      if (res) {
        setOn(res.encouraged);
        setCount(res.count);
      }
      const actual = res ? res.encouraged : next;
      if (actual) playMobileFeedback('like');
      const eventId = `encouragement:${content.id}`;
      recordInteraction(user.id, content, actual ? 'like' : 'unlike', { eventId, reverseEventId: eventId });
      queueFeedEvent(user.id, {
        event_type: actual ? 'encouragement' : 'encouragement_removed',
        content_id: content.id,
        target_user_id: content.user_id,
      });
    } catch {
      setOn(!next);
      setCount((c) => Math.max(0, c + (next ? -1 : 1)));
      toast('error', 'Action impossible', 'Réessayez dans un instant.');
    } finally {
      setBusyEnc(false);
    }
  }

  /** Double-tap sur le média : encourage (sans jamais retirer l'encouragement). */
  function onMediaTap(open) {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      setBurst((b) => b + 1);
      toggle(true);
      return;
    }
    lastTap.current = now;
    if (open) setTimeout(() => lastTap.current && Date.now() - lastTap.current >= 290 && open(), 300);
  }

  async function share() {
    setMenu(false);
    try {
      if (navigator.share) await navigator.share({ title: content.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('success', 'Lien copié');
      }
      const today = new Date().toISOString().slice(0, 10);
      recordInteraction(user?.id, content, 'share', { eventId: `share:${content.id}:${today}` });
      queueFeedEvent(user?.id, { event_type: 'share', content_id: content.id, target_user_id: content.user_id });
    } catch {
      /* partage annulé */
    }
  }
  async function copyLink() {
    setMenu(false);
    try {
      await navigator.clipboard.writeText(url);
      const today = new Date().toISOString().slice(0, 10);
      recordInteraction(user?.id, content, 'share', { eventId: `share:${content.id}:${today}` });
      queueFeedEvent(user?.id, { event_type: 'share', content_id: content.id, target_user_id: content.user_id });
      toast('success', 'Lien copié');
    } catch {
      toast('error', 'Copie impossible', url);
    }
  }
  function toggleSaved() {
    setMenu(false);
    const now = feedPrefs.toggle(user?.id, 'saved', content.id);
    setSaved(now);
    const eventId = `bookmark:${content.id}`;
    recordInteraction(user?.id, content, now ? 'bookmark' : 'unbookmark', { eventId, reverseEventId: eventId });
    queueFeedEvent(user?.id, { event_type: now ? 'bookmark' : 'bookmark_removed', content_id: content.id, target_user_id: content.user_id });
    toast('success', now ? 'Preuve enregistrée' : 'Retirée des enregistrements', now ? 'Retrouvez-la dans le filtre « Enregistrés ».' : undefined);
  }
  function hidePost() {
    setMenu(false);
    feedPrefs.toggle(user?.id, 'hidden', content.id);
    if (user) {
      recordInteraction(user.id, content, 'hide_post', { eventId: `hide-post:${content.id}` });
      queueFeedEvent(user.id, { event_type: 'hide_post', content_id: content.id, target_user_id: content.user_id });
    }
    gone('hidden');
    toast('success', 'Publication masquée', 'Vous ne la verrez plus dans votre fil.');
  }
  function muteAuthor() {
    setMenu(false);
    feedPrefs.toggle(user?.id, 'muted', content.user_id);
    if (user) {
      const authorContent = { ...content, id: content.user_id };
      recordInteraction(user.id, authorContent, 'hide_author', { eventId: `hide-author:${content.user_id}` });
      queueFeedEvent(user.id, { event_type: 'hide_author', target_user_id: content.user_id });
    }
    gone('muted');
    toast('success', `${authorName} masqué`, 'Ses preuves n’apparaîtront plus dans votre fil.');
  }
  async function sendReport(e) {
    e.preventDefault();
    try {
      await reportContent({ userId: user.id, content, reason: reporting.reason, note: reporting.note.trim() });
      if (!feedPrefs.hidden(user.id).has(content.id)) feedPrefs.toggle(user.id, 'hidden', content.id);
      recordInteraction(user.id, content, 'hide_post', { eventId: `hide-post:${content.id}` });
      queueFeedEvent(user.id, { event_type: 'report', content_id: content.id, target_user_id: content.user_id });
      setReporting(null);
      gone('reported');
      toast('success', 'Signalement envoyé', 'L’équipe XERA1 va examiner cette publication.');
    } catch (err) {
      toast('error', 'Signalement impossible', err.message);
    }
  }

  if (removed) return null;
  content = { ...content, ...local };
  const gallery = [...new Set([media, ...(content.media_urls || [])].filter(Boolean))];
  const inlineHashtags = new Set(extractHashtags(content.description || ''));
  const tags = [...new Set([...(content.tags || []), ...(content.hashtags || [])]
    .map((tag) => String(tag || '').replace(/^#/, '').trim())
    .filter((tag) => tag && !inlineHashtags.has(tag.toLowerCase())))].slice(0, 6);

  return (
    <article ref={cardRef} className={`post card is-${content.state || 'pause'}${expanded ? ' is-expanded' : ''}`} style={{ animationDelay: `${Math.min(index, 6) * 40}ms` }}>
      <header className="post-head">
        <Link to={authorLink} className="row grow" style={{ minWidth: 0 }} onClick={() => {
          if (!user?.id || isPagePost) return;
          noteOpenedPost(content.id);
          const eventId = getFeedEventId(user.id, feedSessionId, 'open_profile', content.user_id);
          recordInteraction(user.id, content, 'open', { eventId });
          queueFeedEvent(user.id, { event_id: eventId, event_type: 'open_profile', content_id: content.id, target_user_id: content.user_id });
        }}>
          <Avatar user={author} size={44} ring={on} />
          <div className="grow" style={{ minWidth: 0 }}>
            {isPagePost ? (
              <span className="row post-author post-author--page">
                <span className="post-page-name">{author.name}</span>
                {isPageVerified && <img className="post-page-verified" src="/icons/verify_page.svg" alt="Page vérifiée" title="Page vérifiée" />}
                <span className="pro-tag">PRO</span>
              </span>
            ) : (
              <UserName user={author} className="post-author" />
            )}
            <div className="post-meta">
              {sponsored && <span className="ad-tag">Sponsorisé</span>}
              {content.users?.title && !isPagePost && <span className="post-meta-title">{content.users.title}</span>}
              {content.users?.title && !isPagePost && <span aria-hidden="true">·</span>}
              <span>{timeAgo(content.created_at)}</span>
            </div>
          </div>
        </Link>
        {content.day_number != null && content.day_number > 0 && (
          <span className="post-day" title={`Jour ${content.day_number} du projet`}>
            <small>Jour</small>
            {content.day_number}
          </span>
        )}
        <IconButton icon="more_horiz" label="Options de la publication" className="post-more" onClick={() => setMenu(true)} />
      </header>

      <div className="post-statebar">
        <StateBadge state={content.state} />
        {arc?.title && (
          <Link to={`/arc/${arc.id}`} className="post-arc" onClick={() => {
            const eventId = user?.id && getFeedEventId(user.id, feedSessionId, 'open_arc', arc.id);
            recordInteraction(user?.id, content, 'open', { eventId });
            queueFeedEvent(user?.id, { event_id: eventId, event_type: 'open_arc', content_id: content.id, target_user_id: arc.user_id });
          }}>
            <Icon name="flag" size={16} />
            <span>{arc.title}</span>
            <Icon name="chevron_right" size={16} />
          </Link>
        )}
        {collaborationMembers.length > 0 && (
          <div className="post-collaboration" aria-label="Projet collaboratif">
            <div className="post-collaboration-avatars">
              {collaborationMembers.slice(0, 4).map((member) => (
                <Link
                  key={member.id}
                  to={`/u/${member.id}`}
                  title={displayName(member)}
                  aria-label={displayName(member)}
                >
                  <Avatar user={member} size={25} />
                </Link>
              ))}
              {collaborationMembers.length > 4 && (
                <span className="post-collaboration-more">+{collaborationMembers.length - 4}</span>
              )}
            </div>
            <Badge tone="success" icon="handshake">Collaboration</Badge>
          </div>
        )}
        {hasC2PAData ? (
          <C2PABadge value={c2paMetadata} isAI={aiGenerated} />
        ) : aiGenerated ? (
          <Badge tone="violet">IA</Badge>
        ) : null}
      </div>

      <div className="post-body">
        {content.title && !hasAutoTitle(content) && <h3><LinkifiedText enableHashtags={false}>{content.title}</LinkifiedText></h3>}
        {content.description && <p className={long && !expanded ? 'clamp' : ''}><LinkifiedText mentions={content.metadata?.mentions}>{content.description}</LinkifiedText></p>}
        {long && (
          <button className="more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Voir moins' : 'Voir plus'}
          </button>
        )}
        {question && (
          <Link to={`/share/${content.id}#repondre`} className="post-question">
            <Icon name="forum" filled size={18} />
            <span><small>Avis demandé</small>{question}</span>
          </Link>
        )}
        <div className="post-tags">
          {STATE_TAG[content.state] && <span className="post-tag is-state">{STATE_TAG[content.state]}</span>}
          {tags.map((t) => (
            <Link key={t} to={`/explorer?tag=${encodeURIComponent(t)}`} className="post-tag">
              #{t}
            </Link>
          ))}
        </div>
        {validation.valid && validation.validator && (
          <Link to={`/page/${validation.validator.slug || validation.validator.id}`} className="post-seal">
            <Icon name="workspace_premium" filled size={18} /> Validé par {validation.validator.name}
          </Link>
        )}
        {milestone && (
          <div className="post-milestone">
            <Icon name="task_alt" filled size={18} /> Jalon validé
          </div>
        )}
      </div>

      {media && (
        <div className={`post-media${gallery.length > 1 && !isVideo ? ' is-gallery' : ''}${gallery.length === 3 && !isVideo ? ' is-three' : ''}`} onClick={isVideo ? () => onMediaTap() : undefined}>
          {isVideo ? (
            <FeedVideo
              src={media}
              poster={content.metadata?.poster_url}
              onOpen={() => {
                setViewer({ src: media, type: 'video', poster: content.metadata?.poster_url || '' });
                const eventId = user?.id && getFeedEventId(user.id, feedSessionId, 'open_post', content.id);
                queueFeedEvent(user?.id, { event_id: eventId, event_type: 'open_post', content_id: content.id, target_user_id: content.user_id });
              }}
              onPlaybackEvent={(eventType, metrics) => {
                // Une vidéo laissée en boucle ne compte pas plus d'un revisionnage.
                if (!user?.id || metrics.cycle > 1) return;
                if (eventType === 'video_progress') {
                  recordInteraction(user.id, content, 'watch', {
                    eventId: `video-progress:${content.id}:${metrics.threshold}`,
                  });
                  return;
                }
                const eventId = getFeedEventId(user.id, feedSessionId, eventType, `${content.id}:${metrics.cycle}`);
                if (eventType === 'video_completion') recordInteraction(user.id, content, 'completion', { eventId: `completion:${content.id}` });
                if (eventType === 'video_replay') recordInteraction(user.id, content, 'replay', { eventId: `replay:${content.id}` });
                queueFeedEvent(user.id, {
                  event_id: eventId,
                  event_type: eventType,
                  idempotency_scope: `${content.id}:${metrics.cycle}`,
                  content_id: content.id,
                  target_user_id: content.user_id,
                  duration_ms: metrics.duration_ms,
                  completion_rate: metrics.completion_rate,
                });
              }}
            />
          ) : (
            gallery.slice(0, 4).map((src, i) => (
              <button key={src} type="button" className="post-media-item" onClick={() => onMediaTap(() => setViewer({ src, type: 'image', items: gallery, index: i }))} aria-label="Voir la photo en grand (double-tap pour encourager)">
                <img src={src} alt={content.title || 'Preuve'} loading="lazy" decoding="async" />
                {i === 3 && gallery.length > 4 && <span className="post-media-more">+{gallery.length - 4}</span>}
              </button>
            ))
          )}
          {burst > 0 && (
            <span key={burst} className="post-burst" aria-hidden="true">
              <Icon name="local_fire_department" filled size={84} />
            </span>
          )}
        </div>
      )}

      {myPages.length > 0 && (
        <div className="seal-actions">
          {myPages.map((page) => {
            const sealed = validation.valid && validation.pageId === page.id;
            return (
              <button key={page.id} className={`seal-btn${sealed ? ' is-on' : ''}`} onClick={() => toggleSeal(page)}>
                <Icon name={sealed ? 'remove_done' : 'workspace_premium'} filled={!sealed} size={18} />
                {sealed ? `Révoquer la validation (${page.name})` : `Accorder le sceau de ${page.name}`}
              </button>
            );
          })}
        </div>
      )}
      <MediaViewer
        src={viewer?.src}
        type={viewer?.type || 'image'}
        poster={viewer?.poster}
        alt={content.title || 'Preuve'}
        title={hasAutoTitle(content) ? undefined : content.title}
        caption={content.description}
        mentions={content.metadata?.mentions}
        author={author}
        authorName={authorName}
        authorHref={authorLink}
        authorMeta={timeAgo(content.created_at)}
        encouragements={count}
        isEncouraged={on}
        encouragementBusy={busyEnc}
        onEncourage={() => toggle()}
        mediaItems={viewer?.items || []}
        mediaIndex={viewer?.index || 0}
        onNavigate={(index) => setViewer((current) => current && current.items ? { ...current, index, src: current.items[index] } : current)}
        onClose={() => setViewer(null)}
      />

      {(count > 0 || replies > 0 || content.views > 0) && (
        <div className="post-counts">
          {count > 0 && (
            <span>
              <span className="post-counts-fire"><Icon name="local_fire_department" filled size={13} /></span>
              {compact(count)} encouragement{count > 1 ? 's' : ''}
            </span>
          )}
          {replies > 0 && <Link to={`/share/${content.id}#repondre`}>{replies > 1 ? `${compact(replies)} réponses` : '1 réponse'}</Link>}
          <span className="grow" />
          {content.views > 0 && <span>{compact(content.views)} vue{content.views > 1 ? 's' : ''}</span>}
        </div>
      )}

      <footer className="post-actions">
        <button className={`react${on ? ' is-on' : ''}`} onClick={() => toggle()} aria-pressed={on} data-feedback="none">
          <Icon name="local_fire_department" filled={on} />
          <span>{on ? 'Encouragé' : 'Encourager'}</span>
        </button>
        {replies !== null ? (
          <Link className="react" to={`/share/${content.id}#repondre`}>
            <Icon name="chat_bubble" />
            <span>Répondre</span>
          </Link>
        ) : arc?.id ? (
          <Link className="react" to={`/arc/${arc.id}`}>
            <Icon name="timeline" />
            <span>Parcours</span>
          </Link>
        ) : (
          <Link className="react" to={authorLink}>
            <Icon name="person" />
            <span>Profil</span>
          </Link>
        )}
        <button className="react react--share" onClick={share} aria-label="Partager">
          <Icon name="ios_share" />
          <span>Partager</span>
        </button>
        <button className={`react react--icon${saved ? ' is-saved' : ''}`} onClick={toggleSaved} aria-pressed={saved} aria-label={saved ? 'Retirer des enregistrements' : 'Enregistrer'}>
          <Icon name="bookmark" filled={saved} />
        </button>
        {!isPagePost && content.users && user?.id !== content.user_id && canReceiveSupport(content.users) && (
          <IconButton
            icon="favorite"
            label="Soutenir ce créateur"
            className="post-support"
            onClick={async () => {
              if (!user) return toast('info', 'Connectez-vous', 'Créez un compte pour soutenir ce créateur.');
              try {
                await openSupport({ creatorId: content.user_id, creatorName: displayName(content.users), onSuccess: () => toast('success', 'Soutien envoyé', 'Merci !') });
              } catch (e) {
                toast('error', 'Soutien indisponible', e.message);
              }
            }}
          />
        )}
      </footer>

      {/* ------------------------------------------------ Options */}
      <Sheet open={menu} onClose={() => setMenu(false)} title="Options">
        <div className="list post-options">
          <button className="list-item" onClick={toggleSaved}>
            <Icon name="bookmark" filled={saved} /> <span className="grow">{saved ? 'Retirer des enregistrements' : 'Enregistrer la preuve'}</span>
          </button>
          <button className="list-item" onClick={copyLink}>
            <Icon name="content_copy" /> <span className="grow">Copier le lien</span>
          </button>
          <button className="list-item" onClick={share}>
            <Icon name="ios_share" /> <span className="grow">Partager…</span>
          </button>
          {arc?.id && (
            <button className="list-item" onClick={() => (setMenu(false), navigate(`/arc/${arc.id}`))}>
              <Icon name="timeline" /> <span className="grow">Voir tout le parcours « {arc.title} »</span>
            </button>
          )}
          <button className="list-item" onClick={() => (setMenu(false), navigate(authorLink))}>
            <Icon name="person" /> <span className="grow">Voir le profil de {authorName}</span>
          </button>
          {mine && (
            <>
              <div className="post-options-sep" />
              <button className="list-item" onClick={() => { setMenu(false); setEditing({ title: content.title || '', description: content.description || '', state: content.state || 'success', mentions: content.metadata?.mentions || [], autoTitle: content.metadata?.auto_title === true }); }}>
                <Icon name="edit" /> <span className="grow">Modifier ma preuve</span>
              </button>
              <button className="list-item is-danger" onClick={remove}>
                <Icon name="delete" /> <span className="grow">Supprimer ma preuve</span>
              </button>
            </>
          )}
          {!mine && user && (
            <>
              <div className="post-options-sep" />
              <button className="list-item" onClick={hidePost}>
                <Icon name="visibility_off" /> <span className="grow">Masquer cette publication</span>
              </button>
              {!isPagePost && (
                <button className="list-item" onClick={muteAuthor}>
                  <Icon name="person_off" /> <span className="grow">Ne plus voir les preuves de {authorName}</span>
                </button>
              )}
              <button className="list-item is-danger" onClick={() => (setMenu(false), setReporting({ reason: 'spam', note: '' }))}>
                <Icon name="flag" /> <span className="grow">Signaler la publication</span>
              </button>
            </>
          )}
          {isAdmin && !mine && (
            <>
              <div className="post-options-sep" />
              <span className="post-options-label">Administration</span>
              <button className="list-item" onClick={adminHide}>
                <Icon name="shield_person" /> <span className="grow">Masquer pour tout le monde (modération)</span>
              </button>
              <button className="list-item is-danger" onClick={remove}>
                <Icon name="delete" /> <span className="grow">Supprimer définitivement</span>
              </button>
            </>
          )}
        </div>
      </Sheet>

      <Sheet open={Boolean(reporting)} onClose={() => setReporting(null)} title="Signaler la publication">
        {reporting && (
          <form className="stack" onSubmit={sendReport}>
            <div className="list">
              {REPORT_REASONS.map(([k, label]) => (
                <label key={k} className="list-item" style={{ cursor: 'pointer' }}>
                  <input type="radio" name="report" checked={reporting.reason === k} onChange={() => setReporting({ ...reporting, reason: k })} />
                  <span className="grow">{label}</span>
                </label>
              ))}
            </div>
            <textarea className="textarea" placeholder="Précisions (facultatif)" maxLength={500} value={reporting.note} onChange={(e) => setReporting({ ...reporting, note: e.target.value })} aria-label="Précisions" />
            <Button variant="primary" block icon="flag">Envoyer le signalement</Button>
          </form>
        )}
      </Sheet>

      {mine && (
        <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} title="Modifier la preuve">
          {editing && (
            <form className="stack" onSubmit={saveEdit}>
              <div className="tabs">
                {Object.entries(STATE_META).map(([k, m]) => (
                  <button key={k} type="button" className={`tab${editing.state === k ? ' is-active' : ''}`} onClick={() => setEditing({ ...editing, state: k })}>
                    <Icon name={m.icon} /> {m.label}
                  </button>
                ))}
              </div>
              {!editing.autoTitle && <input className="input" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} maxLength={120} required aria-label="Titre" />}
              <MentionField className="textarea" value={editing.description} onChange={(description) => setEditing((current) => ({ ...current, description }))} onMentionsChange={(mentions) => setEditing((current) => ({ ...current, mentions }))} initialMentions={editing.mentions} userId={user.id} maxLength={3000} aria-label="Texte" />
              <Button variant="primary" block icon="save">Enregistrer</Button>
            </form>
          )}
        </Sheet>
      )}
    </article>
  );
}
