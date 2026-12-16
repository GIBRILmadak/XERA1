import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import ContentCard from '../components/ContentCard';
import PostResult from '../components/PostResult';
import Replies from '../components/Replies';
import { CardSkeleton, EmptyState } from '../components/ui';
import { fetchContent } from '../services/data';
import { recordInteraction } from '../services/feedAlgo';
import { getFeedEventId, getFeedSessionId, queueFeedEvent } from '../services/feedEvents';
import { useAuth } from '../contexts/AuthContext';

/** Une publication seule (liens partagés /share/:id). */
export default function PostView() {
  const { id } = useParams();
  const { hash } = useLocation();
  const { user } = useAuth();
  const [post, setPost] = useState(undefined);
  const toReplies = hash === '#repondre';
  useEffect(() => {
    if (post?.id && toReplies) document.getElementById('repondre')?.scrollIntoView({ block: 'center' });
  }, [post?.id, toReplies]);
  useEffect(() => {
    fetchContent(id).then((p) => setPost(p || null)).catch(() => setPost(null));
  }, [id]);
  useEffect(() => {
    if (!user?.id || !post?.id) return;
    const sessionId = getFeedSessionId(user.id);
    const eventId = getFeedEventId(user.id, sessionId, 'open_post', post.id);
    recordInteraction(user.id, post, 'open', { eventId });
    queueFeedEvent(user.id, {
      event_id: eventId,
      session_id: sessionId,
      event_type: 'open_post',
      content_id: post.id,
      target_user_id: post.user_id,
    });
  }, [post, user?.id]);
  return (
    <>
      <TopBar back title="Publication" />
      <main className="main">
        {post === undefined ? (
          <CardSkeleton />
        ) : !post ? (
          <EmptyState art="empty" title="Publication introuvable" text="Elle a peut-être été supprimée." action={<Link to="/" className="btn btn--primary">Retour à l’accueil</Link>} />
        ) : (
          <>
            <ContentCard content={post} />
            {user?.id === post.user_id && post.author_type !== 'PAGE_PRO' && <PostResult content={post} />}
            <Replies key={post.id} content={post} autoFocus={toReplies} />
            {post.arcs?.id && (
              <Link to={`/arc/${post.arcs.id}`} className="btn btn--block" style={{ marginTop: 14 }}>
                Voir tout le parcours du projet
              </Link>
            )}
          </>
        )}
      </main>
    </>
  );
}
