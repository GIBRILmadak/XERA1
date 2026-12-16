import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Medal from '../components/Medal';
import { StarterBar } from '../components/StarterPath';
import { Button, EmptyState } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { displayName } from '../lib/format';
import { FAMILIES } from '../lib/rewards';
import { STARTER_GOAL } from '../lib/starterPath';
import { drawStarterStory } from '../lib/starterStory';
import { PUBLIC_SITE } from '../services/api';
import { fetchStarterPosts } from '../services/community';

/** Fin du parcours : médaille « Bâtisseur lancé » et image à partager. */
export default function StarterStory() {
  const { user } = useAuth();
  const { toast } = useUi();
  const [count, setCount] = useState(null);
  const [story, setStory] = useState(null); // { file, url }
  const [failed, setFailed] = useState(false);
  const name = displayName(user);

  useEffect(() => {
    let alive = true;
    let url;
    (async () => {
      const posts = await fetchStarterPosts(user.id);
      if (!alive) return;
      setCount(posts.length);
      if (posts.length < STARTER_GOAL) return;
      const blob = await drawStarterStory({ posts, name, heading: 'Mes 3 premières preuves', badge: 'Bâtisseur lancé' });
      if (!alive) return;
      url = URL.createObjectURL(blob);
      setStory({ url, file: new File([blob], 'xera1-mes-3-premieres-preuves.jpg', { type: 'image/jpeg' }) });
    })().catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [user.id, name]);

  async function share() {
    const link = `${PUBLIC_SITE}/profile/${user.id}`;
    try {
      if (navigator.canShare?.({ files: [story.file] })) {
        await navigator.share({ files: [story.file], text: link });
        return;
      }
      const anchor = document.createElement('a');
      anchor.href = story.url;
      anchor.download = story.file.name;
      anchor.click();
      await navigator.clipboard.writeText(link);
      toast('success', 'Image enregistrée', 'Le lien de votre profil est copié : collez-le avec l’image.');
    } catch (error) {
      if (error?.name !== 'AbortError') toast('info', 'Partage indisponible', 'Appuyez longuement sur l’image pour l’enregistrer.');
    }
  }

  const unavailable = failed && count === null;
  return (
    <>
      <TopBar back title="Mes débuts" />
      <main className="main starter-story">
        {unavailable || (count !== null && count < STARTER_GOAL) ? (
          <EmptyState
            art="proof"
            title={unavailable ? 'Page indisponible' : 'Encore un peu de chemin'}
            text={unavailable ? 'Vérifiez votre connexion puis réessayez.' : 'Votre histoire se débloque après trois preuves.'}
            action={<Link to="/" className="btn btn--primary">Retour à l’accueil</Link>}
          />
        ) : count === null ? (
          <span className="spinner" />
        ) : (
          <>
            <StarterBar done={STARTER_GOAL} />
            <span className="starter-story-medal"><Medal family={FAMILIES[0]} level={FAMILIES[0].levels[1]} locked={false} size={120} /></span>
            <h1>Bravo, c’est lancé !</h1>
            <p className="muted">Trois preuves publiées : la médaille « Bâtisseur lancé » est sur votre profil. Voici votre histoire, prête à partager.</p>
            {story ? (
              <>
                <img className="starter-story-image" src={story.url} alt="Mes 3 premières preuves" />
                <Button variant="primary" size="lg" block icon="ios_share" onClick={share}>Partager mon histoire</Button>
              </>
            ) : failed ? (
              <p className="muted">L’image n’a pas pu être créée, mais votre médaille est bien là.</p>
            ) : (
              <span className="spinner" />
            )}
            <Link to={`/u/${user.id}`} className="btn btn--block"><Icon name="person" /> Voir mon profil</Link>
          </>
        )}
      </main>
    </>
  );
}
