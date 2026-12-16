let locks = 0;
let previous = '';

/**
 * Bloque le défilement de la page tant qu'une fenêtre est ouverte. Renvoie la fonction qui le rend.
 * Les fenêtres peuvent se chevaucher : seule la dernière fermée libère la page.
 * Le blocage est posé sur <html> : sur <body>, le menu et les barres collantes partiraient avec la page.
 */
export function lockScroll(root = document.documentElement) {
  if (locks === 0) {
    previous = root.style.overflow;
    root.style.overflow = 'hidden';
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks -= 1;
    if (locks === 0) root.style.overflow = previous;
  };
}
