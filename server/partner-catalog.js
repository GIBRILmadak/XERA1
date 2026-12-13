const API_SCOPE_CATALOG = Object.freeze([
    {
        scope: "projects:read",
        label: "Lire les informations principales des projets",
        description: "Titre, objectif, description et provenance XERA1 des projets explicitement partagés.",
    },
    {
        scope: "progress:read",
        label: "Lire la progression des projets",
        description: "Statut d’avancement XERA1, étape, jalons et date de mise à jour.",
    },
    {
        scope: "media:read",
        label: "Lire les médias publics des projets",
        description: "Image de couverture publique du projet.",
    },
    {
        scope: "profiles:read",
        label: "Lire le profil public du créateur",
        description: "Nom public, avatar et lien vers le profil public XERA1.",
    },
    {
        scope: "submissions:read",
        label: "Lire les soumissions et leurs décisions",
        description: "Statuts éditoriaux et messages explicitement partagés par le créateur.",
    },
    {
        scope: "submissions:events:read",
        label: "Lire l’historique éditorial",
        description: "Journal paginé des changements de statut et de leurs dates.",
    },
    {
        scope: "submissions:review",
        label: "Enregistrer les décisions éditoriales",
        description: "Faire avancer une soumission dans les transitions autorisées.",
    },
]);

const SHARE_FIELD_CATALOG = Object.freeze([
    {
        field: "project_core",
        label: "Informations principales du projet",
        description: "Titre, objectif et description. Nécessaire pour transmettre un projet.",
        scope: "projects:read",
        required: true,
    },
    {
        field: "project_progress",
        label: "Progression et jalons XERA1",
        description: "Avancement, étape, jalons et date de mise à jour.",
        scope: "progress:read",
        required: false,
    },
    {
        field: "project_media",
        label: "Image de couverture",
        description: "Image publique utilisée comme couverture du projet.",
        scope: "media:read",
        required: false,
    },
    {
        field: "creator_profile",
        label: "Profil public du créateur",
        description: "Nom public, avatar et lien vers le profil XERA1.",
        scope: "profiles:read",
        required: false,
    },
    {
        field: "creator_message",
        label: "Message écrit pour ce partenaire",
        description: "Message facultatif que le créateur peut rédiger lors du partage.",
        scope: "submissions:read",
        required: false,
    },
]);

const SHARE_FIELD_NAMES = Object.freeze(SHARE_FIELD_CATALOG.map(({ field }) => field));
const API_SCOPE_NAMES = Object.freeze(API_SCOPE_CATALOG.map(({ scope }) => scope));

module.exports = {
    API_SCOPE_CATALOG,
    API_SCOPE_NAMES,
    SHARE_FIELD_CATALOG,
    SHARE_FIELD_NAMES,
};
