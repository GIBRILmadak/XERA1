import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import ArcCard from '../components/ArcCard';
import ContentCard from '../components/ContentCard';
import LiveRail from '../components/LiveRail';
import { Avatar, Button, EmptyState, IconButton, Skeleton, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { displayName } from '../lib/format';
import { recordSearch } from '../services/feedAlgo';
import { queueFeedEvent } from '../services/feedEvents';
import { fetchContentByTag, fetchRecentArcs, fetchSuggestedUsers, search } from '../services/data';

export default function Explore() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [term, setTerm] = useState(params.get('q') || '');
  const [results, setResults] = useState(null);
  const [tagPosts, setTagPosts] = useState([]);
  const [tagHasMore, setTagHasMore] = useState(false);
  const [tagLoading, setTagLoading] = useState(false);
  const [tagError, setTagError] = useState(false);
  const [arcs, setArcs] = useState(null);
  const [people, setPeople] = useState([]);
  const timer = useRef();
  const tagRequest = useRef(0);
  const tagLoadingRef = useRef(false);
  const activeTag = String(params.get('tag') || '').replace(/^#/, '').trim().toLowerCase();

  useEffect(() => {
    fetchRecentArcs().then(setArcs).catch(() => setArcs([]));
    fetchSuggestedUsers(user?.id).then(setPeople).catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    const requestId = ++tagRequest.current;
    if (!activeTag) {
      tagLoadingRef.current = false;
      setTagPosts([]);
      setTagHasMore(false);
      setTagLoading(false);
      setTagError(false);
      return undefined;
    }

    setTerm(`#${activeTag}`);
    setResults(null);
    setTagPosts([]);
    setTagHasMore(false);
    setTagError(false);
    tagLoadingRef.current = true;
    setTagLoading(true);
    if (user) {
      recordSearch(user.id, `#${activeTag}`);
      queueFeedEvent(user.id, { event_type: 'search' });
    }
    fetchContentByTag(activeTag)
      .then((result) => {
        if (requestId !== tagRequest.current) return;
        setTagPosts(result.posts);
        setTagHasMore(result.hasMore);
      })
      .catch(() => {
        if (requestId === tagRequest.current) setTagError(true);
      })
      .finally(() => {
        if (requestId === tagRequest.current) {
          tagLoadingRef.current = false;
          setTagLoading(false);
        }
      });
    return undefined;
  }, [activeTag, user]);

  useEffect(() => {
    if (activeTag) return undefined;
    clearTimeout(timer.current);
    const q = term.trim();
    setParams(q ? { q } : {}, { replace: true });
    if (!q) {
      setResults(null);
      return undefined;
    }
    timer.current = setTimeout(() => {
      if (user) {
        recordSearch(user.id, q);
        // Store only that a search happened; never send or persist raw query text here.
        queueFeedEvent(user.id, { event_type: 'search' });
      }
      search(q)
        .then(setResults)
        .catch(() => setResults({ users: [], arcs: [] }));
    }, 280);
    return () => clearTimeout(timer.current);
  }, [activeTag, term, setParams, user]);

  async function loadMoreTagPosts() {
    if (!activeTag || !tagHasMore || tagLoadingRef.current) return;
    const requestId = ++tagRequest.current;
    tagLoadingRef.current = true;
    setTagLoading(true);
    try {
      const result = await fetchContentByTag(activeTag, { offset: tagPosts.length });
      if (requestId !== tagRequest.current) return;
      setTagPosts((current) => [...current, ...result.posts]);
      setTagHasMore(result.hasMore);
      setTagError(false);
    } catch {
      if (requestId === tagRequest.current) setTagError(true);
    } finally {
      if (requestId === tagRequest.current) {
        tagLoadingRef.current = false;
        setTagLoading(false);
      }
    }
  }

  return (
    <>
      <TopBar title="Explorer" />
      <main className="main main--wide">
        <div className="input-wrap" style={{ marginBottom: 18 }}>
          <Icon name="search" />
          <input
            className="input"
            type="search"
            placeholder="Rechercher un bâtisseur, un projet, une publication ou un #hashtag"
            value={term}
            onChange={(e) => {
              const value = e.target.value;
              setTerm(value);
              if (activeTag) setParams(value.trim() ? { q: value.trim() } : {}, { replace: true });
            }}
            aria-label="Rechercher"
            autoFocus={Boolean(params.get('q'))}
          />
          {term && (
            <span className="trailing">
              <IconButton icon="close" label="Effacer" onClick={() => {
                setTerm('');
                if (activeTag) setParams({}, { replace: true });
              }} />
            </span>
          )}
        </div>

        {activeTag ? (
          <>
            <div className="section-title">
              <div>
                <h2>#{activeTag}</h2>
                <p className="muted">Publications portant ce hashtag</p>
              </div>
            </div>
            {tagError && tagPosts.length === 0 ? (
              <EmptyState art="empty" animation="error" icon="error" title="Recherche indisponible" text="Impossible de charger les publications pour ce hashtag." />
            ) : tagLoading && tagPosts.length === 0 ? (
              <div className="stack">{[0, 1, 2].map((i) => <Skeleton key={i} height={230} radius={18} />)}</div>
            ) : tagPosts.length === 0 ? (
              <EmptyState art="empty" icon="tag" title="Aucune publication pour le moment" text={`Aucun contenu ne porte #${activeTag}.`} />
            ) : (
              <>
                {tagError && <p className="form-error" role="alert">Le chargement des publications supplémentaires a échoué. Réessaie.</p>}
                <div className="stack">
                  {tagPosts.map((post, index) => <ContentCard key={post.id} content={post} index={index} />)}
                </div>
                {tagHasMore && <Button variant="primary" block loading={tagLoading} onClick={loadMoreTagPosts}>Afficher plus</Button>}
              </>
            )}
          </>
        ) : results ? (
          results.users.length + results.arcs.length + (results.posts?.length || 0) === 0 ? (
            <EmptyState art="empty" animation="search" icon="search_off" title="Aucun résultat" text={`Rien ne correspond à « ${term} ».`} />
          ) : (
            <>
              {results.users.length > 0 && (
                <>
                  <div className="section-title">
                    <h2>Bâtisseurs</h2>
                  </div>
                  <div className="card list" style={{ padding: 6 }}>
                    {results.users.map((u) => (
                      <Link key={u.id} to={`/u/${u.id}`} className="list-item">
                        <Avatar user={u} size={44} />
                        <span className="grow">
                          <UserName user={u} className="title" />
                          <span className="sub" style={{ display: 'block' }}>{u.title || 'Membre XERA1'}</span>
                        </span>
                        <Icon name="chevron_right" />
                      </Link>
                    ))}
                  </div>
                </>
              )}
              {results.arcs.length > 0 && (
                <>
                  <div className="section-title">
                    <h2>Projets</h2>
                  </div>
                  <div className="arc-grid">
                    {results.arcs.map((a) => (
                      <ArcCard key={a.id} arc={a} />
                    ))}
                  </div>
                </>
              )}
              {results.posts?.length > 0 && (
                <>
                  <div className="section-title">
                    <h2>Publications</h2>
                  </div>
                  <div className="stack">
                    {results.posts.map((post, index) => (
                      <ContentCard key={post.id} content={post} index={index} />
                    ))}
                  </div>
                </>
              )}
            </>
          )
        ) : (
          <>
            <LiveRail />
            {people.length > 0 && (
              <>
                <div className="section-title">
                  <h2>Bâtisseurs à suivre</h2>
                </div>
                <div className="chip-row" style={{ gap: 10 }}>
                  {people.map((u) => (
                    <Link key={u.id} to={`/u/${u.id}`} className="card person-chip" title={displayName(u)}>
                      <Avatar user={u} size={56} />
                      <UserName user={u} className="person-chip__name" />
                      <span className="muted">{u.title || 'Membre XERA1'}</span>
                    </Link>
                  ))}
                </div>
              </>
            )}
            <div className="section-title">
              <h2>Projets en cours</h2>
            </div>
            {arcs === null ? (
              <div className="arc-grid">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} height={240} radius={22} />
                ))}
              </div>
            ) : arcs.length === 0 ? (
              <EmptyState art="launch" icon="flag" title="Aucun projet public" />
            ) : (
              <div className="arc-grid">
                {arcs.map((a) => (
                  <ArcCard key={a.id} arc={a} />
                ))}
              </div>
            )}
            <div className="section-title">
              <h2>Aussi sur XERA1</h2>
            </div>
            <div className="card list" style={{ padding: 6 }}>
              <Link className="list-item" to="/live/nouveau">
                <span className="lead-icon"><Icon name="live_tv" /></span>
                <span className="grow"><span className="title" style={{ display: 'block' }}>Lancer un live</span><span className="sub">Construisez en direct avec votre communauté</span></span>
                <Icon name="chevron_right" />
              </Link>
              <Link className="list-item" to="/abonnements">
                <span className="lead-icon"><Icon name="workspace_premium" /></span>
                <span className="grow"><span className="title" style={{ display: 'block' }}>XERA1 Pro</span><span className="sub">Abonnements et avantages</span></span>
                <Icon name="chevron_right" />
              </Link>
            </div>
          </>
        )}
      </main>
    </>
  );
}
