import { useState } from 'react';
import Icon from './Icon';
import { Sheet } from './ui';
import { normalizeC2PAInspectionResult } from '../services/c2pa';

function signatureLabel(status) {
  if (status === 'valid') return 'Manifeste C2PA validé';
  if (status === 'invalid') return 'Échec de validation C2PA';
  return 'C2PA détecté · validation indéterminée';
}

export default function C2PABadge({ value, isAI = false }) {
  const [open, setOpen] = useState(false);
  const details = normalizeC2PAInspectionResult(value);
  if (!details?.hasC2PA && !details?.provenance && !details?.source) return null;

  const status = details.validation?.status || 'unknown';
  const aiDetected = details.isAI || isAI;
  const validationItems = [
    ...(details.validation?.failures || []).map((item) => ({ ...item, kind: 'failure' })),
    ...(details.validation?.informational || []).map((item) => ({ ...item, kind: 'information' })),
    ...(details.validation?.successes || []).map((item) => ({ ...item, kind: 'success' })),
  ];
  let rawManifest = '';
  try {
    rawManifest = JSON.stringify(details.raw || value, null, 2);
  } catch {
    rawManifest = '';
  }
  const badgeLabel = aiDetected ? 'IA' : 'C2PA';

  return (
    <>
      <button
        type="button"
        className={`c2pa-chip is-${status}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        title="Afficher les informations C2PA du média"
        aria-label={`Afficher les informations C2PA du média${aiDetected ? ' généré par IA' : ''}`}
      >
        <Icon name={status === 'valid' ? 'verified_user' : 'policy'} size={15} />
        {badgeLabel}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Content Credentials C2PA">
        <div className="c2pa-details">
          <p className={`c2pa-signature is-${status}`}>
            <Icon name={status === 'valid' ? 'verified_user' : status === 'invalid' ? 'gpp_bad' : 'policy'} size={18} />
            {signatureLabel(status)}
          </p>
          <p className="c2pa-note">
            La validation contrôle le manifeste et ses empreintes. Elle ne certifie pas à elle seule l’identité réelle de l’émetteur ni la véracité du contenu.
          </p>
          {aiDetected && <p className="c2pa-ai">Une origine liée à l’IA a été détectée pour ce média.</p>}
          {details.provenance?.tool && <p><strong>Outil :</strong> {details.provenance.tool}</p>}
          {details.provenance?.issuer && <p><strong>Émetteur :</strong> {details.provenance.issuer}</p>}
          {details.provenance?.createdAt && <p><strong>Date déclarée :</strong> {details.provenance.createdAt}</p>}
          {details.provenance?.model && <p><strong>Version du modèle :</strong> {details.provenance.model}</p>}
          {details.source?.vendor && <p><strong>Éditeur :</strong> {details.source.vendor}</p>}
          {details.source?.format && <p><strong>Format :</strong> {details.source.format}</p>}
          {details.source?.manifestId && <p><strong>Identifiant du manifeste :</strong> {details.source.manifestId}</p>}
          {Array.isArray(details.provenance?.actionHistory) && details.provenance.actionHistory.length > 0 && (
            <section className="c2pa-history">
              <h4>Actions du manifeste</h4>
              <ul className="c2pa-validation-list">
                {details.provenance.actionHistory.map((action, index) => (
                  <li key={`${action.action || 'action'}-${index}`}>
                    <strong>{action.action || 'Action'}</strong>
                    {action.digitalSourceType && <span>Source : {action.digitalSourceType}</span>}
                    {action.when && <span>Date : {action.when}</span>}
                    {action.description && <span>{action.description}</span>}
                    {action.softwareAgent && <span>Outil : {typeof action.softwareAgent === 'string' ? action.softwareAgent : JSON.stringify(action.softwareAgent)}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {validationItems.length > 0 && (
            <ul className="c2pa-validation-list">
              {validationItems.map((item, index) => (
                <li className={`is-${item.kind}`} key={`${item.code}-${index}`}>
                  <strong>{item.code}</strong>
                  {item.explanation && <span>{item.explanation}</span>}
                </li>
              ))}
            </ul>
          )}
          {rawManifest && (
            <details className="c2pa-manifest">
              <summary>Afficher le rapport C2PA complet</summary>
              <pre>{rawManifest}</pre>
            </details>
          )}
          {status === 'unknown' && (
            <p className="c2pa-note">Le manifeste existe, mais aucun résultat explicite de validation de signature n’est disponible.</p>
          )}
        </div>
      </Sheet>
    </>
  );
}
