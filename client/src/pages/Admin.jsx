import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Art from '../components/Illustrations';
import { Avatar, Badge, Button, EmptyState, Skeleton, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { apiFetch } from '../services/api';
import { SUPER_ADMIN_ID, USER_BADGE_COLUMNS } from '../services/badges';
import { supabase } from '../services/supabase';
import { DEMO } from '../services/demo';
import { timeAgo } from '../lib/format';
import AdCard from '../components/AdCard';
import MediaPicker from '../components/MediaPicker';
import { AD_THEMES } from '../services/feed';
import { fetchGrowthReport } from '../services/value';

const TABS = [
  ['pulse', 'monitoring', 'Vue d’ensemble'],
  ['growth', 'trending_up', 'Nouveaux membres'],
  ['payments', 'payments', 'Paiements'],
  ['withdrawals', 'account_balance_wallet', 'Retraits'],
  ['codes', 'sell', 'Codes promo'],
  ['partners', 'handshake', 'Partenariats'],
  ['partner-api', 'api', 'API partenaires'],
  ['ads', 'ads_click', 'Pubs XERA1'],
  ['announcements', 'campaign', 'Annonces'],
  ['badges', 'verified', 'Badges'],
  ['moderation', 'gavel', 'Modération'],
  ['reports', 'report', 'Messages signalés'],
  ['bots', 'smart_toy', 'Bots'],
  ['feedback', 'reviews', 'Retours'],
  ['email', 'forward_to_inbox', 'E-mail à tous'],
];

const fmtDate = (v) => (v ? new Date(v).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const api = (path, opts) => (DEMO ? Promise.resolve({}) : apiFetch(path, opts));

function useLoad(fn, deps) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setData(await fn());
    } catch (e) {
      setError(e.message);
      setData((d) => d || []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, load };
}

function ErrorLine({ error }) {
  return error ? (
    <div className="form-error" style={{ marginBottom: 10 }}>
      <Icon name="error" />
      <span>{error}</span>
    </div>
  ) : null;
}

/** Recherche d'un utilisateur par nom ou identifiant. */
function UserPicker({ onPick, placeholder = 'Nom ou identifiant d’un membre' }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  useEffect(() => {
    const t = setTimeout(async () => {
      const term = q.trim();
      if (!term || DEMO) return setFound([]);
      const isId = /^[0-9a-f-]{36}$/i.test(term);
      const query = supabase.from('users').select(`${USER_BADGE_COLUMNS}, banned_until, banned_reason`).limit(8);
      const { data } = await (isId ? query.eq('id', term) : query.ilike('name', `%${term.replace(/[%_]/g, '')}%`));
      setFound(data || []);
    }, 280);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="input-wrap">
        <Icon name="person_search" />
        <input className="input" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher un membre" />
      </div>
      {found.length > 0 && (
        <div className="list card" style={{ padding: 4 }}>
          {found.map((u) => (
            <button
              key={u.id}
              className="list-item"
              onClick={() => {
                onPick(u);
                setQ('');
                setFound([]);
              }}
            >
              <Avatar user={u} size={32} />
              <UserName user={u} className="title grow" />
              <Icon name="chevron_right" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Onglets

function Pulse() {
  const { data } = useLoad(async () => {
    if (DEMO) return { users: 1840, content: 9430, lives: 1, payments: 3, withdrawals: 2, feedback: 12 };
    const head = (t, f = (q) => q) => f(supabase.from(t).select('id', { count: 'exact', head: true })).then((r) => r.count || 0);
    const [users, content, lives] = await Promise.all([head('users'), head('content', (q) => q.eq('is_deleted', false)), head('streaming_sessions', (q) => q.eq('status', 'live'))]);
    const [p, w] = await Promise.all([apiFetch('/api/admin/subscription-payments?status=pending&limit=50').catch(() => ({})), apiFetch('/api/admin/withdrawal-requests?status=pending,processing&limit=50').catch(() => ({}))]);
    return { users, content, lives, payments: (p.items || p.payments || []).length, withdrawals: (w.items || w.requests || []).length };
  }, []);
  if (!data) return <Skeleton height={120} radius={12} />;
  return (
    <div className="kpi-grid">
      {[
        ['group', 'Membres', data.users],
        ['photo_library', 'Preuves publiées', data.content],
        ['sensors', 'Lives en cours', data.lives],
        ['payments', 'Paiements à valider', data.payments],
        ['account_balance_wallet', 'Retraits à traiter', data.withdrawals],
      ].map(([i, l, v]) => (
        <div key={l} className="kpi">
          <Icon name={i} />
          <strong>{v}</strong>
          <span>{l}</span>
        </div>
      ))}
    </div>
  );
}

function Payments() {
  const { toast } = useUi();
  const { data, error, load } = useLoad(async () => {
    const r = await api('/api/admin/subscription-payments?status=pending&limit=50');
    return r.items || r.payments || [];
  }, []);
  async function confirm(p) {
    const ref = window.prompt('Référence de transaction (facultatif)') ?? null;
    if (ref === null) return;
    try {
      await api('/api/admin/subscription-payments/confirm', { method: 'POST', body: { payment_id: p.id, transaction_ref_id: ref.trim() || null, operator_ref_id: null, note: null } });
      toast('success', 'Paiement confirmé', 'Le plan est activé.');
      load();
    } catch (e) {
      toast('error', 'Confirmation impossible', e.message);
    }
  }
  async function fail(p) {
    const reason = window.prompt('Motif du refus (facultatif)');
    if (reason === null) return;
    try {
      await api('/api/admin/subscription-payments/fail', { method: 'POST', body: { payment_id: p.id, reason: reason.trim() || null } });
      toast('success', 'Paiement marqué en échec');
      load();
    } catch (e) {
      toast('error', 'Action impossible', e.message);
    }
  }
  return (
    <>
      <ErrorLine error={error} />
      {!data ? (
        <Skeleton height={100} radius={12} />
      ) : data.length === 0 ? (
        <EmptyState art="payment" title="Aucun paiement en attente" />
      ) : (
        <div className="list card" style={{ padding: 6 }}>
          {data.map((p) => (
            <div key={p.id} className="list-item admin-row">
              <Avatar user={p.user || {}} size={36} />
              <span className="grow">
                <span className="title" style={{ display: 'block' }}>
                  {p.user?.name || p.userId} · {String(p.plan || '').toUpperCase()} {p.billingCycle === 'annual' ? '(annuel)' : ''}
                </span>
                <span className="sub">
                  {p.amount} {p.currency} · {p.provider || p.method} · {fmtDate(p.createdAt)} {p.checkoutRefId ? `· réf. ${p.checkoutRefId}` : ''}
                </span>
              </span>
              <Button size="sm" variant="primary" onClick={() => confirm(p)}>Confirmer</Button>
              <Button size="sm" variant="ghost" className="btn--danger" onClick={() => fail(p)}>Refuser</Button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Withdrawals() {
  const { toast } = useUi();
  const { data, error, load } = useLoad(async () => {
    const r = await api('/api/admin/withdrawal-requests?status=pending,processing&limit=50');
    return r.items || r.requests || [];
  }, []);
  async function setStatus(r, status) {
    const operatorRef = status === 'paid' ? window.prompt('Référence du versement donnée par l’opérateur (obligatoire)') : '';
    if (operatorRef === null) return;
    if (status === 'paid' && operatorRef.trim().length < 3) return toast('error', 'Référence manquante', 'Envoyez d’abord l’argent, puis notez la référence du versement.');
    const note = status === 'rejected' ? window.prompt('Motif du refus, lisible par le créateur (obligatoire)') : '';
    if (note === null) return;
    if (status === 'rejected' && note.trim().length < 3) return toast('error', 'Motif manquant', 'Le créateur doit savoir pourquoi sa demande est refusée.');
    try {
      await api('/api/admin/withdrawal-requests/status', { method: 'POST', body: { request_id: r.id, status, operator_ref_id: operatorRef?.trim() || null, note: note?.trim() || null } });
      toast('success', 'Retrait mis à jour');
      load();
    } catch (e) {
      toast('error', 'Action impossible', e.message);
    }
  }
  return (
    <>
      <ErrorLine error={error} />
      <p className="muted" style={{ fontSize: 13 }}>Envoyez l’argent depuis votre Mobile Money, puis marquez la demande « Payé » avec la référence du versement.</p>
      {!data ? (
        <Skeleton height={100} radius={12} />
      ) : data.length === 0 ? (
        <EmptyState art="payment" title="Aucun retrait à traiter" />
      ) : (
        <div className="list card" style={{ padding: 6 }}>
          {data.map((r) => (
            <div key={r.id} className="list-item admin-row">
              <Avatar user={r.user || {}} size={36} />
              <span className="grow">
                <span className="title" style={{ display: 'block' }}>
                  ${Number(r.amountUsd || 0).toFixed(2)} · {r.user?.name || r.creatorId}
                </span>
                <span className="sub">
                  {r.providerLabel || r.provider} · {r.accountName} · {r.walletNumber} · {fmtDate(r.requestedAt || r.createdAt)} · {r.status}
                </span>
              </span>
              {r.status === 'pending' && <Button size="sm" onClick={() => setStatus(r, 'processing')}>En traitement</Button>}
              <Button size="sm" variant="primary" onClick={() => setStatus(r, 'paid')}>Payé</Button>
              <Button size="sm" variant="ghost" className="btn--danger" onClick={() => setStatus(r, 'rejected')}>Refuser</Button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Codes() {
  const { toast } = useUi();
  const [f, setF] = useState({ code: '', plan: 'pro', percent: '', duration: '30', maxUses: '', from: '', until: '' });
  const { data, error, load } = useLoad(async () => {
    const r = await api('/api/admin/discount-codes');
    return r.items || r.codes || [];
  }, []);
  async function create(e) {
    e.preventDefault();
    try {
      await api('/api/admin/discount-codes', {
        method: 'POST',
        body: { code: f.code.trim().toUpperCase(), plan: f.plan, discount_percent: Number(f.percent), benefit_duration_days: Number(f.duration), max_uses: f.maxUses ? Number(f.maxUses) : undefined, valid_from: f.from || undefined, valid_until: f.until || undefined },
      });
      toast('success', 'Code créé');
      setF({ ...f, code: '', percent: '' });
      load();
    } catch (err) {
      toast('error', 'Création impossible', err.message);
    }
  }
  async function deactivate(id) {
    try {
      await api(`/api/admin/discount-codes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      load();
    } catch (err) {
      toast('error', 'Action impossible', err.message);
    }
  }
  return (
    <div className="stack">
      <form className="card card--pad admin-form" onSubmit={create}>
        <input className="input" placeholder="BIENVENUE10" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} required aria-label="Code" />
        <select className="select" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} aria-label="Plan">
          {['standard', 'medium', 'pro', 'elite', 'page_verification'].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <input className="input" type="number" min="1" max="100" placeholder="% de réduction" value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} required aria-label="Pourcentage" />
        <input className="input" type="number" min="1" placeholder="Durée (jours)" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} required aria-label="Durée" />
        <input className="input" type="number" min="1" placeholder="Utilisations max (illimité)" value={f.maxUses} onChange={(e) => setF({ ...f, maxUses: e.target.value })} aria-label="Utilisations max" />
        <input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Valide à partir du" />
        <input className="input" type="date" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} aria-label="Valide jusqu’au" />
        <Button variant="primary" icon="add">Créer le code</Button>
      </form>
      <ErrorLine error={error} />
      <div className="list card" style={{ padding: 6 }}>
        {(data || []).map((c) => (
          <div key={c.id} className="list-item admin-row">
            <span className="lead-icon"><Icon name="sell" /></span>
            <span className="grow">
              <span className="title" style={{ display: 'block' }}>{c.code} · −{Number(c.discount_percent)} % · {c.plan || '?'}</span>
              <span className="sub">
                {Number(c.benefit_duration_days)} j · {Number(c.uses_count || 0)}{c.max_uses ? `/${c.max_uses}` : ''} utilisations · {fmtDate(c.valid_from)} → {c.valid_until ? fmtDate(c.valid_until) : 'sans fin'}
              </span>
            </span>
            {c.active ? <Button size="sm" variant="ghost" className="btn--danger" onClick={() => deactivate(c.id)}>Désactiver</Button> : <Badge>Inactif</Badge>}
          </div>
        ))}
      </div>
    </div>
  );
}

function Partners() {
  const { toast } = useUi();
  const [f, setF] = useState({ name: '', access: '', discount: '', start: '', end: '' });
  const [newCode, setNewCode] = useState({});
  const { data, error, load } = useLoad(async () => {
    const r = await api('/api/admin/partners');
    return r.items || r.partners || [];
  }, []);
  async function create(e) {
    e.preventDefault();
    try {
      await api('/api/admin/partners', { method: 'POST', body: { name: f.name.trim(), access_code: f.access.trim().toUpperCase(), discount_code: f.discount.trim().toUpperCase(), start_date: new Date(f.start).toISOString(), end_date: new Date(f.end).toISOString() } });
      toast('success', 'Partenariat créé');
      setF({ name: '', access: '', discount: '', start: '', end: '' });
      load();
    } catch (err) {
      toast('error', 'Création impossible', err.message);
    }
  }
  async function addCode(id, kind) {
    const code = (newCode[id] || '').trim().toUpperCase();
    if (!code) return;
    try {
      await api(`/api/admin/partners/${encodeURIComponent(id)}/codes`, { method: 'POST', body: { kind, code } });
      toast('success', 'Code ajouté');
      setNewCode({ ...newCode, [id]: '' });
      load();
    } catch (err) {
      toast('error', 'Ajout impossible', err.message);
    }
  }
  return (
    <div className="stack">
      <form className="card card--pad admin-form" onSubmit={create}>
        <input className="input" placeholder="Y Combinator" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required aria-label="Nom" />
        <input className="input" placeholder="Code partenaire (YCOMBINATOR2026)" value={f.access} onChange={(e) => setF({ ...f, access: e.target.value })} required aria-label="Code partenaire" />
        <input className="input" placeholder="Code réduction 20 % (YCOMBINATOR)" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} required aria-label="Code réduction" />
        <input className="input" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} required aria-label="Début" />
        <input className="input" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} required aria-label="Fin" />
        <Button variant="primary" icon="add">Créer le partenariat</Button>
      </form>
      <ErrorLine error={error} />
      {(data || []).map((p) => (
        <section key={p.id} className="card card--pad stack" style={{ gap: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{p.name}</strong>
            <Badge tone={p.status === 'active' ? 'success' : undefined}>{p.status}</Badge>
          </div>
          <span className="muted" style={{ fontSize: 13 }}>
            Partenaire : {(p.partner_codes || []).map((c) => c.code).join(', ') || '—'} · Réduction 20 % : {(p.partner_discount_codes || []).map((c) => c.code).join(', ') || '—'} · {fmtDate(p.start_date)} → {fmtDate(p.end_date)}
          </span>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input className="input grow" style={{ minWidth: 160 }} placeholder="Nouveau code" value={newCode[p.id] || ''} onChange={(e) => setNewCode({ ...newCode, [p.id]: e.target.value })} aria-label="Nouveau code" />
            <Button size="sm" onClick={() => addCode(p.id, 'partner')}>Code partenaire</Button>
            <Button size="sm" onClick={() => addCode(p.id, 'discount')}>Code réduction 20 %</Button>
          </div>
        </section>
      ))}
    </div>
  );
}

const PARTNER_API_SCOPES = [
  ['projects:read', 'Lire les informations principales', 'Titre, objectif, description et provenance XERA1 des projets partagés.'],
  ['progress:read', 'Lire la progression', 'Avancement XERA1, étape, jalons et date de mise à jour.'],
  ['media:read', 'Lire les couvertures', 'Images de couverture publiques des projets partagés.'],
  ['profiles:read', 'Lire les profils publics', 'Nom public, avatar et lien du créateur, si le créateur l’autorise.'],
  ['submissions:read', 'Lire les décisions', 'État éditorial et messages que le créateur a choisi de partager.'],
  ['submissions:events:read', 'Lire le journal éditorial', 'Historique paginé des changements de statut.'],
  ['submissions:review', 'Traiter les soumissions', 'Enregistrer une décision et une référence externe.'],
];
const PARTNER_API_DATA_FIELDS = [
  ['project_core', 'Informations principales du projet', 'Titre, objectif et description. Obligatoire.'],
  ['project_progress', 'Progression et jalons XERA1', 'Avancement, étape, jalons et date de mise à jour.'],
  ['project_media', 'Image de couverture', 'Couverture publique du projet.'],
  ['creator_profile', 'Profil public du créateur', 'Nom public, avatar et lien vers son profil.'],
  ['creator_message', 'Message pour ce partenaire', 'Le créateur pourra joindre un message facultatif au partage.'],
];
const EMPTY_PARTNER_FORM = {
  name: '', integration_slug: '', contact_email: '', description: '', website_url: '', logo_url: '',
  privacy_policy_url: '', sharing_purpose: '', consent_version: '1.0',
  requested_data_fields: ['project_core', 'project_progress', 'project_media'],
  creator_submission_enabled: false, status: 'pending',
  allowed_scopes: ['projects:read', 'progress:read', 'media:read', 'submissions:read', 'submissions:events:read'],
  default_rate_limit_per_minute: '120', max_rate_limit_per_minute: '600',
};
const EMPTY_PARTNER_KEY_FORM = {
  label: '', partner_id: '', environment: 'live', scopes: ['projects:read', 'progress:read', 'media:read', 'submissions:read'],
  rate_limit_per_minute: '120', expires_at: '',
};

function PartnerApi() {
  const { toast } = useUi();
  const [partnerForm, setPartnerForm] = useState(EMPTY_PARTNER_FORM);
  const [keyForm, setKeyForm] = useState(EMPTY_PARTNER_KEY_FORM);
  const [partnerEditing, setPartnerEditing] = useState(null);
  const [newSecret, setNewSecret] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const { data: partners, error: partnerError, load: loadPartners } = useLoad(async () => {
    const response = await api('/api/admin/partner-api/partners');
    return response.items || [];
  }, []);
  const { data: keys, error: keyError, load: loadKeys } = useLoad(async () => {
    const response = await api('/api/admin/partner-api/keys');
    return response.items || [];
  }, []);
  const { data: audit, error: auditError, load: loadAudit } = useLoad(async () => {
    const response = await api('/api/admin/partner-api/audit?limit=30');
    return response.items || [];
  }, []);
  const activePartners = useMemo(
    () => (partners || []).filter((partner) => partner.status === 'active'),
    [partners],
  );
  const selectedPartner = activePartners.find((partner) => partner.id === keyForm.partner_id);

  useEffect(() => {
    const partner = selectedPartner || activePartners[0];
    if (!partner) {
      if (keyForm.partner_id) {
        setKeyForm((current) => ({ ...current, partner_id: '' }));
      }
      return;
    }
    if (partner.id !== keyForm.partner_id) {
      setKeyForm((current) => ({
        ...current,
        partner_id: partner.id,
        scopes: current.scopes.filter((scope) => partner.allowed_scopes.includes(scope)),
        rate_limit_per_minute: String(partner.default_rate_limit_per_minute),
      }));
    }
  }, [activePartners, keyForm.partner_id, selectedPartner]);

  function refreshAll() {
    loadPartners();
    loadKeys();
    loadAudit();
  }

  function toggleKeyScope(scope, checked) {
    setKeyForm((current) => ({
      ...current,
      scopes: checked ? [...new Set([...current.scopes, scope])] : current.scopes.filter((item) => item !== scope),
    }));
  }

  function togglePartnerScope(scope, checked) {
    setPartnerForm((current) => ({
      ...current,
      allowed_scopes: checked ? [...new Set([...current.allowed_scopes, scope])] : current.allowed_scopes.filter((item) => item !== scope),
    }));
  }

  function togglePartnerDataField(field, checked) {
    setPartnerForm((current) => ({
      ...current,
      requested_data_fields: field === 'project_core'
        ? current.requested_data_fields
        : checked
          ? [...new Set([...current.requested_data_fields, field])]
          : current.requested_data_fields.filter((item) => item !== field),
    }));
  }

  async function savePartner(event) {
    event.preventDefault();
    setBusy(true);
    const body = {
      ...partnerForm,
      website_url: partnerForm.website_url.trim(),
      logo_url: partnerForm.logo_url.trim(),
      privacy_policy_url: partnerForm.privacy_policy_url.trim(),
      sharing_purpose: partnerForm.sharing_purpose.trim(),
      default_rate_limit_per_minute: Number(partnerForm.default_rate_limit_per_minute),
      max_rate_limit_per_minute: Number(partnerForm.max_rate_limit_per_minute),
    };
    try {
      if (partnerEditing) {
        await api(`/api/admin/partner-api/partners/${encodeURIComponent(partnerEditing.id)}`, {
          method: 'PATCH',
          body: {
            name: body.name,
            contact_email: body.contact_email,
            description: body.description,
            website_url: body.website_url,
            logo_url: body.logo_url,
            privacy_policy_url: body.privacy_policy_url,
            sharing_purpose: body.sharing_purpose,
            consent_version: body.consent_version,
            requested_data_fields: body.requested_data_fields,
            creator_submission_enabled: body.creator_submission_enabled,
            allowed_scopes: body.allowed_scopes,
            default_rate_limit_per_minute: body.default_rate_limit_per_minute,
            max_rate_limit_per_minute: body.max_rate_limit_per_minute,
          },
        });
        toast('success', 'Partenaire modifié');
      } else {
        await api('/api/admin/partner-api/partners', { method: 'POST', body });
        toast('success', 'Partenaire créé', body.status === 'active' ? 'L’intégration peut maintenant recevoir une clé.' : 'Activez sa fiche après validation avant de créer une clé.');
      }
      setPartnerForm(EMPTY_PARTNER_FORM);
      setPartnerEditing(null);
      refreshAll();
    } catch (err) {
      toast('error', 'Enregistrement impossible', err.message);
    } finally {
      setBusy(false);
    }
  }

  function editPartner(partner) {
    setPartnerEditing(partner);
    setPartnerForm({
      name: partner.name,
      integration_slug: partner.integration_slug,
      contact_email: partner.contact_email || '',
      description: partner.description || '',
      website_url: partner.website_url || '',
      logo_url: partner.logo_url || '',
      privacy_policy_url: partner.privacy_policy_url || '',
      sharing_purpose: partner.sharing_purpose || '',
      consent_version: partner.consent_version || '1.0',
      requested_data_fields: [...(partner.requested_data_fields || ['project_core'])],
      creator_submission_enabled: Boolean(partner.creator_submission_enabled),
      status: partner.status,
      allowed_scopes: [...partner.allowed_scopes],
      default_rate_limit_per_minute: String(partner.default_rate_limit_per_minute),
      max_rate_limit_per_minute: String(partner.max_rate_limit_per_minute),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function updatePartnerStatus(partner, status) {
    const prompt = status === 'terminated'
      ? `Clôturer définitivement « ${partner.name} » ? Ses clés cesseront de fonctionner et la fiche ne pourra plus être réactivée.`
      : status === 'suspended'
        ? `Suspendre « ${partner.name} » ? Toutes ses clés cesseront de fonctionner immédiatement.`
        : `Activer « ${partner.name} » ? Les clés actives de ce partenaire pourront fonctionner.`;
    if (!window.confirm(prompt)) return;
    setBusy(true);
    try {
      await api(`/api/admin/partner-api/partners/${encodeURIComponent(partner.id)}`, { method: 'PATCH', body: { status } });
      toast('success', status === 'terminated' ? 'Partenaire clôturé' : status === 'suspended' ? 'Partenaire suspendu' : 'Partenaire activé');
      refreshAll();
    } catch (err) {
      toast('error', 'Modification impossible', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createKey(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await api('/api/admin/partner-api/keys', {
        method: 'POST',
        body: {
          ...keyForm,
          rate_limit_per_minute: Number(keyForm.rate_limit_per_minute),
          expires_at: keyForm.expires_at ? new Date(`${keyForm.expires_at}T23:59:59`).toISOString() : null,
        },
      });
      setNewSecret({ key: response.key, secret: response.secret });
      setKeyForm((current) => ({
        ...EMPTY_PARTNER_KEY_FORM,
        environment: current.environment,
        partner_id: current.partner_id,
        scopes: EMPTY_PARTNER_KEY_FORM.scopes.filter((scope) => selectedPartner?.allowed_scopes.includes(scope)),
        rate_limit_per_minute: String(selectedPartner?.default_rate_limit_per_minute || 120),
      }));
      toast('success', 'Clé API créée', 'Copiez le secret maintenant : il ne sera plus affiché ensuite.');
      refreshAll();
    } catch (err) {
      toast('error', 'Création impossible', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copySecret() {
    if (!newSecret?.secret) return;
    try {
      await navigator.clipboard.writeText(newSecret.secret);
      toast('success', 'Secret copié');
    } catch {
      toast('info', 'Copiez le secret', 'Sélectionnez le texte affiché, puis copiez-le.');
    }
  }

  async function rotate(key) {
    if (!window.confirm(`Renouveler « ${key.label} » ? L’ancienne clé cessera immédiatement de fonctionner.`)) return;
    setBusy(true);
    try {
      const response = await api(`/api/admin/partner-api/keys/${encodeURIComponent(key.id)}/rotate`, { method: 'POST' });
      setNewSecret({ key: response.key, secret: response.secret });
      toast('success', 'Clé renouvelée', 'Copiez le nouveau secret avant de fermer cet encadré.');
      refreshAll();
    } catch (err) {
      toast('error', 'Renouvellement impossible', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(key) {
    if (!window.confirm(`Révoquer « ${key.label} » ? Cette action est immédiate.`)) return;
    setBusy(true);
    try {
      await api(`/api/admin/partner-api/keys/${encodeURIComponent(key.id)}/revoke`, { method: 'POST' });
      toast('success', 'Clé révoquée');
      refreshAll();
    } catch (err) {
      toast('error', 'Révocation impossible', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveScopes(key, scopes) {
    setBusy(true);
    try {
      await api(`/api/admin/partner-api/keys/${encodeURIComponent(key.id)}`, { method: 'PATCH', body: { scopes } });
      setEditingKey(null);
      toast('success', 'Permissions mises à jour');
      refreshAll();
    } catch (err) {
      toast('error', 'Modification impossible', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card card--pad stack partner-api-hero">
        <div className="row partner-api-hero-head" style={{ alignItems: 'flex-start', gap: 14 }}>
          <span className="lead-icon partner-api-hero-icon"><Icon name="api" /></span>
          <div className="grow">
            <h2 style={{ margin: 0, fontSize: 18 }}>Accès partenaires</h2>
            <p className="muted" style={{ margin: '5px 0 0' }}>Créez et suspendez des intégrations ici. Chaque clé appartient à une fiche partenaire ; les projets restent privés tant que leur propriétaire ne les transmet pas.</p>
          </div>
          <Badge>{(keys || []).filter((key) => !key.revoked_at && (!key.expires_at || Date.parse(key.expires_at) > Date.now())).length} clé(s) utilisable(s)</Badge>
        </div>
        <div className="row partner-api-highlights" style={{ flexWrap: 'wrap', gap: 8 }}>
          <Badge icon="security">Secret affiché une fois</Badge>
          <Badge icon="tune">Permissions par partenaire et par clé</Badge>
          <Badge icon="speed">Limites appliquées côté serveur</Badge>
          <Badge icon="history">Journal de gestion</Badge>
          <Link className="btn btn--ghost" to="/docs/api/partenaires"><Icon name="menu_book" /> Documentation</Link>
          <Button size="sm" variant="ghost" icon="refresh" onClick={refreshAll}>Actualiser</Button>
        </div>
      </section>

      {(partnerError || keyError || auditError) && <ErrorLine error={partnerError || keyError || auditError} />}

      {newSecret && (
        <section className="card card--pad stack" role="status" aria-live="polite" style={{ border: '1px solid var(--accent, #8b5cf6)' }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
            <div className="stack" style={{ gap: 4 }}>
              <strong><Icon name="key" /> Secret de « {newSecret.key.label} »</strong>
              <span className="muted">Copiez-le maintenant dans le gestionnaire de secrets du serveur partenaire. XERA1 ne pourra plus le révéler.</span>
            </div>
            <Button size="sm" variant="ghost" icon="close" onClick={() => setNewSecret(null)}>Masquer</Button>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input className="input grow" value={newSecret.secret} readOnly onFocus={(event) => event.target.select()} aria-label="Secret API affiché une seule fois" />
            <Button icon="content_copy" onClick={copySecret}>Copier</Button>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>En cas de perte, renouvelez la clé. L’ancienne sera invalidée immédiatement.</span>
        </section>
      )}

      <form className="card card--pad stack" onSubmit={savePartner}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div className="stack" style={{ gap: 3 }}>
            <h3 style={{ margin: 0 }}>{partnerEditing ? `Modifier ${partnerEditing.name}` : 'Enregistrer un partenaire'}</h3>
            <span className="muted" style={{ fontSize: 13 }}>Une fiche par application. Son identifiant technique est permanent et ne peut pas être réattribué.</span>
          </div>
          {partnerEditing && <Button type="button" size="sm" variant="ghost" onClick={() => { setPartnerEditing(null); setPartnerForm(EMPTY_PARTNER_FORM); }}>Annuler</Button>}
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input className="input grow" style={{ minWidth: 180 }} placeholder="Nom du partenaire" value={partnerForm.name} onChange={(event) => setPartnerForm({ ...partnerForm, name: event.target.value })} minLength={2} maxLength={120} required aria-label="Nom du partenaire" />
          <input className="input grow" style={{ minWidth: 180 }} placeholder="Identifiant permanent (ex. findinrdc)" value={partnerForm.integration_slug} onChange={(event) => setPartnerForm({ ...partnerForm, integration_slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} maxLength={49} required disabled={Boolean(partnerEditing)} aria-label="Identifiant d’intégration permanent" />
          {!partnerEditing && <select className="select" value={partnerForm.status} onChange={(event) => setPartnerForm({ ...partnerForm, status: event.target.value })} aria-label="Statut initial"><option value="pending">En attente de validation</option><option value="active">Actif</option></select>}
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input className="input grow" placeholder="E-mail de contact (facultatif)" type="email" maxLength={254} value={partnerForm.contact_email} onChange={(event) => setPartnerForm({ ...partnerForm, contact_email: event.target.value })} aria-label="E-mail de contact partenaire" />
          <input className="input grow" placeholder="Description / usage prévu" maxLength={2000} value={partnerForm.description} onChange={(event) => setPartnerForm({ ...partnerForm, description: event.target.value })} aria-label="Description du partenaire" />
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field grow" style={{ minWidth: 220 }}><span>Site officiel (HTTPS)</span><input className="input" type="url" placeholder="https://partenaire.example" value={partnerForm.website_url} onChange={(event) => setPartnerForm({ ...partnerForm, website_url: event.target.value })} aria-label="Site officiel du partenaire" /></label>
          <label className="field grow" style={{ minWidth: 220 }}><span>Logo à afficher (HTTPS)</span><input className="input" type="url" placeholder="https://partenaire.example/logo.png" value={partnerForm.logo_url} onChange={(event) => setPartnerForm({ ...partnerForm, logo_url: event.target.value })} aria-label="URL du logo partenaire" /></label>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field grow" style={{ minWidth: 220 }}><span>Politique de confidentialité (HTTPS)</span><input className="input" type="url" placeholder="https://partenaire.example/confidentialite" value={partnerForm.privacy_policy_url} onChange={(event) => setPartnerForm({ ...partnerForm, privacy_policy_url: event.target.value })} aria-label="Politique de confidentialité du partenaire" /></label>
          <label className="field grow" style={{ minWidth: 220 }}><span>Version du consentement</span><input className="input" placeholder="1.0" maxLength={40} value={partnerForm.consent_version} onChange={(event) => setPartnerForm({ ...partnerForm, consent_version: event.target.value })} required aria-label="Version du consentement partenaire" /><span className="muted" style={{ fontSize: 12 }}>Augmentez-la dès que l’identité, la politique, la finalité ou les catégories demandées changent.</span></label>
        </div>
        <label className="field">
          <span>Pourquoi ce partenaire demande-t-il ces données ?</span>
          <textarea className="textarea" rows={3} maxLength={2000} placeholder="Expliquez l’usage prévu et ce que le partenaire fera des projets transmis." value={partnerForm.sharing_purpose} onChange={(event) => setPartnerForm({ ...partnerForm, sharing_purpose: event.target.value })} aria-label="Finalité du partage avec ce partenaire" />
        </label>
        <div className="stack" style={{ gap: 8 }}>
          <strong>Données que le créateur pourra choisir de partager</strong>
          <span className="muted" style={{ fontSize: 13 }}>Le créateur voit ces champs et les sélectionne à chaque partage. Les informations principales sont toujours nécessaires pour transmettre un projet.</span>
          {PARTNER_API_DATA_FIELDS.map(([field, label, description]) => (
            <label key={field} className="row card" style={{ padding: 12, alignItems: 'flex-start', gap: 10, cursor: field === 'project_core' ? 'default' : 'pointer' }}>
              <input type="checkbox" checked={partnerForm.requested_data_fields.includes(field)} disabled={field === 'project_core'} onChange={(event) => togglePartnerDataField(field, event.target.checked)} />
              <span className="stack grow" style={{ gap: 3 }}><strong>{label}{field === 'project_core' ? ' · requis' : ''}</strong><span className="muted" style={{ fontSize: 13 }}>{description}</span></span>
            </label>
          ))}
        </div>
        <label className="row card" style={{ padding: 12, alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
          <input type="checkbox" checked={partnerForm.creator_submission_enabled} disabled={!partnerForm.creator_submission_enabled && (partnerForm.status !== 'active' || !partnerForm.privacy_policy_url.trim() || !partnerForm.sharing_purpose.trim())} onChange={(event) => setPartnerForm({ ...partnerForm, creator_submission_enabled: event.target.checked })} />
          <span className="stack grow" style={{ gap: 3 }}><strong>Autoriser le partage volontaire par les créateurs</strong><span className="muted" style={{ fontSize: 13 }}>N’activez cette option qu’après validation de la finalité, du site, de la politique de confidentialité et de l’accord partenaire. La version du consentement sera enregistrée avec chaque partage.</span></span>
        </label>
        <div className="stack" style={{ gap: 8 }}>
          <strong>Permissions maximales de cette intégration</strong>
          {PARTNER_API_SCOPES.map(([scope, label, description]) => (
            <label key={scope} className="row card" style={{ padding: 12, alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={partnerForm.allowed_scopes.includes(scope)} onChange={(event) => togglePartnerScope(scope, event.target.checked)} />
              <span className="stack grow" style={{ gap: 3 }}><strong>{label}</strong><span className="muted" style={{ fontSize: 13 }}>{description}</span><code style={{ fontSize: 11 }}>{scope}</code></span>
            </label>
          ))}
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="stack grow" style={{ minWidth: 150, gap: 5 }}><span className="muted">Limite par défaut · requêtes/min</span><input className="input" type="number" min="1" max="600" value={partnerForm.default_rate_limit_per_minute} onChange={(event) => setPartnerForm({ ...partnerForm, default_rate_limit_per_minute: event.target.value })} required /></label>
          <label className="stack grow" style={{ minWidth: 150, gap: 5 }}><span className="muted">Plafond partenaire · requêtes/min</span><input className="input" type="number" min="1" max="600" value={partnerForm.max_rate_limit_per_minute} onChange={(event) => setPartnerForm({ ...partnerForm, max_rate_limit_per_minute: event.target.value })} required /></label>
        </div>
        <Button variant="primary" icon={partnerEditing ? 'save' : 'handshake'} loading={busy} disabled={!partnerForm.allowed_scopes.length}>{partnerEditing ? 'Enregistrer les changements' : 'Créer la fiche partenaire'}</Button>
      </form>

      <section className="stack">
        <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Partenaires enregistrés</h3></div>
        {(partners || []).length === 0 ? (
          <div className="card card--pad"><EmptyState art="verified" title="Aucun partenaire" description="Créez une fiche avant d’émettre des clés API." /></div>
        ) : (partners || []).map((partner) => (
          <article key={partner.id} className="card card--pad stack" style={{ gap: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
                {partner.logo_url && <img src={partner.logo_url} alt="" width="44" height="44" loading="lazy" referrerPolicy="no-referrer" style={{ objectFit: 'contain', borderRadius: 10 }} />}
                <div className="stack" style={{ gap: 4 }}><strong>{partner.name}</strong><code>{partner.integration_slug}</code><span className="muted" style={{ fontSize: 12 }}>{partner.contact_email || 'Aucun contact renseigné'} · {partner.default_rate_limit_per_minute} req/min par défaut · plafond {partner.max_rate_limit_per_minute}</span>{partner.description && <span className="muted">{partner.description}</span>}{partner.website_url && <a href={partner.website_url} target="_blank" rel="noreferrer">Site officiel</a>}{partner.privacy_policy_url && <a href={partner.privacy_policy_url} target="_blank" rel="noreferrer">Politique de confidentialité</a>}{partner.sharing_purpose && <span className="muted">Finalité : {partner.sharing_purpose}</span>}<span className="muted" style={{ fontSize: 12 }}>Consentement v{partner.consent_version || '1.0'} · partage créateur {partner.creator_submission_enabled ? 'autorisé' : 'désactivé'} · {(partner.requested_data_fields || []).length} champ(s)</span></div>
              </div>
              <Badge tone={partner.status === 'active' ? 'success' : partner.status === 'suspended' || partner.status === 'terminated' ? 'warning' : undefined}>{({ pending: 'En attente', active: 'Actif', suspended: 'Suspendu', terminated: 'Clôturé' })[partner.status] || partner.status}</Badge>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{(partner.allowed_scopes || []).map((scope) => <Badge key={scope} icon="verified_user">{scope}</Badge>)}</div>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span className="muted" style={{ fontSize: 12 }}>Créé {fmtDate(partner.created_at)} · modifié {fmtDate(partner.updated_at)} · {(keys || []).filter((key) => key.partner_id === partner.id).length} clé(s)</span>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {partner.status !== 'terminated' && <Button size="sm" variant="ghost" icon="edit" disabled={busy} onClick={() => editPartner(partner)}>Modifier</Button>}
                {partner.status === 'active' && <Button size="sm" variant="ghost" className="btn--danger" icon="block" disabled={busy} onClick={() => updatePartnerStatus(partner, 'suspended')}>Suspendre</Button>}
                {partner.status === 'pending' && <Button size="sm" variant="primary" icon="check" disabled={busy} onClick={() => updatePartnerStatus(partner, 'active')}>Activer</Button>}
                {partner.status === 'suspended' && <Button size="sm" variant="primary" icon="check" disabled={busy} onClick={() => updatePartnerStatus(partner, 'active')}>Réactiver</Button>}
                {partner.status !== 'terminated' && <Button size="sm" variant="ghost" className="btn--danger" icon="delete_forever" disabled={busy} onClick={() => updatePartnerStatus(partner, 'terminated')}>Clôturer</Button>}
              </div>
            </div>
          </article>
        ))}
      </section>

      <form className="card card--pad stack" onSubmit={createKey}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div className="stack" style={{ gap: 3 }}><h3 style={{ margin: 0 }}>Émettre une clé API</h3><span className="muted" style={{ fontSize: 13 }}>Utilisez la sandbox avec des projets fictifs pendant l’intégration, puis créez une clé de production lorsque le partenaire est prêt.</span></div>
          <Badge icon="lock">Secret affiché une seule fois</Badge>
        </div>
        {activePartners.length === 0 ? <p className="muted">Activez une fiche partenaire pour pouvoir émettre une clé.</p> : <>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input className="input grow" style={{ minWidth: 180 }} placeholder="Nom visible (ex. FindIn production)" value={keyForm.label} onChange={(event) => setKeyForm({ ...keyForm, label: event.target.value })} minLength={2} maxLength={100} required aria-label="Nom de la clé" />
            <select className="select grow" value={keyForm.partner_id} onChange={(event) => {
              const partner = activePartners.find((item) => item.id === event.target.value);
              setKeyForm({ ...keyForm, partner_id: event.target.value, scopes: keyForm.scopes.filter((scope) => partner?.allowed_scopes.includes(scope)), rate_limit_per_minute: String(partner?.default_rate_limit_per_minute || 120) });
            }} aria-label="Partenaire propriétaire de la clé" required>
              {activePartners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name} · {partner.integration_slug}</option>)}
            </select>
            <select className="select" value={keyForm.environment} onChange={(event) => setKeyForm({ ...keyForm, environment: event.target.value })} aria-label="Environnement"><option value="test">Sandbox · données fictives</option><option value="live">Production · données consenties</option></select>
          </div>
          <div className="card card--pad muted" style={{ fontSize: 13 }}>
            {keyForm.environment === 'test' ? 'Cette clé ne peut lire que des soumissions synthétiques et ne modifie jamais les projets des membres.' : 'Cette clé accède uniquement aux transmissions réelles de ce partenaire dont le consentement correspond à la version actuelle.'}
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <strong>Permissions accordées à cette clé</strong>
            {PARTNER_API_SCOPES.filter(([scope]) => selectedPartner?.allowed_scopes.includes(scope)).map(([scope, label, description]) => (
              <label key={scope} className="row card" style={{ padding: 12, alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                <input type="checkbox" checked={keyForm.scopes.includes(scope)} onChange={(event) => toggleKeyScope(scope, event.target.checked)} />
                <span className="stack grow" style={{ gap: 3 }}><strong>{label}</strong><span className="muted" style={{ fontSize: 13 }}>{description}</span><code style={{ fontSize: 11 }}>{scope}</code></span>
              </label>
            ))}
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <label className="stack grow" style={{ minWidth: 150, gap: 5 }}><span className="muted">Requêtes par minute (max {selectedPartner?.max_rate_limit_per_minute || 600})</span><input className="input" type="number" min="1" max={selectedPartner?.max_rate_limit_per_minute || 600} value={keyForm.rate_limit_per_minute} onChange={(event) => setKeyForm({ ...keyForm, rate_limit_per_minute: event.target.value })} required /></label>
            <label className="stack grow" style={{ minWidth: 180, gap: 5 }}><span className="muted">Expiration (facultative)</span><input className="input" type="date" value={keyForm.expires_at} onChange={(event) => setKeyForm({ ...keyForm, expires_at: event.target.value })} /></label>
          </div>
          <Button variant="primary" icon="key" loading={busy} disabled={!keyForm.scopes.length}>Créer et afficher le secret</Button>
        </>}
      </form>

      <section className="stack">
        <div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Clés API enregistrées</h3></div>
        {(keys || []).length === 0 ? <div className="card card--pad"><EmptyState art="verified" title="Aucune clé API" description="Créez une fiche partenaire puis sa première clé dédiée." /></div> : (keys || []).map((key) => {
          const partner = (partners || []).find((item) => item.id === key.partner_id);
          const timeActive = !key.revoked_at && (!key.expires_at || Date.parse(key.expires_at) > Date.now());
          const usable = timeActive && partner?.status === 'active';
          const selectedScopes = editingKey?.id === key.id ? editingKey.scopes : key.scopes;
          return (
            <article key={key.id} className="card card--pad stack" style={{ gap: 12, opacity: usable ? 1 : 0.72 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}><span className="lead-icon"><Icon name="key" /></span><div className="stack" style={{ gap: 3 }}><strong>{key.label}</strong><code>{key.key_prefix}••••••••</code><span className="muted" style={{ fontSize: 12 }}>{partner?.name || key.integration_slug} · {key.environment === 'live' ? 'Production' : 'Sandbox synthétique'} · {key.rate_limit_per_minute} req/min</span></div></div>
                <Badge tone={usable ? 'success' : 'warning'}>{key.revoked_at ? 'Révoquée' : !timeActive ? 'Expirée' : partner?.status !== 'active' ? 'Partenaire inactif' : 'Active'}</Badge>
              </div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{(key.scopes || []).map((scope) => <Badge key={scope} icon="verified_user">{scope}</Badge>)}</div>
              {editingKey?.id === key.id && (
                <div className="stack" style={{ gap: 8 }}>
                  {PARTNER_API_SCOPES.filter(([scope]) => partner?.allowed_scopes.includes(scope)).map(([scope, label]) => <label key={scope} className="row" style={{ gap: 8 }}><input type="checkbox" checked={selectedScopes.includes(scope)} onChange={(event) => setEditingKey({ ...editingKey, scopes: event.target.checked ? [...new Set([...selectedScopes, scope])] : selectedScopes.filter((item) => item !== scope) })} /><span>{label}</span></label>)}
                  <div className="row"><Button size="sm" variant="primary" disabled={!selectedScopes.length || busy} onClick={() => saveScopes(key, selectedScopes)}>Enregistrer</Button><Button size="sm" variant="ghost" onClick={() => setEditingKey(null)}>Annuler</Button></div>
                </div>
              )}
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span className="muted" style={{ fontSize: 12 }}>Créée {fmtDate(key.created_at)} · utilisée {fmtDate(key.last_used_at)} · expire {key.expires_at ? fmtDate(key.expires_at) : 'jamais'}</span>
                {timeActive && <div className="row" style={{ flexWrap: 'wrap' }}><Button size="sm" variant="ghost" icon="tune" disabled={busy} onClick={() => setEditingKey(editingKey?.id === key.id ? null : { id: key.id, scopes: [...(key.scopes || [])] })}>Permissions</Button><Button size="sm" variant="ghost" icon="autorenew" disabled={busy} onClick={() => rotate(key)}>Renouveler</Button><Button size="sm" variant="ghost" className="btn--danger" icon="block" disabled={busy} onClick={() => revoke(key)}>Révoquer</Button></div>}
              </div>
            </article>
          );
        })}
      </section>

      <section className="stack">
        <h3 style={{ margin: 0 }}>Journal d’administration</h3>
        {(audit || []).length === 0 ? <div className="card card--pad"><p className="muted">Les créations, modifications, rotations et révocations apparaîtront ici.</p></div> : (audit || []).map((entry) => (
          <article key={entry.id} className="card card--pad row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="stack" style={{ gap: 3 }}><strong>{({ partner_created: 'Partenaire créé', partner_updated: 'Partenaire modifié', key_created: 'Clé créée', key_rotated: 'Clé renouvelée', key_revoked: 'Clé révoquée', key_updated: 'Clé modifiée' })[entry.action] || entry.action}</strong><code style={{ fontSize: 11 }}>{JSON.stringify(entry.metadata || {})}</code><span className="muted" style={{ fontSize: 12 }}>Administrateur {entry.actor_id || 'inconnu'}{entry.api_key_id ? ` · clé ${entry.api_key_id}` : ''}</span></div><span className="muted" style={{ fontSize: 12 }}>{fmtDate(entry.created_at)}</span>
          </article>
        ))}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Pubs XERA1

const AD_EMPTY = { id: null, title: '', body: '', tagline: '', image: null, cta_label: 'En savoir plus', cta_url: '', advertiser_name: 'XERA1', theme: 'violet', layout: 'image', every_n: 6, priority: 0, is_active: true, starts_at: '', ends_at: '' };
const toLocalInput = (v) => (v ? new Date(Date.parse(v) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

function Ads() {
  const { user } = useAuth();
  const { toast } = useUi();
  const [f, setF] = useState(AD_EMPTY);
  const [busy, setBusy] = useState(false);
  const { data, error, load } = useLoad(async () => {
    if (DEMO) return [];
    const { data: rows, error: e } = await supabase.from('xera_ads').select('*').order('is_active', { ascending: false }).order('created_at', { ascending: false });
    if (e) throw e;
    return rows || [];
  }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const row = {
      title: f.title.trim(),
      body: f.body.trim(),
      tagline: f.tagline.trim() || null,
      image_url: f.image?.url || null,
      cta_label: f.cta_label.trim() || 'En savoir plus',
      cta_url: f.cta_url.trim() || null,
      advertiser_name: f.advertiser_name.trim() || 'XERA1',
      theme: f.theme,
      layout: f.layout,
      every_n: Math.min(50, Math.max(3, Number(f.every_n) || 6)),
      priority: Number(f.priority) || 0,
      is_active: f.is_active,
      starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null,
      ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null,
    };
    try {
      if (row.cta_url && !/^(https?:\/\/|\/)/i.test(row.cta_url)) throw new Error('Le lien doit commencer par https:// ou /');
      const q = f.id ? supabase.from('xera_ads').update(row).eq('id', f.id) : supabase.from('xera_ads').insert({ ...row, created_by: user.id });
      const { error: err } = await q;
      if (err) throw err;
      toast('success', f.id ? 'Publicité modifiée' : 'Publicité publiée', row.is_active ? 'Elle apparaît dans le fil.' : 'Elle est enregistrée en pause.');
      setF(AD_EMPTY);
      load();
    } catch (err) {
      toast('error', 'Enregistrement impossible', err.message);
    } finally {
      setBusy(false);
    }
  }
  async function toggle(ad) {
    const { error: err } = await supabase.from('xera_ads').update({ is_active: !ad.is_active }).eq('id', ad.id);
    if (err) return toast('error', 'Action impossible', err.message);
    load();
  }
  async function remove(ad) {
    if (!window.confirm(`Supprimer la publicité « ${ad.title} » ?`)) return;
    const { error: err } = await supabase.from('xera_ads').delete().eq('id', ad.id);
    if (err) return toast('error', 'Suppression impossible', err.message);
    if (f.id === ad.id) setF(AD_EMPTY);
    load();
  }
  function edit(ad) {
    setF({
      id: ad.id, title: ad.title, body: ad.body || '', tagline: ad.tagline || '', image: ad.image_url ? { url: ad.image_url, type: 'image' } : null,
      cta_label: ad.cta_label || '', cta_url: ad.cta_url || '', advertiser_name: ad.advertiser_name || 'XERA1', theme: ad.theme, layout: ad.layout,
      every_n: ad.every_n, priority: ad.priority, is_active: ad.is_active, starts_at: toLocalInput(ad.starts_at), ends_at: toLocalInput(ad.ends_at),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const preview = { ...f, image_url: f.image?.url || null, title: f.title || 'Titre de votre publicité', body: f.body };
  const live = (ad) => ad.is_active && (!ad.starts_at || Date.parse(ad.starts_at) <= Date.now()) && (!ad.ends_at || Date.parse(ad.ends_at) > Date.now());

  return (
    <div className="stack">
      <div className="ads-admin">
        <form className="card card--pad stack" onSubmit={save}>
          <h3 style={{ fontSize: 16 }}>{f.id ? 'Modifier la publicité' : 'Nouvelle publicité XERA1'}</h3>
          <div className="field"><label htmlFor="ad-title">Titre</label><input id="ad-title" className="input" value={f.title} onChange={set('title')} maxLength={120} required placeholder="Ex. Passez Pro et boostez vos preuves" /></div>
          <div className="field"><label htmlFor="ad-body">Texte</label><textarea id="ad-body" className="textarea" value={f.body} onChange={set('body')} maxLength={1500} placeholder="Le message affiché au-dessus du visuel" /><span className="hint">{f.body.length}/1500</span></div>
          <div className="field"><span className="field-label">Visuel (compressé automatiquement)</span><MediaPicker value={f.image} onChange={(v) => setF({ ...f, image: v?.type === 'video' ? null : v })} folder="ads" label="Ajouter une image" /><span className="hint">Sans image : visuel XERA1 généré avec le titre. Format conseillé 1200 × 628.</span></div>
          <div className="ps-two">
            <div className="field"><label htmlFor="ad-adv">Annonceur</label><input id="ad-adv" className="input" value={f.advertiser_name} onChange={set('advertiser_name')} maxLength={80} /></div>
            <div className="field"><label htmlFor="ad-tag">Accroche (sous l’annonceur)</label><input id="ad-tag" className="input" value={f.tagline} onChange={set('tagline')} maxLength={80} placeholder="Ex. Offre de lancement" /></div>
          </div>
          <div className="ps-two">
            <div className="field"><label htmlFor="ad-cta">Texte du bouton</label><input id="ad-cta" className="input" value={f.cta_label} onChange={set('cta_label')} maxLength={40} /></div>
            <div className="field"><label htmlFor="ad-url">Lien du bouton</label><input id="ad-url" className="input" value={f.cta_url} onChange={set('cta_url')} placeholder="/abonnements ou https://…" /></div>
          </div>
          <div className="field">
            <span className="field-label">Couleurs</span>
            <div className="ads-themes">
              {Object.entries(AD_THEMES).map(([k, t]) => (
                <button key={k} type="button" className={`ads-theme${f.theme === k ? ' is-on' : ''}`} style={{ '--ad-a': t.a, '--ad-b': t.b }} onClick={() => setF({ ...f, theme: k })}>
                  <i /> {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field-label">Mise en page</span>
            <div className="tabs">
              {[['image', 'image', 'Grand visuel'], ['banner', 'panorama', 'Bannière'], ['text', 'notes', 'Texte seul']].map(([k, i, l]) => (
                <button key={k} type="button" className={`tab${f.layout === k ? ' is-active' : ''}`} onClick={() => setF({ ...f, layout: k })}><Icon name={i} /> {l}</button>
              ))}
            </div>
          </div>
          <div className="ps-two">
            <div className="field"><label htmlFor="ad-n">Une pub toutes les… preuves</label><input id="ad-n" className="input" type="number" min="3" max="50" value={f.every_n} onChange={set('every_n')} /></div>
            <div className="field"><label htmlFor="ad-p">Priorité (plus haut = d’abord)</label><input id="ad-p" className="input" type="number" value={f.priority} onChange={set('priority')} /></div>
          </div>
          <div className="ps-two">
            <div className="field"><label htmlFor="ad-s">Début (facultatif)</label><input id="ad-s" className="input" type="datetime-local" value={f.starts_at} onChange={set('starts_at')} /></div>
            <div className="field"><label htmlFor="ad-e">Fin (facultatif)</label><input id="ad-e" className="input" type="datetime-local" value={f.ends_at} onChange={set('ends_at')} /></div>
          </div>
          <label className="row" style={{ fontSize: 14 }}><input type="checkbox" checked={f.is_active} onChange={set('is_active')} /> Diffuser dans le fil</label>
          <div className="row">
            <Button variant="primary" icon="ads_click" loading={busy}>{f.id ? 'Enregistrer' : 'Publier la pub'}</Button>
            {f.id && <Button type="button" variant="ghost" onClick={() => setF(AD_EMPTY)}>Annuler</Button>}
          </div>
        </form>
        <div className="ads-preview">
          <span className="ads-preview-label">Aperçu dans le fil</span>
          <AdCard ad={preview} preview />
        </div>
      </div>

      <ErrorLine error={error} />
      <section className="card card--pad stack">
        <h3 style={{ fontSize: 16 }}>Publicités ({data?.length || 0})</h3>
        {!data ? (
          <Skeleton height={80} radius={12} />
        ) : !data.length ? (
          <p className="muted">Aucune publicité pour le moment. Créez-en une ci-dessus.</p>
        ) : (
          <div className="list">
            {data.map((ad) => {
              const t = AD_THEMES[ad.theme] || AD_THEMES.violet;
              const ctr = ad.impressions ? ((ad.clicks / ad.impressions) * 100).toFixed(1) : '0';
              return (
                <div key={ad.id} className="list-item ads-row">
                  <span className="ads-thumb" style={{ '--ad-a': t.a, '--ad-b': t.b }}>{ad.image_url && <img src={ad.image_url} alt="" />}</span>
                  <span style={{ minWidth: 0 }}>
                    <span className="title" style={{ display: 'block' }}>{ad.title}</span>
                    <span className="ads-stats">
                      <Badge tone={live(ad) ? 'success' : 'pause'}>{live(ad) ? 'En ligne' : ad.is_active ? 'Programmée / terminée' : 'En pause'}</Badge>
                      <span><Icon name="visibility" size={15} /> {ad.impressions} vues</span>
                      <span><Icon name="ads_click" size={15} /> {ad.clicks} clics ({ctr} %)</span>
                      <span>1 / {ad.every_n} preuves</span>
                      {ad.ends_at && <span>jusqu’au {fmtDate(ad.ends_at)}</span>}
                    </span>
                  </span>
                  <span className="row" style={{ gap: 4 }}>
                    <button className={`switch${ad.is_active ? ' is-on' : ''}`} role="switch" aria-checked={ad.is_active} aria-label="Diffuser" onClick={() => toggle(ad)} />
                    <button className="icon-btn" onClick={() => edit(ad)} aria-label="Modifier"><Icon name="edit" /></button>
                    <button className="icon-btn" onClick={() => remove(ad)} aria-label="Supprimer" style={{ color: 'var(--failure)' }}><Icon name="delete" /></button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function Announcements() {
  const { user } = useAuth();
  const { toast } = useUi();
  const [f, setF] = useState({ id: null, title: '', body: '', pinned: false });
  const { data, load } = useLoad(async () => {
    if (DEMO) return [];
    const { data: rows } = await supabase.from('admin_announcements').select('*').is('deleted_at', null).order('is_pinned', { ascending: false }).order('created_at', { ascending: false });
    return rows || [];
  }, []);
  async function save(e) {
    e.preventDefault();
    try {
      if (f.id) {
        const { error } = await supabase.from('admin_announcements').update({ title: f.title.trim(), body: f.body.trim(), is_pinned: f.pinned, updated_at: new Date().toISOString() }).eq('id', f.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('admin_announcements').insert({ title: f.title.trim(), body: f.body.trim(), is_pinned: f.pinned, author_id: user.id });
        if (error) throw error;
      }
      toast('success', f.id ? 'Annonce modifiée' : 'Annonce publiée');
      setF({ id: null, title: '', body: '', pinned: false });
      load();
    } catch (err) {
      toast('error', 'Enregistrement impossible', err.message);
    }
  }
  async function remove(a) {
    if (!window.confirm('Supprimer cette annonce ?')) return;
    await supabase.from('admin_announcements').update({ deleted_at: new Date().toISOString(), deleted_by: user.id }).eq('id', a.id);
    load();
  }
  return (
    <div className="stack">
      <form className="card card--pad stack" onSubmit={save}>
        <input className="input" placeholder="Titre de l’annonce" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required aria-label="Titre" />
        <textarea className="textarea" placeholder="Contenu de l’annonce" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required aria-label="Contenu" />
        <label className="row" style={{ fontSize: 14 }}>
          <input type="checkbox" checked={f.pinned} onChange={(e) => setF({ ...f, pinned: e.target.checked })} /> Épingler en haut
        </label>
        <div className="row">
          <Button variant="primary" icon="campaign">{f.id ? 'Enregistrer' : 'Publier l’annonce'}</Button>
          {f.id && <Button type="button" variant="ghost" onClick={() => setF({ id: null, title: '', body: '', pinned: false })}>Annuler</Button>}
        </div>
      </form>
      {(data || []).map((a) => (
        <section key={a.id} className="card card--pad stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{a.is_pinned && '📌 '}{a.title}</strong>
            <span className="muted" style={{ fontSize: 12 }}>{timeAgo(a.created_at)}</span>
          </div>
          <p className="muted" style={{ whiteSpace: 'pre-line', fontSize: 14 }}>{a.body}</p>
          <div className="row">
            <Button size="sm" icon="edit" onClick={() => setF({ id: a.id, title: a.title, body: a.body, pinned: a.is_pinned })}>Modifier</Button>
            <Button size="sm" variant="ghost" className="btn--danger" icon="delete" onClick={() => remove(a)}>Supprimer</Button>
          </div>
        </section>
      ))}
    </div>
  );
}

function Badges() {
  const { toast } = useUi();
  const [target, setTarget] = useState(null);
  const [type, setType] = useState('creator');
  const [plan, setPlan] = useState('');
  const [pageQ, setPageQ] = useState('');
  const [pagesFound, setPagesFound] = useState([]);
  const { data: requests, load } = useLoad(async () => {
    if (DEMO) return [];
    // Pas de clé étrangère verification_requests → users : on charge les membres à part
    // (la jointure `users(...)` renvoyait une erreur 400 et l'onglet restait vide).
    const { data, error } = await supabase.from('verification_requests').select('id, user_id, type, status, created_at').eq('status', 'pending').order('created_at');
    if (error) throw error;
    const ids = [...new Set((data || []).map((r) => r.user_id).filter(Boolean))];
    const { data: people } = ids.length ? await supabase.from('users').select(USER_BADGE_COLUMNS).in('id', ids) : { data: [] };
    const byId = new Map((people || []).map((u) => [u.id, u]));
    return (data || []).map((r) => ({ ...r, users: byId.get(r.user_id) || null }));
  }, []);

  async function grant(userId, t, giftPlan) {
    if (giftPlan) await apiFetch('/api/admin/gift-plan', { method: 'POST', body: { target_user_id: userId, plan: giftPlan } });
    const { error } = await supabase.from('verified_badges').upsert({ user_id: userId, type: t }, { onConflict: 'user_id,type' });
    if (error) throw error;
    await supabase.from('verification_requests').update({ status: 'approved' }).eq('user_id', userId).eq('type', t).eq('status', 'pending');
  }
  async function revoke(userId, t) {
    const { error } = await supabase.from('verified_badges').delete().eq('user_id', userId).eq('type', t);
    if (error) throw error;
  }
  async function act(fn, ok) {
    try {
      await fn();
      toast('success', ok);
      load();
    } catch (e) {
      toast('error', 'Action impossible', e.message);
    }
  }
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!pageQ.trim() || DEMO) return setPagesFound([]);
      const { data } = await supabase.from('professional_pages').select('id, name, slug, avatar_url, is_verified').ilike('name', `%${pageQ.trim().replace(/[%_]/g, '')}%`).limit(6);
      setPagesFound(data || []);
    }, 280);
    return () => clearTimeout(t);
  }, [pageQ]);

  return (
    <div className="stack">
      <section className="card card--pad stack">
        <h3 style={{ fontSize: 16 }}>Demandes de vérification ({requests?.length || 0})</h3>
        {!requests?.length ? (
          <p className="muted">Aucune demande en attente.</p>
        ) : (
          <div className="list">
            {requests.map((r) => (
              <div key={r.id} className="list-item admin-row">
                <Avatar user={r.users || {}} size={34} />
                <span className="grow">
                  <UserName user={r.users || {}} className="title" />
                  <span className="sub" style={{ display: 'block' }}>{r.type === 'staff' ? 'Équipe / entreprise' : 'Créateur'} · {timeAgo(r.created_at)}</span>
                </span>
                <Button size="sm" variant="primary" onClick={() => act(() => grant(r.user_id, r.type, plan || null), 'Vérification accordée')}>Approuver</Button>
                <Button size="sm" variant="ghost" className="btn--danger" onClick={() => act(() => supabase.from('verification_requests').update({ status: 'rejected' }).eq('id', r.id), 'Demande refusée')}>Refuser</Button>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="card card--pad stack">
        <h3 style={{ fontSize: 16 }}>Attribuer ou retirer un badge</h3>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type de badge">
            <option value="creator">Créateur vérifié</option>
            <option value="staff">Équipe / entreprise</option>
            <option value="fata">Fata</option>
          </select>
          <select className="select" style={{ width: 'auto' }} value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Offrir un plan">
            <option value="">Sans plan offert</option>
            <option value="standard">Offrir Standard</option>
            <option value="medium">Offrir Medium</option>
            <option value="pro">Offrir Pro (badge Gold)</option>
          </select>
        </div>
        {target ? (
          <div className="list-item admin-row card" style={{ padding: 10 }}>
            <Avatar user={target} size={36} />
            <UserName user={target} className="title grow" />
            <Button size="sm" variant="primary" onClick={() => act(() => grant(target.id, type, plan || null), 'Badge attribué')}>Attribuer</Button>
            <Button size="sm" variant="ghost" className="btn--danger" onClick={() => act(() => revoke(target.id, type), 'Badge retiré')}>Retirer</Button>
            <button className="icon-btn" onClick={() => setTarget(null)} aria-label="Changer de membre"><Icon name="close" /></button>
          </div>
        ) : (
          <UserPicker onPick={setTarget} />
        )}
      </section>
      <section className="card card--pad stack">
        <h3 style={{ fontSize: 16 }}>Pages vérifiées</h3>
        <div className="input-wrap">
          <Icon name="apartment" />
          <input className="input" placeholder="Nom de la page pro" value={pageQ} onChange={(e) => setPageQ(e.target.value)} aria-label="Rechercher une page" />
        </div>
        {pagesFound.map((p) => (
          <div key={p.id} className="list-item admin-row">
            <Avatar user={{ name: p.name, avatar: p.avatar_url }} size={34} />
            <Link to={`/page/${p.slug || p.id}`} className="title grow">{p.name}</Link>
            <Button size="sm" variant="primary" onClick={() => act(() => grant(p.id, 'page', null), 'Page vérifiée')}>Vérifier</Button>
            <Button size="sm" variant="ghost" className="btn--danger" onClick={() => act(() => revoke(p.id, 'page'), 'Vérification retirée')}>Retirer</Button>
          </div>
        ))}
      </section>
    </div>
  );
}

const SUSPENSION_ERRORS = {
  NOT_AUTHORIZED: 'Vous n’avez pas les droits nécessaires.',
  SUSPENSION_TARGET_INVALID: 'Ce compte ne peut pas être suspendu.',
  SUSPENSION_DURATION_INVALID: 'Cette durée n’est pas valide.',
  SUSPENSION_REASON_REQUIRED: 'Indiquez un motif.',
};

const DM_REASONS = { spam: 'Spam', harassment: 'Harcèlement', inappropriate: 'Contenu inapproprié', scam: 'Arnaque', other: 'Autre' };

/** Messages privés signalés : seule la copie du message signalé est lisible, jamais la conversation. */
function MessageReports() {
  const { toast } = useUi();
  const [status, setStatus] = useState('open');
  const { data, error, load } = useLoad(async () => {
    if (DEMO) return [];
    const { data: rows, error: failure } = await supabase.from('dm_reports').select('*').eq('status', status).order('created_at', { ascending: false }).limit(50);
    if (failure) throw failure;
    const ids = [...new Set(rows.flatMap((row) => [row.reporter_id, row.reported_user_id]).filter(Boolean))];
    const { data: users } = ids.length ? await supabase.from('users').select('id, name, avatar').in('id', ids) : { data: [] };
    const byId = Object.fromEntries((users || []).map((item) => [item.id, item]));
    return rows.map((row) => ({ ...row, reporter: byId[row.reporter_id], reported: byId[row.reported_user_id] }));
  }, [status]);
  async function close(id, next) {
    const { error: failure } = await supabase.from('dm_reports').update({ status: next }).eq('id', id);
    if (failure) return toast('error', 'Action impossible', failure.message);
    toast('success', 'Signalement classé');
    load();
  }
  async function openMedia(id) {
    const tab = window.open('', '_blank');
    try {
      const { url } = await api(`/api/admin/message-reports/${id}/media`);
      if (tab) {
        tab.opener = null;
        tab.location = url;
      }
    } catch (e) {
      tab?.close();
      toast('error', 'Pièce jointe indisponible', e.message);
    }
  }
  return (
    <div className="stack">
      <div className="chip-row">
        {[['open', 'À traiter'], ['actioned', 'Sanctionnés'], ['reviewed', 'Examinés'], ['dismissed', 'Écartés']].map(([key, label]) => (
          <button key={key} className={`chip${status === key ? ' is-active' : ''}`} onClick={() => setStatus(key)}>{label}</button>
        ))}
      </div>
      <ErrorLine error={error} />
      {!data ? <Skeleton height={100} radius={12} /> : data.length === 0 ? <EmptyState icon="report" title="Aucun signalement ici" /> : data.map((row) => (
        <section key={row.id} className="card card--pad stack">
          <div className="list-item admin-row" style={{ padding: 0 }}>
            <Avatar user={row.reported || {}} size={36} />
            <span className="grow">
              <span className="title" style={{ display: 'block' }}>
                {row.reported ? <Link to={`/u/${row.reported.id}`}>{row.reported.name}</Link> : 'Compte supprimé'} · {DM_REASONS[row.reason] || row.reason}
              </span>
              <span className="sub">Signalé par {row.reporter?.name || 'un membre'} · {fmtDate(row.created_at)}</span>
            </span>
          </div>
          {row.message_snapshot?.body && <blockquote className="report-quote">{row.message_snapshot.body}</blockquote>}
          {row.details && <p className="sub">{row.details}</p>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {row.message_snapshot?.media_path && <Button size="sm" icon="attachment" onClick={() => openMedia(row.id)}>Voir la pièce jointe</Button>}
            {status === 'open' && (
              <>
                <Button size="sm" variant="primary" onClick={() => close(row.id, 'actioned')}>Sanctionné</Button>
                <Button size="sm" onClick={() => close(row.id, 'reviewed')}>Examiné, sans suite</Button>
                <Button size="sm" variant="ghost" onClick={() => close(row.id, 'dismissed')}>Signalement abusif</Button>
              </>
            )}
          </div>
        </section>
      ))}
      <p className="muted" style={{ fontSize: 12.5 }}>Pour suspendre la personne, passez par l’onglet Modération.</p>
    </div>
  );
}

function Moderation() {
  const { toast } = useUi();
  const [target, setTarget] = useState(null);
  const [hours, setHours] = useState('24');
  const [reason, setReason] = useState('');
  const banned = target?.banned_until && Date.parse(target.banned_until) > Date.now();
  async function ban() {
    const h = Math.max(1, parseInt(hours, 10) || 0);
    if (reason.trim().length < 3) return toast('error', 'Motif manquant', 'La personne suspendue doit pouvoir le lire.');
    const { data, error } = await supabase.rpc('suspend_member', { p_user_id: target.id, p_hours: h, p_reason: reason.trim() });
    if (error) return toast('error', 'Suspension impossible', SUSPENSION_ERRORS[Object.keys(SUSPENSION_ERRORS).find((code) => error.message.includes(code))] || error.message);
    setTarget({ ...target, banned_until: data });
    setReason('');
    toast('success', 'Compte suspendu', `Pendant ${h} h. La personne est prévenue et peut lire le motif.`);
  }
  async function unban() {
    const { error } = await supabase.rpc('lift_member_suspension', { p_user_id: target.id });
    if (error) return toast('error', 'Action impossible', error.message);
    setTarget({ ...target, banned_until: null });
    toast('success', 'Suspension levée');
  }
  return (
    <section className="card card--pad stack">
      <h3 style={{ fontSize: 16 }}>Suspendre un compte</h3>
      {target ? (
        <>
          <div className="list-item admin-row card" style={{ padding: 10 }}>
            <Avatar user={target} size={36} />
            <span className="grow">
              <UserName user={target} className="title" />
              <span className="sub" style={{ display: 'block' }}>{banned ? `Suspendu jusqu’au ${fmtDate(target.banned_until)}` : 'Compte actif'}</span>
            </span>
            <button className="icon-btn" onClick={() => setTarget(null)} aria-label="Changer de membre"><Icon name="close" /></button>
          </div>
          {banned ? (
            <Button variant="primary" icon="lock_open" onClick={unban}>Lever la suspension</Button>
          ) : (
            <div className="admin-form">
              <input className="input" type="number" min="1" value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Durée en heures" placeholder="Durée (heures)" />
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motif, lisible par la personne (obligatoire)" aria-label="Motif" />
              <Button className="btn--danger" icon="block" onClick={ban}>Suspendre</Button>
            </div>
          )}
        </>
      ) : (
        <UserPicker onPick={setTarget} />
      )}
      <p className="muted" style={{ fontSize: 12.5 }}>Pour masquer une publication, utilisez le menu « Admin » sur la publication dans le fil.</p>
    </section>
  );
}

function Bots() {
  const { toast } = useUi();
  const [count, setCount] = useState('');
  const { data: st, error, load } = useLoad(() => api('/api/admin/bots/status'), []);
  async function call(path, body, ok) {
    try {
      await api(path, { method: 'POST', body });
      toast('success', ok);
      load();
    } catch (e) {
      toast('error', 'Action impossible', e.message);
    }
  }
  return (
    <div className="stack">
      <ErrorLine error={error} />
      <div className="kpi-grid">
        <div className="kpi"><Icon name="smart_toy" /><strong>{st?.totalBots ?? '—'}</strong><span>Bots au total</span></div>
        <div className="kpi"><Icon name="play_circle" /><strong>{st?.activeCount ?? '—'}</strong><span>Actifs</span></div>
        <div className="kpi"><Icon name="tune" /><strong>{st?.configuredActiveCount ?? '—'}</strong><span>Objectif actifs</span></div>
        <div className="kpi"><Icon name="bolt" /><strong>{st?.forcePosts ? 'Oui' : 'Non'}</strong><span>Publications forcées</span></div>
      </div>
      <section className="card card--pad admin-form">
        <input className="input" type="number" min="0" placeholder="Nombre de bots actifs" value={count} onChange={(e) => setCount(e.target.value)} aria-label="Nombre de bots actifs" />
        <Button onClick={() => call('/api/admin/bots/set-active-count', { count: Number(count) }, 'Nombre mis à jour')}>Appliquer</Button>
        <Button onClick={() => call('/api/admin/bots/set-force-posts', { enabled: !st?.forcePosts }, 'Réglage mis à jour')}>{st?.forcePosts ? 'Désactiver' : 'Activer'} les publications forcées</Button>
        <Button variant="primary" icon="play_arrow" onClick={() => call('/api/admin/bots/run-now', undefined, 'Exécution lancée')}>Lancer maintenant</Button>
        <Button
          className="btn--danger"
          icon="delete"
          onClick={() => window.confirm('Supprimer tous les bots ?') && call('/api/admin/bots/delete-all', undefined, 'Bots supprimés')}
        >
          Tout supprimer
        </Button>
      </section>
      {(st?.sample || []).length > 0 && (
        <div className="list card" style={{ padding: 6 }}>
          {st.sample.map((b) => (
            <div key={b.user_id} className="list-item admin-row">
              <Avatar user={{ name: b.display_name, avatar: b.avatar_url }} size={34} />
              <span className="grow">
                <span className="title" style={{ display: 'block' }}>{b.display_name}</span>
                <span className="sub">Publie vers {b.schedule_hour} h · encourage {b.encourage_days} j</span>
              </span>
              <button className={`switch${b.active ? ' is-on' : ''}`} role="switch" aria-checked={b.active} onClick={() => call('/api/admin/bots/toggle-active', { user_id: b.user_id, active: !b.active }, 'Bot mis à jour')} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const MOODS = { happy: '😀', love: '😍', neutral: '😐', sad: '😕', angry: '😡' };

function Feedback() {
  const { data } = useLoad(async () => {
    if (DEMO) return [];
    const { data: rows } = await supabase.from('feedback_inbox').select('id, created_at, mood, comment, sender_user_id').order('created_at', { ascending: false }).limit(200);
    return rows || [];
  }, []);
  if (!data) return <Skeleton height={100} radius={12} />;
  if (!data.length) return <EmptyState art="chat" title="Aucun retour pour le moment" />;
  return (
    <div className="list card" style={{ padding: 6 }}>
      {data.map((f) => (
        <div key={f.id} className="list-item" style={{ alignItems: 'flex-start' }}>
          <span style={{ fontSize: 22 }}>{MOODS[f.mood] || '💬'}</span>
          <span className="grow">
            <span style={{ display: 'block', fontSize: 14.5, whiteSpace: 'pre-line' }}>{f.comment || <em className="muted">Sans commentaire</em>}</span>
            <span className="sub">
              {timeAgo(f.created_at)} {f.sender_user_id && <Link to={`/u/${f.sender_user_id}`} style={{ textDecoration: 'underline' }}>voir le membre</Link>}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

function Email() {
  const { toast } = useUi();
  const [f, setF] = useState({ subject: '', body: '', ctaLabel: '', ctaUrl: '' });
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault();
    if (!window.confirm('Envoyer cet e-mail à TOUS les membres ?')) return;
    setBusy(true);
    try {
      const r = await api('/api/admin/broadcast-email', { method: 'POST', body: f, timeout: 60000 });
      toast('success', 'E-mail envoyé', r?.sent ? `${r.sent} destinataires.` : undefined);
      setF({ subject: '', body: '', ctaLabel: '', ctaUrl: '' });
    } catch (err) {
      toast('error', 'Envoi impossible', err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card card--pad stack" onSubmit={send}>
      <input className="input" placeholder="Sujet de l’e-mail" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required aria-label="Sujet" />
      <textarea className="textarea" style={{ minHeight: 160 }} placeholder="Contenu de l’e-mail (sauts de ligne conservés)" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required aria-label="Contenu" />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <input className="input grow" placeholder="Texte du bouton (ex. Ouvrir l’app)" value={f.ctaLabel} onChange={(e) => setF({ ...f, ctaLabel: e.target.value })} aria-label="Texte du bouton" />
        <input className="input grow" placeholder="Lien du bouton (facultatif)" value={f.ctaUrl} onChange={(e) => setF({ ...f, ctaUrl: e.target.value })} aria-label="Lien du bouton" />
      </div>
      <Button variant="primary" icon="send" loading={busy}>Envoyer à tout le monde</Button>
    </form>
  );
}

/** Par semaine d'inscription : publier vite, publier trois fois, rester. */
function Growth() {
  const { data, error } = useLoad(fetchGrowthReport, []);
  if (error) return <ErrorLine error={error} />;
  if (!data) return <Skeleton height={220} radius={12} />;
  if (!data.length) return <EmptyState art="empty" title="Aucune inscription sur la période" />;
  const share = (count, total) => (count === null ? <span className="muted">en cours</span> : <><strong>{`${Math.round((count / total) * 100)} %`}</strong> <span className="muted">{count}</span></>);
  return (
    <section className="card card--pad growth-report">
      <p className="muted">Une ligne par semaine d’inscription, sans les bots. « En cours » : la période à mesurer n’est pas terminée.</p>
      <div className="growth-report-scroll">
        <table>
          <thead><tr><th scope="col">Semaine du</th><th scope="col">Inscrits</th><th scope="col">Invités par un ami</th><th scope="col">Une preuve en 24 h</th><th scope="col">3 preuves en 14 jours</th><th scope="col">Publient en 4e semaine</th></tr></thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.week}>
                <th scope="row">{new Date(`${row.week}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</th>
                <td><strong>{row.signups}</strong></td>
                <td>{row.invited}</td>
                <td>{share(row.posted_24h, row.signups)}</td>
                <td>{share(row.three_in_14_days, row.signups)}</td>
                <td>{share(row.active_week_4, row.signups)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const PANELS = { pulse: Pulse, growth: Growth, payments: Payments, withdrawals: Withdrawals, codes: Codes, partners: Partners, 'partner-api': PartnerApi, ads: Ads, announcements: Announcements, badges: Badges, moderation: Moderation, reports: MessageReports, bots: Bots, feedback: Feedback, email: Email };

export default function Admin({ initialTab = 'pulse' }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  // Les notifications ouvrent directement le bon onglet : /admin?onglet=withdrawals
  const tab = PANELS[params.get('onglet')] ? params.get('onglet') : initialTab;
  const setTab = (next) => setParams({ onglet: next }, { replace: true });
  const allowed = DEMO || user?.id === SUPER_ADMIN_ID;
  const Panel = PANELS[tab];
  return (
    <>
      <TopBar back title="Administration" />
      <main className="main main--wide">
        {!allowed ? (
          <div className="card card--pad" style={{ textAlign: 'center' }}>
            <Art name="verified" size={150} />
            <h2 style={{ fontSize: 20 }}>Accès refusé</h2>
            <p className="muted">Vous n’avez pas les droits nécessaires.</p>
          </div>
        ) : (
          <>
            <div className="chip-row admin-tabs" role="tablist">
              {TABS.map(([k, icon, label]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' is-active' : ''}`} onClick={() => setTab(k)}>
                  <Icon name={icon} />
                  {label}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 16 }}>
              <Panel />
            </div>
          </>
        )}
      </main>
    </>
  );
}
