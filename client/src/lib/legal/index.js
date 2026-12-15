import cgu from './cgu.js';
import utilisation from './utilisation.js';
import confidentialite from './confidentialite.js';
import cguEn from './en/cgu.js';
import utilisationEn from './en/utilisation.js';
import confidentialiteEn from './en/confidentialite.js';

/** Les trois textes acceptés à l'inscription, dans l'ordre d'affichage. La version française fait foi. */
export const LEGAL_DOCS = [cgu, utilisation, confidentialite];
export const LEGAL_DOCS_EN = [cguEn, utilisationEn, confidentialiteEn];
