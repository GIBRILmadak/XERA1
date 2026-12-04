import { useState } from 'react';
import Icon from './Icon';
import { Sheet } from './ui';

function signatureLabel(status) {
  if (status === 'valid') return 'Manifeste C2PA validé';
  if (status === 'invalid') return 'Échec de validation C2PA';
  return 'C2PA détecté · validation indéterminée';
}

export default function C2PABadge({ value }) {
  const [open, setOpen] = useState(false);
  if (!value?.hasC2PA && !value?.provenance && !value?.source) return null;

  const status = value.validation?.status || 'unknown';
  const validationItems = [
    ...(value.validation?.failures || []).map((item) => ({ ...item, kind: 'failure' })),
    ...(value.validation?.informational || []).map((item) => ({ ...item, kind: 'information' })),
  ];

  return (
    <>
      <button
        type="button"
        className={`c2pa-chip is-${status}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        aria-label="Afficher les détails des Content Credentials C2PA"
      >
        <Icon name={status === 'valid' ? 'verified_user' : 'policy'} size={15} />
        {status === 'valid' ? 'C2PA validé' : status === 'invalid' ? 'C2PA en échec' : 'C2PA détecté'}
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
          {value.isAI && <p className="c2pa-ai">Le manifeste indique une origine liée à l’IA.</p>}
          {value.provenance?.tool && <p><strong>Outil :</strong> {value.provenance.tool}</p>}
          {value.provenance?.issuer && <p><strong>Émetteur :</strong> {value.provenance.issuer}</p>}
          {value.provenance?.createdAt && <p><strong>Date déclarée :</strong> {value.provenance.createdAt}</p>}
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
          {status === 'unknown' && (
            <p className="c2pa-note">Le manifeste existe, mais aucun résultat explicite de validation de signature n’est disponible.</p>
          )}
        </div>
      </Sheet>
    </>
  );
}
