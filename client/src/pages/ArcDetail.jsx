import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import ContentCard from '../components/ContentCard';
import MediaViewer from '../components/MediaViewer';
import ProjectCircle from '../components/ProjectCircle';
import { Avatar, Badge, Button, CardSkeleton, EmptyState, IconLink, Sheet, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { apiFetch } from '../services/api';
import { ARC_STAGES, ARC_STATUS, stageLabel } from '../lib/format';
import {
  deleteArc,
  fetchArc,
  fetchArcCollaborationStatus,
  fetchArcCollaborators,
  fetchArcContent,
  fetchArcValidations,
  leaveArcCollaboration,
  milestoneList,
  requestArcCollaboration,
  updateArc,
  validateMilestone,
} from '../services/data';
import { syncQueue } from '../services/fata';

/** Modifier un ARC (mêmes champs que l'ancienne interface) ou le supprimer. */
function ArcEditSheet({ open, onClose, arc, onSaved }) {
  const { toast } = useUi();
  const navigate = useNavigate();
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setF({ title: arc.title || '', goal: arc.goal || '', description: arc.description || '', milestones: milestoneList(arc).map((m) => m.title).join('\n'), status: arc.status || 'in_progress', stage_level: arc.stage_level || 'idee' });
  }, [open, arc]);
  if (!f) return null;
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await updateArc(arc.id, {
        title: f.title.trim(),
        goal: f.goal.trim() || null,
        description: f.description.trim() || null,
        milestones: f.milestones.split(/\r?\n/).map((t) => t.trim()).filter(Boolean).map((title) => ({ title })),
        status: f.status,
        stage_level: f.stage_level,
      });
      onSaved(saved);
      toast('success', 'Projet mis à jour');
      onClose();
    } catch (err) {
      toast('error', 'Modification impossible', err.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!window.confirm('Supprimer ce projet ? Ses preuves resteront sur votre profil.')) return;
    try {
      await deleteArc(arc.id);
      toast('success', 'Projet supprimé');
      navigate(`/u/${arc.user_id}`, { replace: true });
    } catch (err) {
      toast('error', 'Suppression impossible', err.message);
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Modifier le projet">
      <form className="stack" onSubmit={save}>
        <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required maxLength={90} aria-label="Titre" />
        <input className="input" value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} placeholder="Objectif" maxLength={160} aria-label="Objectif" />
        <textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Description" aria-label="Description" />
        <div className="field">
          <label htmlFor="ae-ms">Jalons (un par ligne)</label>
          <textarea id="ae-ms" className="textarea" value={f.milestones} onChange={(e) => setF({ ...f, milestones: e.target.value })} />
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <select className="select grow" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Statut">
            {Object.entries(ARC_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select className="select grow" value={f.stage_level} onChange={(e) => setF({ ...f, stage_level: e.target.value })} aria-label="Étape">
            {ARC_STAGES.map((st) => <option key={st.value} value={st.value}>{st.label}</option>)}
          </select>
        </div>
        <Button variant="primary" block loading={busy} icon="save">Enregistrer</Button>
        <Button type="button" variant="ghost" block className="btn--danger" icon="delete" onClick={remove}>Supprimer le projet</Button>
      </form>
    </Sheet>
  );
}

function ValidateSheet({ open, onClose, arc, proofs, isOwner, onDone }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const eligible = proofs.filter((p) => (p.media_url || p.media_urls?.length) && String(p.description || '').trim());
  const [contentId, setContentId] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setContentId(eligible[0]?.id || '');
      setComment('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit(e) {
    e.preventDefault();
    if (isOwner && !comment.trim()) return;
    setBusy(true);
    try {
      const res = await validateMilestone({ arcId: arc.id, contentId, validatorId: user.id, isOwner, comment });
      if (res?.duplicate) toast('info', 'Déjà validé', 'Votre validation existe déjà pour cette preuve.');
      else {
        toast('success', 'Jalon validé', isOwner ? 'La confirmation part vers Fata si cet ARC est inscrit au challenge.' : 'Merci pour votre retour.');
        if (isOwner) syncQueue().catch(() => {});
      }
      onDone();
      onClose();
    } catch (error) {
      toast('error', 'Validation impossible', error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Valider un jalon">
      {eligible.length === 0 ? (
        <EmptyState art="proof"
          icon="add_photo_alternate"
          title="Il faut d'abord une preuve"
          text="Un jalon se valide avec une preuve qui a un média et une description."
          action={
            <Link to={`/creer/preuve?arc=${arc.id}`} className="btn btn--primary">
              <Icon name="add" /> Publier une preuve
            </Link>
          }
        />
      ) : (
        <form className="stack" onSubmit={submit}>
          <div className="field">
            <label htmlFor="v-proof">Preuve qui montre le résultat</label>
            <select id="v-proof" className="select" value={contentId} onChange={(e) => setContentId(e.target.value)}>
              {eligible.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || 'Preuve'} {p.day_number != null ? `· jour ${p.day_number}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="v-comment">{isOwner ? 'Résultat obtenu *' : 'Votre retour (facultatif)'}</label>
            <textarea
              id="v-comment"
              className="textarea"
              placeholder={isOwner ? 'Ex. La synchronisation fonctionne avec 6 boutiques, sans doublon.' : 'Ce que vous avez constaté'}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              required={isOwner}
            />
            {isOwner && <span className="hint">Cette description accompagne la validation du jalon.</span>}
          </div>
          <Button variant="primary" size="lg" block icon="task_alt" loading={busy} disabled={isOwner && !comment.trim()}>
            Valider le jalon
          </Button>
        </form>
      )}
    </Sheet>
  );
}

const PARTNER_SHARE_FIELDS = [
  ['project_core', 'Informations principales du projet', 'Titre, objectif et description. Indispensable au partage.'],
  ['project_progress', 'Progression et jalons XERA1', 'Statut, étape, jalons et date de mise à jour.'],
  ['project_media', 'Image de couverture', 'Couverture publique du projet.'],
  ['creator_profile', 'Mon profil public XERA1', 'Nom public, avatar et lien vers mon profil.'],
  ['creator_message', 'Message pour ce partenaire', 'Un message facultatif que vous écrivez pour cette transmission.'],
];

function PartnerSharingSheet({ open, onClose, arc, partners, onSubmitted }) {
  const { toast } = useUi();
  const [partner, setPartner] = useState(null);
  const [note, setNote] = useState('');
  const [sharedFields, setSharedFields] = useState(['project_core']);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setPartner(null);
      setNote('');
      setSharedFields(['project_core']);
      setAcknowledged(false);
    }
  }, [open, arc?.id]);

  if (!open) return null;

  function choosePartner(item) {
    const allowed = item.requested_data_fields || ['project_core'];
    setPartner(item);
    setNote(item.submission?.creator_note || '');
    setSharedFields(['project_core', ...(item.submission?.shared_fields || []).filter((field) => allowed.includes(field) && field !== 'project_core')]);
    setAcknowledged(false);
  }

  function toggleField(field, checked) {
    setSharedFields((current) => field === 'project_core' ? current
      : checked ? [...new Set([...current, field])] : current.filter((item) => item !== field));
  }

  async function submit(event) {
    event.preventDefault();
    if (!partner || !acknowledged) return;
    setBusy(true);
    try {
      const response = await apiFetch('/api/partner-submissions', {
        method: 'POST',
        body: {
          project_id: arc.id,
          integration_slug: partner.integration_slug,
          shared_fields: sharedFields,
          consent_version: partner.consent_version,
          note: sharedFields.includes('creator_message') ? note.trim() : '',
        },
      });
      onSubmitted(partner.integration_slug, response.submission);
      toast('success', 'Projet transmis', 'Votre partage avec ' + partner.name + ' et la version du consentement sont enregistrés.');
      onClose();
    } catch (error) {
      toast('error', 'Transmission impossible', error.message);
    } finally {
      setBusy(false);
    }
  }

  const visiblePartners = partners.filter((item) => item.available || item.submission);
  return (
    <Sheet open={open} onClose={onClose} title={partner ? 'Partager avec ' + partner.name : 'Partenaires XERA1'}>
      {!partner ? (
        <div className="stack">
          <p className="muted" style={{ marginTop: 0 }}>Choisissez à qui transmettre « {arc.title} ». Chaque partenaire indique sa finalité, sa politique de confidentialité et les données qu’il demande.</p>
          {visiblePartners.length === 0 ? <EmptyState art="verified" title="Aucun partenaire disponible" text="Aucun partenaire n’accepte actuellement les projets transmis par les créateurs." /> : visiblePartners.map((item) => (
            <article key={item.integration_slug} className="card card--pad stack" style={{ gap: 10 }}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                {item.logo_url ? <img src={item.logo_url} alt="" width="44" height="44" loading="lazy" referrerPolicy="no-referrer" style={{ objectFit: 'contain', borderRadius: 10 }} /> : <span className="lead-icon"><Icon name="handshake" /></span>}
                <div className="stack grow" style={{ gap: 4 }}>
                  <strong>{item.name}</strong>
                  {item.website_url && <a href={item.website_url} target="_blank" rel="noreferrer">Site officiel</a>}
                  <span className="muted" style={{ fontSize: 13 }}>{item.sharing_purpose || item.description || 'Partenaire de l’écosystème XERA1.'}</span>
                </div>
                {item.submission && <Badge icon="history">{PARTNER_SUBMISSION_STATUS[item.submission.status]?.[0] || item.submission.status}</Badge>}
              </div>
              {item.available ? <Button variant="primary" icon="send" onClick={() => choosePartner(item)}>{item.submission ? 'Relire et renvoyer' : 'Choisir et voir le consentement'}</Button> : <span className="muted" style={{ fontSize: 13 }}>Ce partenaire n’accepte plus de nouvelles transmissions.</span>}
            </article>
          ))}
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          <Button type="button" variant="ghost" icon="arrow_back" onClick={() => setPartner(null)}>Retour aux partenaires</Button>
          <div className="card card--pad stack" style={{ gap: 8 }}>
            <div className="row" style={{ alignItems: 'center', gap: 10 }}>
              {partner.logo_url && <img src={partner.logo_url} alt="" width="40" height="40" loading="lazy" referrerPolicy="no-referrer" style={{ objectFit: 'contain', borderRadius: 8 }} />}
              <Badge icon="handshake">{partner.name} · consentement v{partner.consent_version}</Badge>
            </div>
            <p style={{ margin: 0 }}>Vous allez transmettre <strong>{arc.title}</strong>.</p>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>{partner.sharing_purpose || partner.description || 'Le partenaire examinera les informations que vous sélectionnez.'}</p>
            {partner.privacy_policy_url && <a href={partner.privacy_policy_url} target="_blank" rel="noreferrer">Lire la politique de confidentialité de {partner.name}</a>}
          </div>
          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
            <legend style={{ fontWeight: 700, marginBottom: 8 }}>Choisissez précisément les données transmises</legend>
            {PARTNER_SHARE_FIELDS.filter(([field]) => (partner.requested_data_fields || []).includes(field)).map(([field, label, description]) => (
              <label key={field} className="row card card--pad" style={{ alignItems: 'flex-start', gap: 10, cursor: field === 'project_core' ? 'default' : 'pointer' }}>
                <input type="checkbox" checked={sharedFields.includes(field)} disabled={field === 'project_core'} onChange={(event) => toggleField(field, event.target.checked)} />
                <span className="stack grow" style={{ gap: 3 }}><strong>{label}{field === 'project_core' ? ' · toujours transmis' : ''}</strong><span className="muted" style={{ fontSize: 13 }}>{description}</span></span>
              </label>
            ))}
          </fieldset>
          {sharedFields.includes('creator_message') && <label className="field"><span>Message pour {partner.name} <span className="muted">(facultatif)</span></span><textarea className="textarea" rows={4} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ajoutez un contexte utile pour cette transmission." /></label>}
          <div className="card card--pad row" style={{ alignItems: 'center', gap: 10 }}>
            <img src="https://xera1.xyz/icons/logo.png" alt="Logo XERA1" width="32" height="32" style={{ objectFit: 'contain' }} />
            <span className="muted" style={{ fontSize: 13 }}>Le partenaire est informé que ce projet provient de XERA1. La réponse de l’API fournit notre nom, logo et lien d’attribution.</span>
          </div>
          <label className="row card card--pad" style={{ alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} required />
            <span className="muted" style={{ fontSize: 13 }}>J’autorise {partner.name} à traiter les champs sélectionnés ci-dessus pour la finalité indiquée. J’ai consulté sa politique de confidentialité. Je peux demander le retrait de cette transmission depuis XERA1.</span>
          </label>
          <Button type="submit" variant="primary" icon="send" loading={busy} disabled={!acknowledged || sharedFields.length === 0}>
            {partner.submission ? 'Enregistrer mon nouveau consentement et renvoyer' : 'Transmettre mon projet'}
          </Button>
        </form>
      )}
    </Sheet>
  );
}

const PARTNER_SUBMISSION_STATUS = {
  submitted: ['Transmis au partenaire', 'schedule'],
  under_review: ['En cours d’examen', 'rate_review'],
  approved: ['Approuvé', 'verified'],
  changes_requested: ['Modifications demandées', 'edit_note'],
  rejected: ['Non retenu', 'info'],
  published: ['Publié par le partenaire', 'public'],
  withdrawal_requested: ['Retrait demandé au partenaire', 'hourglass_top'],
  withdrawn: ['Retiré', 'undo'],
};

export default function ArcDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [arc, setArc] = useState(undefined);
  const [proofs, setProofs] = useState([]);
  const [validations, setValidations] = useState([]);
  const [sheet, setSheet] = useState(false);
  const [viewer, setViewer] = useState(null);
  const [editArc, setEditArc] = useState(false);
  const [collabStatus, setCollabStatus] = useState(null);
  const [collaborators, setCollaborators] = useState([]);
  const [collabBusy, setCollabBusy] = useState(false);
  const [partnerDirectory, setPartnerDirectory] = useState([]);
  const [partnerSheet, setPartnerSheet] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState('');
  const { toast } = useUi();

  const load = useCallback(async () => {
    let a;
    try {
      let p;
      let v;
      [a, p, v] = await Promise.all([fetchArc(id), fetchArcContent(id), fetchArcValidations(id)]);
      setArc(a);
      setProofs(p);
      setValidations(v);
    } catch (error) {
      setArc(null);
      toast('error', 'Projet indisponible', error.message);
      return;
    }

    try {
      const [status, members] = await Promise.all([
        fetchArcCollaborationStatus(id, user?.id),
        fetchArcCollaborators(id),
      ]);
      setCollabStatus(status);
      setCollaborators(members);
      if (a && user?.id === a.user_id && !a.page_id) {
        apiFetch(`/api/partner-submissions?project_id=${encodeURIComponent(a.id)}`)
          .then((response) => setPartnerDirectory(response.partners || []))
          .catch(() => setPartnerDirectory([]));
      } else {
        setPartnerDirectory([]);
      }
    } catch (error) {
      setCollabStatus(null);
      setCollaborators([]);
      toast('error', 'Collaboration indisponible', error.message);
    }
  }, [id, user?.id, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (arc === undefined)
    return (
      <>
        <TopBar back title="Projet" />
        <main className="main">
          <CardSkeleton />
        </main>
      </>
    );
  if (!arc)
    return (
      <>
        <TopBar back title="Projet" />
        <main className="main">
          <EmptyState art="launch" icon="flag" title="Projet introuvable" text="Il a peut-être été supprimé ou rendu privé." />
        </main>
      </>
    );

  const isOwner = user?.id === arc.user_id;
  const isCollaborator = collabStatus === 'accepted';
  const canContribute = isOwner || isCollaborator;
  const milestones = milestoneList(arc);
  const validatedIds = new Set(validations.map((v) => v.content_id));
  const doneCount = Math.min(arc.validated ?? new Set(validations.filter((v) => v.validation_type === 'self_reported').map((v) => v.content_id)).size, milestones.length);
  const status = ARC_STATUS[arc.status] || ARC_STATUS.in_progress;
  const wins = proofs.filter((p) => p.state === 'success').length;

  async function changeCollaboration(action) {
    if (!user) return;
    if (action === 'leave' && !window.confirm('Quitter la collaboration sur ce projet ?')) return;
    setCollabBusy(true);
    try {
      if (action === 'request') {
        const status = await requestArcCollaboration(arc.id, arc.user_id, user.id);
        setCollabStatus(status);
        toast(status === 'accepted' ? 'info' : 'success', status === 'accepted' ? 'Déjà collaborateur' : 'Demande envoyée');
      } else {
        await leaveArcCollaboration(arc.id, user.id);
        setCollabStatus('left');
        setCollaborators((members) => members.filter((member) => member.id !== user.id));
        toast('info', 'Collaboration quittée', 'Vous ne recevrez plus les mises à jour de ce projet.');
      }
    } catch (error) {
      toast('error', 'Action impossible', error.message);
    } finally {
      setCollabBusy(false);
    }
  }

  async function withdrawPartnerSubmission(partner) {
    if (!window.confirm(`Demander à ${partner.name} le retrait des données partagées ? L’accès de ce partenaire à cette transmission sera immédiatement masqué par l’API XERA1.`)) return;
    setWithdrawBusy(partner.integration_slug);
    try {
      const response = await apiFetch(`/api/partner-submissions/${encodeURIComponent(partner.integration_slug)}/${encodeURIComponent(arc.id)}/withdraw`, { method: 'POST' });
      setPartnerDirectory((items) => items.map((item) => item.integration_slug === partner.integration_slug ? { ...item, submission: response.submission } : item));
      toast('success', 'Demande de retrait envoyée', 'Le partenaire doit supprimer les copies conservées de son côté.');
    } catch (error) {
      toast('error', 'Retrait impossible', error.message);
    } finally {
      setWithdrawBusy('');
    }
  }

  return (
    <>
      <TopBar
        back
        title={arc.title}
        actions={
          (isOwner || isCollaborator) && (
            <>
              {canContribute && <IconLink to={`/creer/preuve?arc=${arc.id}`} icon="add_photo_alternate" label="Ajouter une preuve" />}
              {isOwner && !arc.page_id && (
                <button className="icon-btn" onClick={() => setPartnerSheet(true)} aria-label="Partager avec un partenaire" title="Partager avec un partenaire"><Icon name="send" /></button>
              )}
              {isOwner && <button className="icon-btn" onClick={() => setEditArc(true)} aria-label="Modifier le projet"><Icon name="edit" /></button>}
            </>
          )
        }
      />
      {isOwner && <ArcEditSheet open={editArc} onClose={() => setEditArc(false)} arc={arc} onSaved={(saved) => setArc((a) => ({ ...a, ...saved }))} />}
      {isOwner && <PartnerSharingSheet open={partnerSheet} onClose={() => setPartnerSheet(false)} arc={arc} partners={partnerDirectory} onSubmitted={(slug, submission) => setPartnerDirectory((items) => items.map((item) => item.integration_slug === slug ? { ...item, submission } : item))} />}
      <main className="main">
        <section className="arc-hero">
          <div className="cover" onClick={() => arc.media_url && setViewer(arc.media_url)} role={arc.media_url ? 'button' : undefined} aria-label={arc.media_url ? 'Voir la couverture en grand' : undefined}>
            {arc.media_url ? <img src={arc.media_url} alt="" /> : <div className="arc-cover-fallback" style={{ height: '100%' }}><Icon name="flag" size={48} /></div>}
          </div>
          <MediaViewer src={viewer} alt={arc.title} onClose={() => setViewer(null)} />
        </section>
        <div className="arc-title-block">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <Badge tone={status.tone} icon={status.icon}>{status.label}</Badge>
            {stageLabel(arc.stage_level) && <Badge icon="stairs">{stageLabel(arc.stage_level)}</Badge>}
          </div>
          <h1>{arc.title}</h1>
          {arc.goal && <p className="goal">{arc.goal}</p>}
          {arc.users && (
            <Link to={`/u/${arc.user_id}`} className="row" style={{ gap: 10 }}>
              <Avatar user={arc.users} size={32} />
              <UserName user={arc.users} />
            </Link>
          )}
        </div>

        {arc.description && <p style={{ color: 'var(--text-2)', marginTop: 16, whiteSpace: 'pre-line' }}>{arc.description}</p>}

        {isOwner && partnerDirectory.filter((partner) => partner.submission).map((partner) => {
          const submission = partner.submission;
          const statusInfo = PARTNER_SUBMISSION_STATUS[submission.status];
          return (
            <section key={partner.integration_slug} className="card card--pad stack" style={{ gap: 8, marginTop: 16 }} aria-label={`Transmission à ${partner.name}`}>
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <strong className="row" style={{ gap: 8 }}><Icon name={statusInfo?.[1] || 'handshake'} />{partner.name} · {statusInfo?.[0] || submission.status}</strong>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  {partner.available && ['changes_requested', 'rejected', 'withdrawn'].includes(submission.status) && <Button size="sm" variant="primary" icon="send" onClick={() => setPartnerSheet(true)}>Renvoyer</Button>}
                  {!['withdrawal_requested', 'withdrawn'].includes(submission.status) && <Button size="sm" variant="ghost" className="btn--danger" icon="undo" loading={withdrawBusy === partner.integration_slug} onClick={() => withdrawPartnerSubmission(partner)}>Demander le retrait</Button>}
                </div>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>Champs partagés : {(submission.shared_fields || ['project_core']).map((field) => PARTNER_SHARE_FIELDS.find(([key]) => key === field)?.[1] || field).join(' · ')} · consentement v{submission.consent_version || 'legacy'}</span>
              {submission.consented_at && <span className="muted" style={{ fontSize: 12 }}>Accord enregistré le {new Date(submission.consented_at).toLocaleString('fr-FR')}</span>}
              {submission.review_note && <p className="muted" style={{ margin: 0, whiteSpace: 'pre-line' }}>{submission.review_note}</p>}
              {submission.external_reference && <span className="muted" style={{ fontSize: 12 }}>Référence du partenaire : {submission.external_reference}</span>}
            </section>
          );
        })}

        {!isOwner && user && (
          <section className="card card--pad stack" aria-label="Collaboration" style={{ marginTop: 18 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div className="stack" style={{ gap: 3 }}>
                <strong>{isCollaborator ? 'Vous collaborez sur ce projet' : collabStatus === 'pending' ? 'Demande en attente' : 'Rejoindre le projet'}</strong>
                <span className="muted">
                  {isCollaborator
                    ? 'Vous pouvez publier des preuves dans ce parcours.'
                    : collabStatus === 'pending'
                      ? 'Le propriétaire doit accepter votre demande.'
                      : 'Demandez au propriétaire de contribuer à ce parcours.'}
                </span>
              </div>
              {isCollaborator ? (
                <Button variant="ghost" className="btn--danger" icon="logout" loading={collabBusy} onClick={() => changeCollaboration('leave')}>
                  Quitter
                </Button>
              ) : collabStatus === 'pending' ? (
                <Badge tone="warning" icon="schedule">En attente</Badge>
              ) : (
                <Button variant="primary" icon="handshake" loading={collabBusy} onClick={() => changeCollaboration('request')}>
                  Demander à collaborer
                </Button>
              )}
            </div>
          </section>
        )}

        {!arc.page_id && <ProjectCircle arc={arc} user={user} isOwner={isOwner} />}

        {collaborators.length > 0 && (
          <section className="stack" aria-label="Collaborateurs" style={{ marginTop: 18 }}>
            <h2 className="section-title">Collaborateurs</h2>
            <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
              {collaborators.map((member) => (
                <Link key={member.id} to={`/u/${member.id}`} className="row card card--pad" style={{ gap: 9, padding: '8px 12px' }}>
                  <Avatar user={member} size={30} />
                  <UserName user={member} />
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="stats" style={{ marginTop: 18 }}>
          <div className="stat"><strong>{proofs.length}</strong><span>Preuves</span></div>
          <div className="stat"><strong>{wins}</strong><span>Avancées</span></div>
          <div className="stat"><strong>{doneCount}/{milestones.length}</strong><span>Jalons</span></div>
        </div>

        <div className="section-title">
          <h2>Jalons</h2>
          {user && proofs.length > 0 && (
            <Button size="sm" icon="task_alt" onClick={() => setSheet(true)}>
              {isOwner ? 'Valider un jalon' : 'Témoigner'}
            </Button>
          )}
        </div>
        {milestones.length ? (
          <ol className="timeline card card--pad">
            {milestones.map((m, i) => (
              <li key={i} className={i < doneCount ? 'is-done' : ''}>
                <span className="node">{i < doneCount ? <Icon name="check" size={18} /> : i + 1}</span>
                <span className="label">
                  {m.title}
                  <small>{i < doneCount ? 'Validé' : i === doneCount ? 'Prochaine étape' : 'À venir'}</small>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">Aucun jalon défini.</p>
        )}

        <div className="section-title">
          <h2>Parcours</h2>
          <span className="muted" style={{ fontSize: 13 }}>{proofs.length} preuve{proofs.length > 1 ? 's' : ''}</span>
        </div>
        {proofs.length === 0 ? (
          <EmptyState art="proof"
            icon="photo_camera"
            title="Pas encore de preuve"
            text={isOwner ? 'Publiez votre première preuve pour lancer le parcours.' : 'Le parcours de ce projet commence bientôt.'}
            action={canContribute && <Link to={`/creer/preuve?arc=${arc.id}`} className="btn btn--primary"><Icon name="add" /> Publier une preuve</Link>}
          />
        ) : (
          proofs.map((p, i) => <ContentCard key={p.id} content={{ ...p, arcs: null }} index={i} milestone={validatedIds.has(p.id)} allowValidation />)
        )}
      </main>
      {user && <ValidateSheet open={sheet} onClose={() => setSheet(false)} arc={arc} proofs={proofs} isOwner={isOwner} onDone={load} />}
    </>
  );
}
