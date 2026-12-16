/** Partager un lien ou une image : menu du téléphone, sinon copie ou téléchargement. */

/** Renvoie 'shared', 'copied' ou 'cancelled'. */
export async function shareLink({ url, text }) {
  if (navigator.share) {
    try {
      await navigator.share({ text, url });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  await navigator.clipboard.writeText(url);
  return 'copied';
}

/** Renvoie 'shared', 'saved' ou 'cancelled'. `link` accompagne l'image. */
export async function shareImage({ file, url, link }) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: link });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  anchor.click();
  await navigator.clipboard?.writeText(link).catch(() => {});
  return 'saved';
}

export const whatsappUrl = (text, url) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
