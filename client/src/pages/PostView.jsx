import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import ContentCard from '../components/ContentCard';
import { CardSkeleton, EmptyState } from '../components/ui';
import { fetchContent } from '../services/data';
import { recordInteraction } from '../services/feedAlgo';
import { getFeedEventId, getFeedSessionId, queueFeedEvent } from '../services/feedEvents';
import { useAuth } from '../contexts/AuthContext';

/** Une publication seule (liens partagés /share/:id). */
export default function PostView() {
  const { id } = useParams();
  const { user } = useAuth();
  const [post, setPost] = useState(undefined);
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
