/**
 * Identité de l'éditeur, affichée dans les CGU et la politique de confidentialité.
 *
 * L'article 52 du Code du numérique (RDC) impose d'afficher l'adresse, la forme
 * juridique et les numéros d'immatriculation. Un champ vide n'est pas affiché :
 * complétez-le dès que vous avez la valeur officielle, sans rien inventer.
 */
export const PUBLISHER = {
  name: 'XERA1',
  director: 'Gibril Mad',
  email: 'hello@xera1.xyz',
  phone: '+243 849 102 405',
  whatsapp: 'https://wa.me/243849102405',

  legalForm: '', // ex. « Sarl », « Établissement »
  address: '', // adresse complète du siège
  rccm: '', // numéro au Registre du commerce et du crédit mobilier
  nationalId: '', // numéro d'identification nationale (Id. Nat.)
  taxId: '', // numéro impôt (NIF)
  capital: '', // capital social
};

/** Lignes à afficher : [libellé, valeur, lien facultatif]. Les champs vides sont ignorés. */
export function publisherRows(publisher = PUBLISHER) {
  return [
    ['Nom', publisher.name],
    ['Fondation et direction', publisher.director],
    ['Forme juridique', publisher.legalForm],
    ['Capital social', publisher.capital],
    ['Adresse', publisher.address],
    ['RCCM', publisher.rccm],
    ['Identification nationale', publisher.nationalId],
    ['Numéro impôt', publisher.taxId],
    ['E-mail', publisher.email, `mailto:${publisher.email}`],
    ['Téléphone et WhatsApp', publisher.phone, publisher.whatsapp],
  ].filter(([, value]) => String(value || '').trim());
}
