import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Gift } from 'lucide-react';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import ContentCard from '../components/ContentCard';
import ProfileShareNudge from '../components/ProfileShareNudge';
import ArcCard from '../components/ArcCard';
import AvatarGallery from '../components/AvatarGallery';
import GiftSheet from '../components/GiftSheet';
import GiphyPicker from '../components/GiphyPicker';
import { Avatar, Button, CardSkeleton, EmptyState, IconLink, Sheet } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { compact, displayName } from '../lib/format';
import { NameBadges, ProfileBadges } from '../components/Badges';
import { RewardShelf } from '../components/Rewards';
import { canReceiveSupport } from '../services/badges';
import { canUseAdvancedProfileCustomization, canUseProfileGifs, canUseProStyle, isGifProfileMediaUrl } from '../lib/planEntitlements';
import { isGifProfilePhoto, isSupportedProfilePhoto, profilePhotoAccept } from '../lib/profileMedia';
import { openSupport } from '../services/payments';
import { userCertifications } from '../services/pages';
import { hasProfileColors, profileBaseBorder, SOCIALS, normalizePrefs, safeProfileAccent, socialHref } from '../lib/profilePrefs';

import SocialIcon from '../components/SocialIcon';
import GitHubContributionGraph from '../components/GitHubContributionGraph';
import {
  fetchFollowCounts,
  fetchPendingArcCollabRequests,
  fetchUser,
  fetchUserArcs,
  fetchUserContent,
  isFollowing,
  openConversation,
  respondToArcCollaboration,
  setFollow,
  updateProfile,
  uploadMedia,
} from '../services/data';
import { PUBLIC_SITE } from '../services/api';
import { recordProfileView } from '../services/value';

function EditProfileSheet({ open, onClose, profile, onSaved }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const profileGifsEnabled = canUseProfileGifs(profile);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [giphyOpen, setGiphyOpen] = useState(false);

  useEffect(() => {
    if (open) setForm({ name: profile.name || '', title: profile.title || '', bio: profile.bio || '', avatar: profile.avatar || '' });
  }, [open, profile]);

  async function pickAvatar(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isGifProfilePhoto(file) && !profileGifsEnabled) {
      toast('info', 'GIF réservé aux abonnés Medium ou supérieurs', 'Un abonnement Medium, Pro ou Elite actif est nécessaire pour utiliser un GIF sur votre profil.');
      e.target.value = '';
      return;
    }
    if (!isSupportedProfilePhoto(file, profileGifsEnabled)) {
      toast('info', 'Format photo non pris en charge', 'Choisissez une photo JPG, PNG, WebP ou AVIF. Les fichiers SVG ne sont pas acceptés.');
      e.target.value = '';
      return;
    }
    try {
      const { url } = await uploadMedia(user.id, file, 'avatars');
      setForm((f) => ({ ...f, avatar: url }));
    } catch (error) {
      toast('error', 'Photo non envoyée', error.message);
    }
  }

  async function save(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const saved = await updateProfile(user.id, {
        name: form.name.trim(),
        title: form.title.trim() || null,
        bio: form.bio.trim() || null,
        avatar: form.avatar || null,
      });
      onSaved(saved);
      toast('success', 'Profil mis à jour');
      onClose();
    } catch (error) {
      toast('error', 'Enregistrement impossible', error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Modifier le profil">
      <form className="stack" onSubmit={save}>
        <label className="row" style={{ gap: 14, cursor: 'pointer' }}>
          <Avatar
            user={{
              ...profile,
              avatar: profileGifsEnabled || !isGifProfileMediaUrl(form.avatar) ? form.avatar : null,
            }}
            size={64}
          />
          <span className="btn btn--sm">
            <Icon name="photo_camera" /> Changer la photo
          </span>
          <input
            type="file"
            accept={profilePhotoAccept(profileGifsEnabled)}
            hidden
            onChange={pickAvatar}
          />
        </label>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          icon={profileGifsEnabled ? 'movie' : 'lock'}
          className={profileGifsEnabled ? undefined : 'profile-gif-locked-action'}
          onClick={() => profileGifsEnabled ? setGiphyOpen(true) : navigate('/abonnements?plan=medium&feature=profile_gifs')}
        >
          {profileGifsEnabled ? 'Choisir un GIF de profil' : 'GIF animé · Medium+'}
        </Button>
        <AvatarGallery
          value={profileGifsEnabled || !isGifProfileMediaUrl(form.avatar) ? form.avatar : null}
          onPick={(url) => setForm((f) => ({ ...f, avatar: url }))}
        />
        <div className="field">
          <label htmlFor="p-name">Nom</label>
          <input id="p-name" className="input" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={60} />
        </div>
        <div className="field">
          <label htmlFor="p-title">Titre</label>
          <input id="p-title" className="input" placeholder="Ex. Développeuse mobile · Goma" value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor="p-bio">Bio</label>
          <textarea id="p-bio" className="textarea" value={form.bio || ''} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={400} />
        </div>
        <Button variant="primary" size="lg" block loading={busy}>
          Enregistrer
        </Button>
      </form>
      </Sheet>
      {giphyOpen && (
        <GiphyPicker
          targetLabel="la photo de profil"
          onClose={() => setGiphyOpen(false)}
          onSelect={(gif) => {
            setForm((current) => ({ ...current, avatar: gif.gifUrl }));
            setGiphyOpen(false);
          }}
        />
      )}
    </>
  );
}

export default function Profile() {
  const { id } = useParams();
  const { user, setUser } = useAuth();
  const { toast, theme: uiTheme } = useUi();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(undefined);
  const [profileError, setProfileError] = useState('');
  const [profileReload, setProfileReload] = useState(0);
  const [content, setContent] = useState(null);
  const [arcs, setArcs] = useState([]);
  const [counts, setCounts] = useState({ followers: 0, following: 0 });
  const [gifting, setGifting] = useState(false);
  const [certs, setCerts] = useState([]);
  const [collabRequests, setCollabRequests] = useState([]);
  const [collabBusy, setCollabBusy] = useState('');
  const [following, setFollowing] = useState(false);
  const [tab, setTab] = useState('proofs');
  const [editing, setEditing] = useState(false);

  const viewerId = user?.id;
  const isMe = viewerId === id;

  useEffect(() => {
    let alive = true;
    setProfile(undefined);
    setProfileError('');
    setContent(null);
    setArcs([]);
    setCounts({ followers: 0, following: 0 });
    setCerts([]);
    setCollabRequests([]);
    setFollowing(false);
    (async () => {
      try {
        const p = await fetchUser(id);
        if (!alive) return;
        setProfile(p);
        if (!p) return;
        const requestPromise = viewerId === id
          ? fetchPendingArcCollabRequests(id).catch((error) => {
              if (alive) toast('error', 'Demandes indisponibles', error.message);
              return [];
            })
          : Promise.resolve([]);
        const results = await Promise.allSettled([
          fetchUserContent(id),
          fetchUserArcs(id),
          fetchFollowCounts(id),
          viewerId && viewerId !== id ? isFollowing(viewerId, id) : false,
          requestPromise,
        ]);
        if (!alive) return;
        const value = (index, fallback) => results[index].status === 'fulfilled' ? results[index].value : fallback;
        setContent(value(0, []));
        setArcs(value(1, []));
        setCounts(value(2, { followers: 0, following: 0 }));
        setCollabRequests(value(4, []));
        userCertifications(id).then((c) => alive && setCerts(c)).catch(() => {});
        setFollowing(value(3, false));
      } catch (error) {
        if (alive) {
          setProfile(null);
          setProfileError(error?.message || 'Impossible de charger ce profil. Vérifie ta connexion puis réessaie.');
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, viewerId, toast, profileReload]);

  async function respondToCollabRequest(request, accept) {
    setCollabBusy(request.id);
    try {
      await respondToArcCollaboration(request.id, user.id, accept);
      setCollabRequests((list) => list.filter((item) => item.id !== request.id));
      if (accept) {
        setArcs(await fetchUserArcs(id));
        toast('success', 'Collaboration acceptée', 'Le projet est maintenant accessible depuis votre profil.');
      } else {
        toast('info', 'Demande refusée');
      }
    } catch (error) {
      toast('error', 'Action impossible', error.message);
    } finally {
      setCollabBusy('');
    }
  }

  // Une visite comptée par membre et par jour.
  const visited = profile?.id;
  useEffect(() => {
    if (visited && visited === id) recordProfileView(viewerId, visited, window.location.pathname);
  }, [visited, id, viewerId]);

  async function toggleFollow() {
    if (!user) return navigate('/connexion');
    const next = !following;
    setFollowing(next);
    setCounts((c) => ({ ...c, followers: c.followers + (next ? 1 : -1) }));
    try {
      await setFollow(user.id, id, next);
    } catch {
      setFollowing(!next);
      setCounts((c) => ({ ...c, followers: c.followers + (next ? -1 : 1) }));
      toast('error', 'Action impossible');
    }
  }

  async function message() {
    if (!user) return navigate('/connexion');
    try {
      const conversationId = await openConversation(id);
      navigate(`/messages/${conversationId}`);
    } catch (error) {
      toast('error', 'Conversation impossible', error.message);
    }
  }

  async function support() {
    if (!user) return navigate(`/connexion?redirect=${encodeURIComponent(`/u/${id}`)}`);
    try {
      await openSupport({ creatorId: id, creatorName: displayName(profile), onSuccess: () => toast('success', 'Soutien envoyé', 'Merci pour ce créateur !') });
    } catch (error) {
      toast('error', 'Soutien indisponible', error.message);
    }
  }

  async function share() {
    const url = `${PUBLIC_SITE}/profile/${id}`;
    try {
      if (navigator.share) await navigator.share({ title: profile?.name, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('success', 'Lien du profil copié');
      }
    } catch {
      /* annulé */
    }
  }

  if (profile === undefined)
    return (
      <>
        <TopBar back title="Profil" />
        <main className="main">
          <CardSkeleton />
        </main>
      </>
    );
  if (!profile)
    return (
      <>
        <TopBar back title="Profil" />
        <main className="main">
          {profileError ? (
            <EmptyState
              art="connection"
              icon="wifi_off"
              title="Profil indisponible"
              text={profileError}
              action={<Button variant="primary" icon="refresh" onClick={() => setProfileReload((value) => value + 1)}>Réessayer</Button>}
            />
          ) : <EmptyState art="empty" icon="person_off" title="Profil introuvable" />}
        </main>
      </>
    );

  const wins = (content || []).filter((c) => c.state === 'success').length;
  const profileGifsEnabled = canUseProfileGifs(profile);
  const visibleAvatar = profileGifsEnabled || !isGifProfileMediaUrl(profile.avatar) ? profile.avatar : null;
  const visibleBanner = profileGifsEnabled || !isGifProfileMediaUrl(profile.banner) ? profile.banner : null;
  const prefs = normalizePrefs(profile.profile_preferences, {
    allowAdvanced: canUseAdvancedProfileCustomization(profile),
    allowPro: canUseProStyle(profile),
    uiTheme,
  });
  const hasColors = hasProfileColors(prefs.appearance, uiTheme);
  const socials = SOCIALS.map(([k, label]) => [k, label, socialHref(k, profile.social_links?.[k])]).filter(([, , h]) => h);
  const hiddenForMe = !isMe && (prefs.privacy.visibility === 'private' || (prefs.privacy.visibility === 'followers' && !following));

  return (
    <>
      <TopBar
        back={!isMe}
        title={displayName(profile)}
        actions={
          <>
            <button className="icon-btn" onClick={share} aria-label="Partager le profil">
              <Icon name="share" />
            </button>
            {isMe && <IconLink to="/reglages" icon="settings" label="Réglages" />}
          </>
        }
      />
      <main
        className={`main profile-page${prefs.appearance.enabled ? ' has-custom-appearance' : ''}${hasColors ? ' has-profile-color' : ''} is-layout-${prefs.appearance.layout} is-panel-${prefs.appearance.panelStyle}`}
        style={{
          '--pa': hasColors ? prefs.appearance.accent : profileBaseBorder(uiTheme),
          '--ps': hasColors ? prefs.appearance.secondary : profileBaseBorder(uiTheme),
          '--profile-base-border': profileBaseBorder(uiTheme),
          '--pa-safe': safeProfileAccent(hasColors ? prefs.appearance.accent : profileBaseBorder(uiTheme), uiTheme),
          '--ps-safe': safeProfileAccent(hasColors ? prefs.appearance.secondary : profileBaseBorder(uiTheme), uiTheme),
        }}
      >
        <div className={`profile-cover is-${prefs.appearance.bannerStyle}`}>
          {visibleBanner && <img src={visibleBanner} alt="" />}
        </div>
        <div className="profile-id">
          <span className={`avatar-frame is-${prefs.appearance.frame}`}><Avatar user={{ ...profile, avatar: visibleAvatar }} size={100} /></span>
          {isMe && (
            <div className="profile-actions">
              <Button icon="edit" onClick={() => navigate('/reglages/profil')}>
                Modifier
              </Button>
            </div>
          )}
        </div>

        <div className="profile-name">
          <h1>
            {displayName(profile)}
            <NameBadges user={profile} size={20} />
          </h1>
          {profile.title && <span className="headline">{profile.title}</span>}
          {profile.location_visible === true && !hiddenForMe && (profile.location_city || profile.location_province || profile.location_country) && (
            <span className="profile-location">
              <Icon name="location_on" size={17} />
              {[profile.location_city, profile.location_province, profile.location_country].filter(Boolean).join(', ')}
            </span>
          )}
        </div>
        {!isMe && (
          <div className="profile-cta">
            <Button variant={following ? undefined : 'primary'} icon={following ? 'check' : 'person_add'} onClick={toggleFollow}>
              {following ? 'Suivi' : 'Suivre'}
            </Button>
            <Button icon="mail" onClick={message}>
              Message
            </Button>
            {canReceiveSupport(profile) && (
              <Button icon="favorite" onClick={support} className="support-btn">
                Soutenir
              </Button>
            )}
          </div>
        )}
        {!isMe && user && !profile.is_bot && (
          <button type="button" className="gift-link" onClick={() => setGifting(true)}><Gift size={17} aria-hidden="true" /> Offrir un abonnement</button>
        )}
        {gifting && <GiftSheet open onClose={() => setGifting(false)} member={profile} />}
        <ProfileBadges user={profile} />
        {!hiddenForMe && <RewardShelf userId={id} isMe={isMe} profile={{ ...profile, avatar: visibleAvatar }} />}
        {certs.length > 0 && (
          <div className="profile-badges">
            {certs.map((c) => (
              <Link key={c.id} to={`/page/${c.professional_pages?.slug || c.page_id}`} className="profile-chip cert-chip">
                <Icon name="verified_user" size={15} />
                {c.title} · {c.professional_pages?.name || 'Page pro'}
              </Link>
            ))}
          </div>
        )}
        {profile.bio && <p className="profile-bio">{profile.bio}</p>}
        {prefs.privacy.showSocials && socials.length > 0 && (
          <div className="profile-socials">
            {socials.map(([k, label, href]) => (
              <a key={k} href={href} target={k === 'email' ? undefined : '_blank'} rel="noopener noreferrer" title={label} aria-label={label}>
                <SocialIcon name={k} size={36} />
              </a>
            ))}
          </div>
        )}
        {(isMe || prefs.privacy.showStats) && (
        <div className="profile-counts">
          <span><strong>{compact(counts.followers)}</strong>abonnés</span>
          <span><strong>{compact(counts.following)}</strong>abonnements</span>
          <span><strong>{wins}</strong>{wins > 1 ? 'avancées' : 'avancée'}</span>
        </div>
        )}

        {!hiddenForMe && prefs.privacy.showActivity && prefs.privacy.githubGraphVisible && (
          <GitHubContributionGraph
            userId={id}
            isOwner={isMe}
            accent={safeProfileAccent(prefs.appearance.accent, uiTheme)}
            secondary={safeProfileAccent(prefs.appearance.secondary, uiTheme)}
            panelStyle={prefs.appearance.panelStyle}
            graphStyle={prefs.appearance.githubGraphStyle}
          />
        )}

        {isMe && (
          <Link to="/fata" className="fata-strip" style={{ marginTop: 18 }}>
            <img src="/icons/fata.webp" alt="" />
            <div className="grow">
              <strong>Challenge Fata × XERA1</strong>
              <span>Reliez votre compte Fata et suivez vos trois étapes.</span>
            </div>
            <Icon name="chevron_right" />
          </Link>
        )}

        {isMe && collabRequests.length > 0 && (
          <section className="card card--pad stack" aria-labelledby="collab-requests-title" style={{ marginTop: 18 }}>
            <div className="section-title" style={{ margin: 0 }}>
              <h2 id="collab-requests-title">Demandes de collaboration</h2>
              <span className="muted">{collabRequests.length}</span>
            </div>
            {collabRequests.map((request) => (
              <div key={request.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <div className="row grow" style={{ gap: 10, minWidth: 180 }}>
                  <Avatar user={request.collaborator} size={38} />
                  <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                    <Link to={`/u/${request.collaborator_id}`} className="strong">{request.collaborator?.name || 'Membre'}</Link>
                    <span className="muted">Souhaite collaborer sur <Link to={`/arc/${request.arc_id}`}>{request.arc?.title || 'un projet'}</Link></span>
                  </div>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <Button size="sm" variant="primary" icon="check" loading={collabBusy === request.id} onClick={() => respondToCollabRequest(request, true)}>
                    Accepter
                  </Button>
                  <Button size="sm" variant="ghost" icon="close" disabled={collabBusy === request.id} onClick={() => respondToCollabRequest(request, false)}>
                    Refuser
                  </Button>
                </div>
              </div>
            ))}
          </section>
        )}

        <div className="underline-tabs" role="tablist" style={{ marginTop: 18 }}>
          {[
            ['proofs', 'Preuves', content?.length],
            ['arcs', 'Projets', arcs.length],
          ].map(([key, label, n]) => (
            <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>
              {label} {n ? <span className="muted">· {n}</span> : null}
            </button>
          ))}
        </div>

        <div className="profile-content" style={{ marginTop: 16 }}>
          {hiddenForMe ? (
            <EmptyState art="empty" icon="lock" title="Profil privé" text={prefs.privacy.visibility === 'followers' ? 'Suivez ce membre pour voir ses preuves et ses projets.' : 'Ce membre a choisi de garder son activité privée.'} />
          ) : tab === 'proofs' ? (
            content === null ? (
              <CardSkeleton />
            ) : content.length === 0 ? (
              <EmptyState art="proof"
                icon="photo_camera"
                title={isMe ? 'Publiez votre première preuve' : 'Aucune preuve publiée'}
                action={isMe && <Link to="/creer/preuve" className="btn btn--primary"><Icon name="add" /> Publier</Link>}
              />
            ) : (
              content.map((c, i) => <ContentCard key={c.id} content={c} index={i} allowValidation />)
            )
          ) : arcs.length === 0 ? (
            <EmptyState art="launch"
              icon="flag"
              title={isMe ? 'Lancez votre premier projet' : 'Aucun projet'}
              action={isMe && <Link to="/creer/arc" className="btn btn--primary"><Icon name="add" /> Nouvel ARC</Link>}
            />
          ) : (
            <div className="arc-grid">
              {arcs.map((a) => (
                <ArcCard key={a.id} arc={a} showAuthor={a._collabRole === 'collaborator'} />
              ))}
            </div>
          )}
        </div>
      </main>
      {isMe && <ProfileShareNudge userId={id} />}
      {isMe && (
        <EditProfileSheet
          open={editing}
          onClose={() => setEditing(false)}
          profile={profile}
          onSaved={(saved) => {
            setProfile((p) => ({ ...p, ...saved }));
            setUser((u) => ({ ...u, ...saved }));
          }}
        />
      )}
    </>
  );
}
