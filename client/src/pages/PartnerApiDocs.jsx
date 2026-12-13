import { useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { Badge, Button } from '../components/ui';

const BASE_URL = 'https://xera1.xyz/api/v1';
const SECTIONS = [
  ['demarrage', 'Démarrage'],
  ['authentification', 'Authentification'],
  ['permissions', 'Permissions'],
  ['endpoints', 'Endpoints'],
  ['pagination', 'Pagination'],
  ['workflow', 'Workflow éditorial'],
  ['erreurs', 'Erreurs et limites'],
  ['donnees', 'Données et confidentialité'],
];

const CURL_LIST = `curl "${BASE_URL}/projects?limit=25" \\
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \\
  -H "Accept: application/json"`;

const CURL_REVIEW = `curl -X PATCH "${BASE_URL}/submissions/SUBMISSION_UUID" \\
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"status":"under_review","review_note":"Dossier en cours d’examen."}'`;

const CURL_NEXT_PAGE = `curl "${BASE_URL}/submissions?limit=25&cursor=CURSEUR_RENVOYE" \\
  -H "Authorization: Bearer $XERA_PARTNER_API_KEY"`;

const JS_FETCH = `const response = await fetch(
  "${BASE_URL}/submissions?limit=25&status=submitted",
  { headers: { Authorization: \`Bearer \${process.env.XERA_PARTNER_API_KEY}\` } }
);

if (!response.ok) {
  const problem = await response.json();
  throw new Error(\`XERA1 API \${problem.error.code}: \${problem.error.message}\`);
}

const page = await response.json();`;

const PROJECT_RESPONSE = `{
  "data": [
    {
      "submission": { "id": "SUBMISSION_UUID" },
      "project": {
        "id": "PROJECT_UUID",
        "title": "Exemple de projet",
        "goal": "Objectif du projet",
        "description": "Description publique…",
        "progress_status": "in_progress",
        "stage": "prototype",
        "milestones": [],
        "cover_url": null,
        "updated_at": "2026-12-12T10:30:00+00:00",
        "creator": { "id": "USER_UUID", "name": "Nom public", "avatar": null }
      }
    }
  ],
  "pagination": { "limit": 25, "has_more": false, "next_cursor": null },
  "request_id": "REQUEST_UUID"
}`;

const SUBMISSION_RESPONSE = `{
  "data": {
    "submission": {
      "id": "SUBMISSION_UUID",
      "status": "submitted",
      "note": "Message facultatif du créateur",
      "review_note": null,
      "external_reference": null,
      "submitted_at": "2026-12-12T10:30:00+00:00",
      "reviewed_at": null,
      "published_at": null,
      "updated_at": "2026-12-12T10:30:00+00:00"
    },
    "project": { "id": "PROJECT_UUID", "title": "Exemple de projet" }
  },
  "request_id": "REQUEST_UUID"
}`;

const EVENT_RESPONSE = `{
  "data": [
    {
      "id": 14,
      "actor_type": "partner_api",
      "previous_status": "submitted",
      "next_status": "under_review",
      "note": "Dossier en cours d’examen.",
      "created_at": "2026-12-12T11:00:00+00:00"
    }
  ],
  "pagination": { "limit": 50, "has_more": false, "next_cursor": null },
  "request_id": "REQUEST_UUID"
}`;

const ERROR_RESPONSE = `{
  "error": {
    "code": "INSUFFICIENT_SCOPE",
    "message": "Cette clé ne possède pas le droit submissions:read.",
    "request_id": "REQUEST_UUID",
    "documentation_url": "https://xera1.xyz/docs/api/partenaires#erreurs"
  }
}`;

const SCOPES = [
  ['projects:read', 'Lire les projets transmis', 'Lit les informations publiques des projets que leur propriétaire a explicitement transmis à cette intégration. La réponse ne contient que l’identifiant de soumission.'],
  ['submissions:read', 'Lire les soumissions', 'Lit les états éditoriaux, les notes, les références FindInRDC et le journal des décisions.'],
  ['submissions:review', 'Gérer les décisions éditoriales', 'Fait avancer une soumission dans les transitions autorisées et ajoute une entrée au journal.'],
];

const ENDPOINTS = [
  ['GET', '/health', 'Public', 'Vérifie que le processus API répond. Ce contrôle ne vérifie pas la disponibilité de Supabase.'],
  ['GET', '/openapi.json', 'Public', 'Télécharge le contrat OpenAPI 3.1 de la version v1.'],
  ['GET', '/projects', 'projects:read', 'Liste les projets partagés avec cette intégration.'],
  ['GET', '/submissions', 'submissions:read', 'Liste les soumissions avec leur statut et leurs informations éditoriales.'],
  ['GET', '/submissions/{id}', 'submissions:read', 'Lit une soumission précise et les informations publiques de son projet.'],
  ['GET', '/submissions/{id}/events', 'submissions:read', 'Lit le journal paginé des changements éditoriaux.'],
  ['PATCH', '/submissions/{id}', 'submissions:review', 'Enregistre une décision FindInRDC.'],
];

function SectionHeading({ eyebrow, title, children }) {
  return (
    <div className="api-doc-heading">
      {eyebrow && <span className="api-doc-eyebrow">{eyebrow}</span>}
      <h2>{title}</h2>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

function CodePanel({ title, language = 'text', code, copied, onCopy }) {
  return (
    <div className="api-doc-code card">
      <div className="api-doc-code-head">
        <span>{title}</span>
        <div className="row" style={{ gap: 8 }}>
          <span className="api-doc-language">{language}</span>
          <Button size="sm" variant="ghost" icon={copied ? 'check' : 'content_copy'} onClick={() => onCopy(code)}>
            {copied ? 'Copié' : 'Copier'}
          </Button>
        </div>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}

function EndpointCard({ method, path, scope, summary, children }) {
  return (
    <article className="api-doc-endpoint card card--pad">
      <div className="api-doc-endpoint-head">
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <Badge tone={method === 'GET' ? 'success' : 'warning'}>{method}</Badge>
          <code className="api-doc-path">{path}</code>
        </div>
        <Badge icon={scope === 'Public' ? 'public' : 'verified_user'}>{scope}</Badge>
      </div>
      <p className="api-doc-endpoint-summary">{summary}</p>
      {children && <div className="api-doc-endpoint-detail">{children}</div>}
    </article>
  );
}

export default function PartnerApiDocs() {
  const [copied, setCopied] = useState('');

  async function copy(code) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied(''), 1800);
    } catch {
      setCopied('');
    }
  }

  return (
    <>
      <TopBar back title="Documentation API partenaires" />
      <main className="main main--wide api-doc-page">
        <section className="api-doc-hero card card--pad">
          <div className="api-doc-hero-glow" aria-hidden="true" />
          <div className="api-doc-hero-content">
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <Badge icon="api">XERA1 Partner API</Badge>
              <Badge>Version 1</Badge>
              <Badge tone="success" icon="lock">HTTPS</Badge>
            </div>
            <span className="api-doc-eyebrow">DOCUMENTATION TECHNIQUE</span>
            <h1>Connecter XERA1 à vos outils.</h1>
            <p className="api-doc-lead">Une API serveur-à-serveur pour recevoir les projets transmis par leurs créateurs, suivre leur examen et publier la décision de FindInRDC.</p>
            <div className="api-doc-base"><Icon name="dns" /><span>Base URL</span><code>{BASE_URL}</code></div>
            <div className="row api-doc-actions" style={{ flexWrap: 'wrap' }}>
              <a className="btn btn--primary" href="/api/v1/openapi.json" target="_blank" rel="noreferrer"><Icon name="data_object" /> OpenAPI 3.1</a>
              <Link className="btn btn--ghost" to="/admin"><Icon name="settings" /> Gestion des clés</Link>
            </div>
          </div>
          <div className="api-doc-hero-aside">
            <span className="api-doc-aside-label">Le parcours</span>
            <div className="api-doc-step"><span>01</span><div><strong>Le créateur transmet</strong><small>Le projet reste privé avant son accord.</small></div></div>
            <div className="api-doc-step"><span>02</span><div><strong>FindInRDC examine</strong><small>La revue et l’avancement XERA1 restent distincts.</small></div></div>
            <div className="api-doc-step"><span>03</span><div><strong>La décision est tracée</strong><small>Chaque transition est écrite dans le journal.</small></div></div>
          </div>
        </section>

        <div className="api-doc-layout">
          <nav className="api-doc-nav card" aria-label="Sommaire de la documentation">
            <strong>Dans ce guide</strong>
            {SECTIONS.map(([id, title], index) => (
              <a key={id} href={`#${id}`}><span>{String(index + 1).padStart(2, '0')}</span>{title}</a>
            ))}
            <a className="api-doc-nav-openapi" href="/api/v1/openapi.json" target="_blank" rel="noreferrer"><Icon name="data_object" /> Spécification OpenAPI</a>
          </nav>

          <div className="api-doc-content">
            <section id="demarrage" className="api-doc-section">
              <SectionHeading eyebrow="01 · DÉMARRAGE" title="Votre première requête" >Les appels partenaires se font depuis votre serveur. Gardez la clé côté serveur et utilisez HTTPS.</SectionHeading>
              <div className="api-doc-grid api-doc-grid--two">
                <article className="card card--pad api-doc-info-card"><span className="lead-icon"><Icon name="handshake" /></span><h3>1. Enregistrez le partenaire</h3><p className="muted">L’administrateur crée sa fiche dans Administration → API partenaires, vérifie l’intégration puis l’active. Il émet ensuite une clé liée à cette fiche.</p></article>
                <article className="card card--pad api-doc-info-card"><span className="lead-icon"><Icon name="terminal" /></span><h3>2. Stockez le secret</h3><p className="muted">Copiez le secret lorsqu’il apparaît et placez-le dans les variables d’environnement de votre serveur.</p></article>
              </div>
              <CodePanel title="Lister les projets transmis" language="bash" code={CURL_LIST} copied={copied === CURL_LIST} onCopy={copy} />
              <CodePanel title="Exemple Node.js" language="javascript" code={JS_FETCH} copied={copied === JS_FETCH} onCopy={copy} />
              <div className="api-doc-callout api-doc-callout--info"><Icon name="info" /><p><strong>Pas encore de bac à sable.</strong> La v1 utilise les clés de production. Les clés de test sont refusées tant qu’un environnement et des données de test dédiés ne sont pas configurés.</p></div>
            </section>

            <section id="authentification" className="api-doc-section">
    <SectionHeading eyebrow="02 · SÉCURITÉ" title="Authentification et gestion des clés">Une clé identifie une intégration. Une clé distincte par service facilite la révocation et l’audit.</SectionHeading>
              <div className="card card--pad api-doc-prose">
                <h3>En-tête requis</h3>
                <p>Ajoutez le secret à chaque requête protégée. Ne le transmettez jamais dans une URL, une application navigateur ou mobile, un dépôt Git ou les journaux d’application.</p>
                <div className="api-doc-inline-code"><code>Authorization: Bearer $XERA_PARTNER_API_KEY</code></div>
                <ul>
                  <li>Le secret contient 256 bits aléatoires et n’est affiché qu’à la création ou à la rotation.</li>
                  <li>XERA1 conserve son empreinte SHA-256, jamais le secret brut.</li>
                  <li>Chaque partenaire possède un identifiant permanent, un statut, des permissions maximales et un plafond de requêtes. Chaque clé ne peut dépasser ces règles.</li>
                  <li>La suspension d’une fiche coupe immédiatement l’usage de toutes ses clés. Les changements de permissions sont audités.</li>
                  <li>Après une rotation, remplacez le secret dans votre gestionnaire. L’ancienne clé cesse immédiatement de fonctionner.</li>
                </ul>
              </div>
              <div className="api-doc-callout api-doc-callout--warning"><Icon name="warning" /><p>Si une clé est exposée, révoquez-la dans l’administration puis créez-en une nouvelle. Ne demandez pas à XERA1 de vous renvoyer l’ancien secret : il n’est pas récupérable.</p></div>
            </section>

            <section id="permissions" className="api-doc-section">
              <SectionHeading eyebrow="03 · AUTORISATIONS" title="Permissions disponibles">Les permissions sont indépendantes. Une clé sans accès éditorial ne reçoit pas les notes ni les statuts de revue.</SectionHeading>
              <div className="stack">
                {SCOPES.map(([scope, title, description]) => (
                  <article key={scope} className="card card--pad api-doc-scope">
                    <Badge icon="verified_user">{scope}</Badge>
                    <div><h3>{title}</h3><p className="muted">{description}</p></div>
                  </article>
                ))}
              </div>
            </section>

            <section id="endpoints" className="api-doc-section">
              <SectionHeading eyebrow="04 · RÉFÉRENCE" title="Endpoints partenaires">Les chemins ci-dessous sont relatifs à la base URL. Les identifiants <code>{'{id}'}</code> sont des UUID.</SectionHeading>
              <div className="api-doc-table-wrap card">
                <table className="api-doc-table">
                  <thead><tr><th>Méthode</th><th>Chemin</th><th>Permission</th><th>Usage</th></tr></thead>
                  <tbody>{ENDPOINTS.map(([method, path, scope, summary]) => <tr key={`${method}${path}`}><td><Badge tone={method === 'GET' ? 'success' : method === 'PATCH' ? 'warning' : 'info'}>{method}</Badge></td><td><code>{path}</code></td><td>{scope === 'Public' ? <span className="muted">Aucune</span> : <code>{scope}</code>}</td><td>{summary}</td></tr>)}</tbody>
                </table>
              </div>

              <div className="api-doc-endpoints stack">
                <EndpointCard method="GET" path="/health" scope="Public" summary="Contrôle de vie du serveur. Renvoie ok, le nom de l’API et la version. Ce endpoint ne confirme pas l’état de la base de données." />
                <EndpointCard method="GET" path="/openapi.json" scope="Public" summary="Télécharge le contrat OpenAPI 3.1 utilisé par les outils d’intégration." />
                <EndpointCard method="GET" path="/projects" scope="projects:read" summary="Liste les projets explicitement transmis à l’intégration de la clé. Les détails éditoriaux ne sont pas inclus.">
                  <p><strong>Paramètres :</strong> <code>limit</code> (1–100, défaut 25) et <code>cursor</code> (curseur opaque). Pour filtrer par état éditorial, utilisez <code>/submissions</code>.</p>
                  <CodePanel title="Réponse simplifiée" language="json" code={PROJECT_RESPONSE} copied={copied === PROJECT_RESPONSE} onCopy={copy} />
                </EndpointCard>
                <EndpointCard method="GET" path="/submissions" scope="submissions:read" summary="Liste les projets transmis avec le statut éditorial, le message du créateur et les références de publication.">
                  <p><strong>Filtres :</strong> mêmes paramètres de pagination que <code>/projects</code>. Les états acceptés sont <code>submitted</code>, <code>under_review</code>, <code>approved</code>, <code>changes_requested</code>, <code>rejected</code> et <code>published</code>.</p>
                  <CodePanel title="Réponse simplifiée" language="json" code={SUBMISSION_RESPONSE} copied={copied === SUBMISSION_RESPONSE} onCopy={copy} />
                </EndpointCard>
                <EndpointCard method="GET" path="/submissions/{id}" scope="submissions:read" summary="Récupère l’état complet d’une soumission précise, y compris la note de revue actuelle et les données publiques du projet.">
                  <p><strong>Réponse :</strong> <code>data.submission</code>, <code>data.project</code> et <code>request_id</code>. Une soumission appartenant à une autre intégration renvoie <code>404</code>.</p>
                </EndpointCard>
                <EndpointCard method="GET" path="/submissions/{id}/events" scope="submissions:read" summary="Retourne le journal chronologique des événements de cette soumission.">
                  <p><strong>Paramètres :</strong> <code>limit</code> (1–100, défaut 50) et <code>cursor</code> (identifiant de l’événement précédent). Chaque événement fournit son acteur, l’état précédent et suivant, la note éventuelle et sa date.</p>
                  <CodePanel title="Réponse simplifiée" language="json" code={EVENT_RESPONSE} copied={copied === EVENT_RESPONSE} onCopy={copy} />
                </EndpointCard>
                <EndpointCard method="PATCH" path="/submissions/{id}" scope="submissions:review" summary="Enregistre une décision éditoriale et l’écrit dans le journal dans la même transaction.">
                  <p><strong>Corps :</strong> <code>status</code> est obligatoire. <code>review_note</code> (2 000 caractères maximum) et <code>external_reference</code> (255 caractères maximum) sont facultatifs.</p>
                  <CodePanel title="Passer à l’examen" language="bash" code={CURL_REVIEW} copied={copied === CURL_REVIEW} onCopy={copy} />
                  <p>Une transition non autorisée renvoie <code>409 INVALID_STATUS_TRANSITION</code>. Après un délai réseau, relisez l’état courant avant de réessayer : la v1 ne prend pas d’en-tête d’idempotence.</p>
                </EndpointCard>
              </div>

              <div className="api-doc-subheading"><h3>Routes du créateur dans XERA1</h3><p>Ces routes sont utilisées par l’application XERA1 avec la session du membre. Les clés API partenaires ne peuvent pas les appeler.</p></div>
              <div className="api-doc-table-wrap card">
                <table className="api-doc-table">
                  <thead><tr><th>Méthode</th><th>Chemin</th><th>Usage</th></tr></thead>
                  <tbody>
                    <tr><td><Badge tone="success">GET</Badge></td><td><code>/api/partner-submissions/{'{project_id}'}</code></td><td>Lire l’état FindInRDC du projet appartenant au membre.</td></tr>
                    <tr><td><Badge tone="warning">POST</Badge></td><td><code>/api/partner-submissions</code></td><td>Transmettre un projet personnel actif avec une note facultative.</td></tr>
                    <tr><td><Badge tone="warning">POST</Badge></td><td><code>/api/partner-submissions/{'{project_id}'}/withdraw</code></td><td>Retirer la demande avant sa publication.</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="api-doc-inline-code"><code>{'{ "project_id": "PROJECT_UUID", "note": "Message facultatif" }'}</code></div>
            </section>

            <section id="pagination" className="api-doc-section">
              <SectionHeading eyebrow="05 · LISTES" title="Pagination stable">Les listes utilisent une limite et un curseur. Le curseur opaque combine l’horodatage et l’identifiant pour ne pas sauter des soumissions créées au même instant.</SectionHeading>
              <div className="card card--pad api-doc-prose">
                <ol>
                  <li>Demandez une première page avec <code>?limit=25</code>.</li>
                  <li>Si <code>pagination.has_more</code> vaut <code>true</code>, reprenez <code>pagination.next_cursor</code>.</li>
                  <li>Ajoutez le curseur à la requête suivante. Il ne faut ni le décoder ni le fabriquer.</li>
                  <li>La pagination des événements est chronologique et utilise son propre curseur numérique.</li>
                </ol>
              </div>
              <CodePanel title="Page suivante" language="bash" code={CURL_NEXT_PAGE} copied={copied === CURL_NEXT_PAGE} onCopy={copy} />
            </section>

            <section id="workflow" className="api-doc-section">
              <SectionHeading eyebrow="06 · CYCLE ÉDITORIAL" title="États et transitions">L’état de progression XERA1 et l’état éditorial FindInRDC décrivent deux choses différentes. Une revue partenaire ne modifie jamais le parcours ou les preuves XERA1.</SectionHeading>
              <div className="api-doc-table-wrap card">
                <table className="api-doc-table">
                  <thead><tr><th>État actuel</th><th>Transitions FindInRDC autorisées</th><th>Suite possible</th></tr></thead>
                  <tbody>
                    <tr><td><code>submitted</code></td><td><code>under_review</code>, <code>approved</code>, <code>changes_requested</code>, <code>rejected</code></td><td>Examen, accord, demande de modifications ou refus.</td></tr>
                    <tr><td><code>under_review</code></td><td><code>approved</code>, <code>changes_requested</code>, <code>rejected</code></td><td>Décision de revue.</td></tr>
                    <tr><td><code>changes_requested</code></td><td><code>under_review</code>, <code>approved</code>, <code>rejected</code></td><td>Reprise de l’examen ou décision.</td></tr>
                    <tr><td><code>approved</code></td><td><code>published</code></td><td>Publication signalée par FindInRDC.</td></tr>
                    <tr><td><code>published</code></td><td>Aucune</td><td>État terminal.</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="api-doc-callout api-doc-callout--info"><Icon name="sync_alt" /><p>Après un refus, une demande de modifications ou un retrait, le créateur peut transmettre de nouveau son projet. Le nouveau cycle est ajouté au journal d’audit.</p></div>
              <div className="api-doc-grid api-doc-grid--two">
                <article className="card card--pad api-doc-info-card"><h3>Le créateur choisit</h3><p className="muted">Seul le propriétaire peut transmettre son projet. Il peut le retirer avant que FindInRDC ne le publie.</p></article>
                <article className="card card--pad api-doc-info-card"><h3>FindInRDC décide</h3><p className="muted">FindInRDC peut examiner, demander des changements, approuver, publier ou refuser. Chaque décision reste traçable.</p></article>
              </div>
            </section>

            <section id="erreurs" className="api-doc-section">
              <SectionHeading eyebrow="07 · EXPLOITATION" title="Erreurs, limites et reprise">Les réponses protégées comportent un identifiant de requête dans l’en-tête <code>X-Request-ID</code> et, lorsque disponible, dans le corps.</SectionHeading>
              <div className="api-doc-table-wrap card">
                <table className="api-doc-table">
                  <thead><tr><th>HTTP</th><th>Codes fréquents</th><th>Action conseillée</th></tr></thead>
                  <tbody>
                    <tr><td><Badge tone="failure">400</Badge></td><td><code>INVALID_STATUS</code>, <code>INVALID_CURSOR</code>, <code>INVALID_REVIEW</code></td><td>Corrigez les paramètres ou le corps de la requête.</td></tr>
                    <tr><td><Badge tone="failure">401</Badge></td><td><code>API_KEY_INVALID</code>, <code>API_KEY_EXPIRED</code></td><td>Vérifiez le secret, son expiration ou sa révocation.</td></tr>
                    <tr><td><Badge tone="warning">403</Badge></td><td><code>INSUFFICIENT_SCOPE</code>, <code>API_KEY_ENVIRONMENT</code></td><td>Vérifiez les permissions attribuées à cette clé.</td></tr>
                    <tr><td><Badge>404</Badge></td><td><code>SUBMISSION_NOT_FOUND</code></td><td>Vérifiez l’identifiant et l’intégration associée à la clé.</td></tr>
                    <tr><td><Badge tone="warning">409</Badge></td><td><code>INVALID_STATUS_TRANSITION</code></td><td>Relisez l’état et choisissez une transition permise.</td></tr>
                    <tr><td><Badge tone="warning">429</Badge></td><td><code>RATE_LIMIT_EXCEEDED</code></td><td>Attendez le délai indiqué par <code>Retry-After</code>.</td></tr>
                    <tr><td><Badge tone="failure">503</Badge></td><td><code>DATA_UNAVAILABLE</code>, <code>API_UNAVAILABLE</code></td><td>Réessayez avec un délai progressif et conservez le request ID.</td></tr>
                  </tbody>
                </table>
              </div>
              <CodePanel title="Format d’erreur" language="json" code={ERROR_RESPONSE} copied={copied === ERROR_RESPONSE} onCopy={copy} />
              <div className="api-doc-callout api-doc-callout--info"><Icon name="speed" /><p>La limite est fixe par minute et par clé. Réponses protégées : <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, <code>X-RateLimit-Reset</code> (horodatage Unix en secondes). En cas de limite, XERA1 renvoie aussi <code>Retry-After</code>.</p></div>
            </section>

            <section id="donnees" className="api-doc-section">
              <SectionHeading eyebrow="08 · DONNÉES" title="Périmètre et confidentialité">Une clé ne voit que les soumissions de son intégration. L’accord du créateur détermine quels projets sont transmis.</SectionHeading>
              <div className="card card--pad api-doc-prose">
                <h3>Données partagées</h3>
                <p>Le partenaire peut recevoir le titre, l’objectif, la description, le statut d’avancement, l’étape, les jalons, l’image de couverture et les informations publiques du créateur. L’écran de transmission informe le créateur des champs partagés.</p>
                <h3>Données exclues</h3>
                <p>L’API ne renvoie pas l’adresse e-mail, les messages privés, les informations de paiement ni l’identité des personnes qui soutiennent un projet.</p>
                <h3>Ce que la v1 ne fait pas</h3>
                <ul>
                  <li>Pas de webhook : le partenaire consulte les endpoints de lecture.</li>
                  <li>Pas d’endpoint pour encaisser ou suivre les dons liés à un projet.</li>
                  <li>Pas de bac à sable distinct pour l’instant.</li>
                  <li>Les codes de réduction partenaire concernent le paiement des abonnements XERA1 et ne passent pas par cette API.</li>
                </ul>
              </div>
              <div className="api-doc-callout api-doc-callout--warning"><Icon name="handshake" /><p>Avant d’émettre une clé de production à FindInRDC, les deux équipes doivent valider les champs échangés, les transitions éditoriales, le format des références externes et le futur parcours de dons.</p></div>
            </section>

            <footer className="api-doc-footer card card--pad">
              <div><Badge icon="api">XERA1 Partner API · v1</Badge><h2>Prêt à intégrer ?</h2><p className="muted">Récupérez le schéma OpenAPI ou gérez les clés dans l’administration XERA1.</p></div>
              <div className="row" style={{ flexWrap: 'wrap' }}><a className="btn btn--primary" href="/api/v1/openapi.json" target="_blank" rel="noreferrer"><Icon name="data_object" /> OpenAPI</a><Link className="btn btn--ghost" to="/admin"><Icon name="settings" /> Clés API</Link></div>
            </footer>
          </div>
        </div>
      </main>
    </>
  );
}
