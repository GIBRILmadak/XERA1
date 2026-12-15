const fs = require("node:fs");
const path = require("node:path");

/*
 * Page HTML de l'application React, dans laquelle api/home.js et api/profile.js
 * placent leurs balises pour les moteurs de recherche.
 * Sur Vercel elle s'appelle app.html : un index.html publié répondrait à « / »
 * avant api/home.js.
 */
// Chemins écrits en entier : sinon Vercel embarque tout client/dist dans la fonction.
const shellFiles = () => [
    path.join(process.cwd(), "client/dist/app.html"),
    path.join(process.cwd(), "client/dist/index.html"),
];

function reactShellPath() {
    return shellFiles().find((file) => fs.existsSync(file));
}

/** Contenu de la page, ou null si l'application n'est pas construite. */
function readReactShell() {
    const file = reactShellPath();
    return file ? fs.readFileSync(file, "utf8") : null;
}

module.exports = { readReactShell, reactShellPath };
