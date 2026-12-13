const presence = new Presence({
  clientId: '1581693270692593776',
})

const logo = 'https://xera1.xyz/icons/logo-512x512.png'
let currentPage = ''
let pageStartedAt = Date.now()

function getPageActivity(pathname: string): { details: string, state: string } | null {
  if (pathname === '/' || pathname === '/index.html') {
    return { details: 'Parcourt XERA1', state: 'Découvre les projets' }
  }
  if (pathname === '/explorer') {
    return { details: 'Explore XERA1', state: 'Découvre des projets publics' }
  }
  if (/^\/arc\/[^/]+\/?$/.test(pathname) || /^\/share\/[^/]+\/?$/.test(pathname)) {
    return { details: 'Consulte un projet', state: 'Sur XERA1' }
  }
  if (/^\/(u|profile)\/[^/]+\/?$/.test(pathname)) {
    return { details: 'Découvre la communauté', state: 'Sur XERA1' }
  }
  if (/^\/page\/[^/]+\/?$/.test(pathname) || /^\/pagepro(?:\/[^/]+)?\/?$/.test(pathname)) {
    return { details: 'Visite une page professionnelle', state: 'Sur XERA1' }
  }
  if (pathname === '/fata') {
    return { details: 'Suit le Challenge Fata', state: 'Sur XERA1' }
  }
  if (/^\/live\/[^/]+\/?$/.test(pathname) || pathname === '/stream') {
    return { details: 'Suit un direct', state: 'Sur XERA1' }
  }
  if (pathname === '/talents') {
    return { details: 'Découvre les builders', state: 'Sur XERA1' }
  }
  if (pathname === '/cgu' || pathname === '/privacy' || pathname === '/cgu.html' || pathname === '/privacy.html') {
    return { details: 'Consulte les informations de XERA1', state: 'Sur XERA1' }
  }
  return null
}

function isPrivatePage(pathname: string): boolean {
  return /^\/(connexion|login|signup|reset-password|messages|notifications|reglages|settings|espace-createur|creator-dashboard|admin|badges-admin|statistiques|analytics|abonnements|premium-plans|subscription-plans|creer|pages\/nouvelle|partenaires)(\/|$)/i.test(pathname)
    || pathname === '/profile'
    || pathname === '/live/nouveau'
    || /^\/(login|messages|profile|profile-personal|creator-dashboard|admin)\.html$/i.test(pathname)
}

presence.on('UpdateData', async () => {
  const currentUrl = new URL(document.location.href)
  const { hostname, pathname } = currentUrl
  const supportedHost = hostname === 'xera1.xyz'
    || hostname === 'www.xera1.xyz'
    || hostname === 'localhost'
    || hostname === '127.0.0.1'

  const sensitiveAuthQuery = ['code', 'access_token', 'refresh_token', 'token_hash']
    .some((key) => currentUrl.searchParams.has(key))
    || /access_token|refresh_token|type=recovery/i.test(document.location.hash)

  if (!supportedHost || isPrivatePage(pathname) || sensitiveAuthQuery) {
    currentPage = ''
    presence.clearActivity()
    return
  }

  const activity = getPageActivity(pathname)
  if (!activity) {
    currentPage = ''
    presence.clearActivity()
    return
  }

  const pageKey = `${hostname}${pathname}`
  if (pageKey !== currentPage) {
    currentPage = pageKey
    pageStartedAt = Date.now()
  }

  const data: PresenceData = {
    largeImageKey: logo,
    largeImageText: 'XERA1 — Proof of Building',
    details: activity.details,
    state: activity.state,
    startTimestamp: pageStartedAt,
  }

  // Expose only generic playback status. Do not read titles, account names,
  // project names, search terms, or any other page-specific user data.
  const activeVideo = [...document.querySelectorAll('video')]
    .find((video) => !video.paused && !video.ended && video.readyState >= 2 && video.getClientRects().length > 0)

  if (activeVideo) {
    data.type = ActivityType.Watching
    data.details = 'Regarde une vidéo'
    data.state = 'Sur XERA1'
    if (Number.isFinite(activeVideo.duration) && activeVideo.duration > 0) {
      data.startTimestamp = Date.now() - activeVideo.currentTime * 1000
      data.endTimestamp = Date.now() + (activeVideo.duration - activeVideo.currentTime) * 1000
    }
  }

  presence.setActivity(data)
})
