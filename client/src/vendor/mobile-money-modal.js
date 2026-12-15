import { lang as appLang, translateElement } from '../lib/i18n.js';

/**
 * client/src/vendor/mobile-money-modal.js
 *
 * Modale de paiement unifiée XERA1 (Mobile Money & Carte bancaire via MaishaPay).
 * Design épuré aligné sur les jetons visuels XERA1 (--bg, --surface, --border, --text, --accent, --violet).
 * Logos opérateurs et réseaux cartes embarqués en SVG inline pour un rendu garanti sans erreur réseau.
 */

(function (window) {
  "use strict";

  let activeModalEl = null;
  let pollIntervalId = null;
  let countdownIntervalId = null;

  // ─── Icônes UI & Logos officiels embarqués (SVG inline) ───────────────────
  const SVG = {
    close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    lock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
    shield: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><polyline points="9 12 11 14 15 10"></polyline></svg>',
    phone: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>',
    card: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"></rect><line x1="1" y1="10" x2="23" y2="10"></line></svg>',
    arrowRight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>',
    spinner: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" class="xera-mm-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>',
    successRing: '<svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="#10b981" stroke-linecap="round" stroke-linejoin="round"><circle cx="28" cy="28" r="25" stroke="rgba(16, 185, 129, 0.22)" stroke-width="1.5"></circle><polyline class="xera-mm-check-path" points="18 28 25 35 38 21" stroke-width="2.5"></polyline></svg>',
    failedRing: '<svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="#ef4444" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="28" cy="28" r="25" stroke="rgba(239, 68, 68, 0.22)"></circle><line x1="20" y1="20" x2="36" y2="36"></line><line x1="36" y1="20" x2="20" y2="36"></line></svg>',
    timeoutRing: '<svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="#eab308" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="28" cy="28" r="25" stroke="rgba(234, 179, 8, 0.22)"></circle><polyline points="28 16 28 28 35 32"></polyline></svg>',
  };

  const BRAND_LOGOS = {
    airtel_money: '<svg viewBox="0 0 24 24" fill="#e40000" aria-hidden="true"><path d="M7.137 23.862c.79 0 1.708-.19 2.751-.554 1.55-.538 2.784-1.281 3.986-2.009l.316-.205a30 30 0 0 0 3.764-2.72 16.57 16.57 0 0 0 5.457-7.529c.395-1.138.949-3.384.268-5.487a7.12 7.12 0 0 0-2.862-3.749c-.158-.126-1.898-1.47-5.203-1.47-3.005 0-6.31 1.107-9.806 3.32l-.11.08-.317.205a20 20 0 0 0-2.309 1.693C1.585 6.813-.091 9.106.004 11.067c.031.79.427 1.534 1.075 2.008a3.47 3.47 0 0 0 2.214.68c1.803 0 3.765-.948 5.109-1.74l.253-.157.696-.443.237-.158c1.898-1.234 3.875-2.515 6.105-3.258a5.3 5.3 0 0 1 1.55-.285 3 3 0 0 1 .664.08 2.11 2.11 0 0 1 1.47 1.106c.523 1.012.396 2.61-.316 4.08a17.9 17.9 0 0 1-4.887 5.836 19.5 19.5 0 0 1-3.194 2.215l-.095.031a9.6 9.6 0 0 1-1.471.696l-.08.032-.41.158c-2.23.57-.87-1.329-.87-1.329.474-.537.98-1.028 1.518-1.502.316-.269.633-.554.933-.854l.064-.063c.395-.38.933-.902.901-1.645-.047-.98-1.075-1.582-2.056-1.613h-.063c-.95 0-1.819.522-2.404.98a7.3 7.3 0 0 0-1.598 1.74c-.6.901-1.85 3.226-.632 5.077.49.743 1.313 1.123 2.42 1.123"/></svg>',
    orange_money: '<svg xml:space="preserve" style="fill-rule:evenodd;clip-rule:evenodd;stroke-linejoin:round;stroke-miterlimit:2" viewBox="0 0 431 115" aria-hidden="true"><path d="M90.154 11.052H24.335c-3.542 0-6.94 1.413-9.445 3.929a13.44 13.44 0 0 0-3.913 9.484c0 3.558 1.408 6.969 3.913 9.485a13.33 13.33 0 0 0 9.445 3.929h33.596L3.886 92.097a13.44 13.44 0 0 0-3.914 9.486c0 3.558 1.408 6.97 3.914 9.486a13.33 13.33 0 0 0 9.447 3.929c3.543 0 6.941-1.413 9.447-3.929l53.994-54.225v33.683c0 3.558 1.408 6.97 3.913 9.485a13.33 13.33 0 0 0 9.445 3.929c3.543 0 6.941-1.413 9.446-3.929a13.44 13.44 0 0 0 3.912-9.485V24.465c0-3.553-1.404-6.962-3.904-9.477a13.34 13.34 0 0 0-9.432-3.936" style="fill:#111111;fill-rule:nonzero" transform="translate(.028 -.086)"/><path d="M130.236 103.948h65.79c3.542 0 6.94-1.413 9.445-3.929a13.44 13.44 0 0 0 3.913-9.484c0-3.558-1.408-6.969-3.913-9.485a13.33 13.33 0 0 0-9.445-3.929h-33.545l53.994-54.218a13.44 13.44 0 0 0 3.833-9.459 13.44 13.44 0 0 0-3.91-9.428 13.33 13.33 0 0 0-9.387-3.93 13.33 13.33 0 0 0-9.422 3.845l-53.995 54.225V24.465c0-3.557-1.407-6.969-3.913-9.484a13.33 13.33 0 0 0-9.445-3.929 13.33 13.33 0 0 0-9.446 3.929 13.44 13.44 0 0 0-3.912 9.484v66.062a13.5 13.5 0 0 0 1.014 5.136 13.4 13.4 0 0 0 2.896 4.354 13.34 13.34 0 0 0 9.448 3.931" style="fill:#ff7900;fill-rule:nonzero" transform="translate(.028 -.086)"/><path d="M266.482 11.096c12.212 0 19.391 9.152 19.391 20.916 0 11.426-7.179 20.578-19.391 20.578s-19.39-9.152-19.39-20.578c0-11.764 7.186-20.916 19.39-20.916m0 34.168c7.793 0 10.722-6.652 10.722-13.252 0-6.938-2.922-13.59-10.722-13.59s-10.714 6.652-10.714 13.59c0 6.6 2.929 13.266 10.714 13.266zm23.072-22.295h7.457v5.324h.117a10.1 10.1 0 0 1 3.657-4.399 10.05 10.05 0 0 1 5.45-1.702 5.7 5.7 0 0 1 1.716.278v7.334a14 14 0 0 0-2.819-.278c-5.74 0-7.734 4.158-7.734 9.211v12.922h-7.844zm19.77 8.815c.446-7.377 7.019-9.592 13.424-9.592 5.69 0 12.54 1.276 12.54 8.155v14.931c0 2.611.278 5.215.994 6.381h-7.954a12 12 0 0 1-.555-2.772c-2.483 2.603-6.128 3.549-9.611 3.549-5.412 0-9.721-2.721-9.721-8.595 0-6.49 4.864-8.067 9.721-8.713 4.856-.645 9.268-.564 9.268-3.784 0-3.388-2.323-3.887-5.113-3.887-2.98 0-4.915 1.225-5.192 4.327zm18.12 5.823c-1.329 1.166-4.09 1.225-6.522 1.665s-4.637 1.335-4.637 4.217 2.264 3.667 4.805 3.667c6.135 0 6.354-4.877 6.354-6.601zm12.438-14.638h7.457v3.975h.168a10.24 10.24 0 0 1 3.765-3.528 10.2 10.2 0 0 1 4.999-1.239c8.341 0 10.437 4.716 10.437 11.815v17.637h-7.873V35.451c0-4.716-1.381-7.048-5.025-7.048-4.251 0-6.076 2.384-6.076 8.207v15.034h-7.844zm58.392 26.842c0 4.715-1.658 12.702-14.804 12.702-5.631 0-12.205-2.663-12.592-9.204h7.786c.73 2.933 3.097 3.938 5.843 3.938 4.382 0 6.354-2.999 6.295-7.099v-3.77h-.109c-1.709 2.993-5.113 4.437-8.56 4.437-8.567 0-12.211-6.549-12.211-14.425 0-7.429 4.258-14.198 12.262-14.198 3.761 0 6.632 1.276 8.509 4.605h.109v-3.828h7.472zm-7.457-12.864c0-4.664-1.6-8.8-6.683-8.8-4.382 0-6.354 3.887-6.354 8.155 0 4.107 1.548 8.595 6.354 8.595 4.448-.022 6.654-3.85 6.654-7.95zm18.536 2.274c.219 4.994 2.651 7.267 7.019 7.267 3.148 0 5.689-1.943 6.186-3.718h6.902c-2.191 6.769-6.902 9.651-13.366 9.651-9.005 0-14.607-6.211-14.607-15.085 0-8.602 5.909-15.144 14.607-15.144 9.721 0 14.417 8.206 13.877 17.029zm12.759-4.995c-.73-3.989-2.432-6.101-6.237-6.101-4.974 0-6.412 3.887-6.522 6.101zm-175.02 30.12h12.204l9.224 27.23h.11l8.764-27.23h12.211v39.602h-8.121V75.875h-.11l-9.699 28.073h-6.683l-9.662-27.787h-.11v27.787h-8.128zm60.692 10.143c9.005 0 14.804 5.991 14.804 15.144 0 9.152-5.799 15.085-14.804 15.085-9.006 0-14.753-5.991-14.753-15.085s5.806-15.144 14.753-15.144m0 24.296c5.353 0 6.96-4.605 6.96-9.152s-1.607-9.211-6.96-9.211c-5.354 0-6.91 4.605-6.91 9.211s1.607 9.182 6.91 9.182zm18.185-23.519h7.457v3.99h.168a10.2 10.2 0 0 1 3.749-3.52 10.2 10.2 0 0 1 4.979-1.247c8.34 0 10.436 4.715 10.436 11.814v17.645h-7.844V87.741c0-4.709-1.38-7.041-5.024-7.041-4.251 0-6.077 2.384-6.077 8.207v15.041h-7.844zm37.635 16.251c.219 4.995 2.651 7.268 7.011 7.268 3.156 0 5.69-1.943 6.194-3.718h6.902c-2.191 6.769-6.902 9.651-13.366 9.651-9.005 0-14.607-6.211-14.607-15.085 0-8.603 5.909-15.144 14.607-15.144 9.721 0 14.417 8.206 13.877 17.028zm12.759-4.994c-.73-3.989-2.432-6.101-6.244-6.101-4.967 0-6.405 3.886-6.515 6.101z" style="fill:#111111;fill-rule:nonzero" transform="translate(.028 -.086)"/><path d="M400.917 107.549c-1.709 4.598-4.382 6.483-9.83 6.483-1.6 0-3.206-.11-4.806-.271v-6.491q2.286.263 4.587.279c2.702-.279 3.586-3.109 2.702-5.383l-10.049-26.9h8.391l6.464 19.632h.109l6.245-19.632h8.15z" style="fill:#111111;fill-rule:nonzero" transform="translate(.028 -.086)"/></svg>',
    mpesa: '<svg viewBox="0 0 512 273" aria-hidden="true"><path fill="#39b54a" stroke="#39b54a" stroke-width="2" d="M361 184c-6.68-1.88-14.8-5.54-19.9-8.94-1.52-1.02-1.18-2.66 1.73-8.42l3.62-7.15 9.09 4.74c15.9 8.33 29 7.71 29-1.4 0-4.39-3.64-6.71-16.4-10.4-17.5-5.12-25.4-13.2-24.1-24.4 1.71-14 12.7-21.4 31.2-21.3 10.9.114 26.2 4.19 28.2 7.54.754 1.22-4.68 15.5-5.89 15.5-.323 0-2.95-1.18-5.82-2.62-13.7-6.88-27.1-6.75-27.1.259 0 4.67 3.4 7.15 14.8 10.8 14.8 4.79 20 8.11 23.4 15.1 3.36 6.94 2.86 14-1.48 21.2-5.65 9.29-25.2 13.9-40.6 9.62zM10 145.9v-38.8h21.2l11.3 22.6c6.22 12.4 11.6 22.6 12 22.6s5.77-10.2 12-22.6l11.3-22.6H99v77.6H82.1v-24c0-13.2-.486-24-1.08-24s-5.3 8.88-10.5 19.7l-9.38 19.7h-13.1l-20.3-41.6-.77 50.1h-16.9zm188-.203v-38.9l21.7.73c18.6.626 22.7 1.18 28.2 3.85 9.45 4.57 12.7 9.93 13.3 21.9.942 19.9-8.5 28.6-32.1 30l-12.7.725v20.7h-18.3zm41.7-.948c3.02-2.59 3.79-4.5 3.79-9.29 0-9.26-3.54-11.9-16.6-12.6l-10.6-.533v25.7h9.79c8.21 0 10.4-.53 13.6-3.27zm31.6 1.15v-38.8h59.2v15.5h-40.9v15.5h38.1v15.5h-38.1v15.5h42.3v15.5h-60.6zm142 30.7c1.93-4.5 9.38-21.9 16.5-38.5l13-30.3 19.7-.805 15.1 36.4c8.32 20 15.5 37.5 16.1 38.9.83 2.31.014 2.5-9.31 2.12l-10.2-.417-4.68-12.7h-34.8l-4.95 12.7-20 .828zm49.6-21.9c-6.36-17.3-10.1-26.4-10.8-26.4-.478.007-3.09 5.84-5.81 13-2.71 7.12-5.15 13.5-5.4 14.1-.258.625 4.72 1.14 11.1 1.14 8.64 0 11.4-.443 10.9-1.76z"/><path fill="#d8e3d2" fill-rule="evenodd" d="M172 80.6v9.36c-15.2.052-30.2.016-45.3.016-12.9 0-14.4 6.09-14.4 15.7v131c0 7.81 6.44 14.1 14.4 14.1h43.1c7.99 0 14.4-6.29 14.4-14.1v-157c0-1.97-1.59-5.95-5.39-5.77-4.27.237-6.78 3.37-6.91 5.77zm-37.1 27.1h27.6c11.6 0 13.2 7.25 13.2 15.1v46.7c0 5.8-5.03 14.9-13.2 14.9h-27.6c-9.97 0-15.2-8.6-15.2-14.9v-46.7c0-7.81 4.13-15.1 15.2-15.1"/><path fill="#9d4c44" fill-rule="evenodd" d="M104 155c9.07-.942 17.2-5.6 26.4-17.6 10.4 15.8 24.7 15.2 39.2 16.8-15.6.163-13.6 5.52-34.8 4.03-6.77-.473-17.9-.936-30.7-3.19z"/><path fill="#ed1c24" fill-rule="evenodd" d="m161 122 33.8 16.4c-24.1 26.9-58.5 25.1-90.2 16.8 17.5-.073 33 6.4 56.3-33.1z"/></svg>',
    mtn: '<svg viewBox="0 0 1280 640" fill="#111111" aria-hidden="true"><path d="M640 0C286.5 0 0 143.3 0 320s286.5 320 640 320 640-143.3 640-320S993.5 0 640 0m0 589.5C314.4 589.5 50.5 468.8 50.5 320S314.4 50.5 640 50.5s589.5 120.7 589.5 269.5S965.6 589.5 640 589.5m-80.7-325.6v-50.5h180.5v50.5h-65v162.8h-50.5V263.9zm398.5-50.6v213.3h-50.5l-91.6-127v127h-50.5V213.3h50.5l91.6 127v-127zM320.7 426.7V213.3h50.5l56.1 86.3 56.1-86.3H534v213.3h-50.5V306l-38.3 58.9h-35.6L371.2 306v120.7z"/></svg>',
    VISA: '<svg viewBox="0 0 70 48" fill="none" aria-hidden="true"><rect width="70" height="48" rx="6" fill="#ffffff"/><path fill-rule="evenodd" clip-rule="evenodd" d="M21.25 32.52H17.01l-3.18-12.13c-.15-.56-.47-1.05-.94-1.28-1.18-.59-2.48-1.05-3.89-1.29v-.47h6.83c.94 0 1.65.7 1.77 1.52l1.65 8.75 4.24-10.27h4.12l-6.36 15.17Zm8.72 0h-4.01l3.3-15.17h4.01l-3.3 15.17Zm8.48-10.97c.12-.81.82-1.28 1.65-1.28 1.3-.12 2.71.12 3.89.7l.7-3.27c-1.17-.47-2.47-.7-3.65-.7-3.88 0-6.71 2.1-6.71 5.02 0 2.21 2 3.38 3.42 4.08 1.53.7 2.12 1.17 2 1.87 0 1.05-1.18 1.51-2.36 1.51-1.41 0-2.83-.35-4.12-.93l-.7 3.27c1.41.58 2.94.82 4.35.82 4.36.11 7.07-1.99 7.07-5.14 0-3.97-5.54-4.2-5.54-5.95Zm19.55 10.97L54.82 17.35h-3.42c-.7 0-1.41.47-1.65 1.17l-5.88 14h4.12l.82-2.22h5.07l.47 2.22H58Zm-6.01-11.09 1.18 5.72h-3.3l2.12-5.72Z" fill="#172B85"/></svg>',
    MASTERCARD: '<svg viewBox="0 0 58 40" fill="none" aria-hidden="true"><rect width="58" height="40" rx="5" fill="#ffffff"/><path d="M34.31 28.98H23.96V10.51h10.35v18.47Z" fill="#FF5F00"/><path d="M24.62 19.74c0-3.74 1.77-7.08 4.52-9.23a11.82 11.82 0 0 0-7.31-2.51c-6.53 0-11.83 5.26-11.83 11.74 0 6.49 5.3 11.75 11.83 11.75 2.76 0 5.3-.94 7.31-2.51-2.75-2.16-4.52-5.49-4.52-9.24Z" fill="#EB001B"/><path d="M48.27 19.74c0 6.49-5.3 11.75-11.83 11.75-2.76 0-5.3-.94-7.31-2.51 2.75-2.16 4.52-5.49 4.52-9.24 0-3.74-1.77-7.08-4.52-9.23a11.82 11.82 0 0 1 7.31-2.51c6.53 0 11.83 5.26 11.83 11.74Z" fill="#F79E1B"/></svg>',
  };

  const OPERATORS = [
    { id: "airtel_money", label: "Airtel Money",   wellBg: "#ffffff", logoSvg: BRAND_LOGOS.airtel_money },
    { id: "orange_money", label: "Orange Money",   wellBg: "#ffffff", logoSvg: BRAND_LOGOS.orange_money },
    { id: "mpesa",        label: "Vodacom M-Pesa", wellBg: "#ffffff", logoSvg: BRAND_LOGOS.mpesa },
    { id: "mtn",          label: "MTN MoMo",       wellBg: "#ffcc00", logoSvg: BRAND_LOGOS.mtn },
  ];

  const CARD_BRANDS = [
    { id: "VISA",       label: "Visa",       logoSvg: BRAND_LOGOS.VISA },
    { id: "MASTERCARD", label: "Mastercard", logoSvg: BRAND_LOGOS.MASTERCARD },
  ];

  // ─── Formatage & Validation RDC ────────────────────────────────────────────
  function isValidDrcPhone(raw) {
    const clean = String(raw || "").replace(/[\s\-().]/g, "");
    if (/^\+243[89]\d{8}$/.test(clean)) return true;
    if (/^00243[89]\d{8}$/.test(clean)) return true;
    if (/^0[89]\d{8}$/.test(clean)) return true;
    if (/^[89]\d{8}$/.test(clean)) return true;
    return false;
  }

  function normalizeDrcPhone(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("00243")) digits = digits.slice(5);
    else if (digits.startsWith("243")) digits = digits.slice(3);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    return "+243" + digits;
  }

  function formatDrcLocalDisplay(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("00243")) digits = digits.slice(5);
    else if (digits.startsWith("243")) digits = digits.slice(3);
    if (digits.startsWith("0")) digits = digits.slice(1);
    digits = digits.slice(0, 9);

    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return digits.slice(0, 3) + " " + digits.slice(3);
    return digits.slice(0, 3) + " " + digits.slice(3, 6) + " " + digits.slice(6);
  }

  function detectOperatorFromPhone(phone) {
    let digits = String(phone || "").replace(/\D/g, "");
    if (digits.startsWith("00243")) digits = digits.slice(5);
    else if (digits.startsWith("243")) digits = digits.slice(3);
    if (digits.startsWith("0")) digits = digits.slice(1);

    if (digits.length >= 2) {
      const p = digits.slice(0, 2);
      if (["97", "98", "99"].includes(p)) return "airtel_money";
      if (["81", "82", "83"].includes(p)) return "mpesa";
      if (["80", "84", "85", "89"].includes(p)) return "orange_money";
    }
    return null;
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
  }

  function normalizeCardPhone(raw) {
    const clean = String(raw || "").replace(/[\s\-().]/g, "").trim();
    if (!clean) return null;
    if (isValidDrcPhone(clean)) return normalizeDrcPhone(clean);
    if (/^\+[1-9]\d{7,14}$/.test(clean) && !/0{7,}$/.test(clean)) return clean;
    return null;
  }

  function formatCurrencyFr(amount) {
    const n = Number(amount) || 0;
    return appLang === "en" ? "$" + n.toFixed(2) : n.toFixed(2).replace(".", ",") + " $";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ─── CSS Injecté (épuré, aligné sur XERA1 tokens.css, dark & light) ────────
  function injectStyles() {
    if (document.getElementById("xera-mm-styles")) return;
    const style = document.createElement("style");
    style.id = "xera-mm-styles";
    style.textContent = `
      @keyframes xeraMmFadeIn {
        from { opacity: 0; }
        to   { opacity: 1; }
      }
      @keyframes xeraMmScaleIn {
        from { opacity: 0; transform: translateY(8px) scale(0.98); }
        to   { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes xeraMmSpin {
        to { transform: rotate(360deg); }
      }
      @keyframes xeraMmCheckDraw {
        from { stroke-dashoffset: 60; }
        to   { stroke-dashoffset: 0; }
      }
      .xera-mm-spin { animation: xeraMmSpin 0.8s linear infinite; }
      .xera-mm-check-path {
        stroke-dasharray: 60; stroke-dashoffset: 60;
        animation: xeraMmCheckDraw 450ms ease forwards 150ms;
      }

      .xera-mm-overlay {
        position: fixed; inset: 0; z-index: 999999;
        background: var(--overlay, rgba(0, 0, 0, 0.76));
        backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
        display: flex; align-items: center; justify-content: center;
        padding: 16px;
        font-family: var(--font-body, 'Inter Variable', 'Inter', system-ui, -apple-system, sans-serif);
        animation: xeraMmFadeIn 160ms ease;
      }

      .xera-mm-dialog {
        width: 100%; max-width: 432px; max-height: 92vh;
        background: var(--card-bg, #0d0d0d);
        border: 1px solid var(--border, #222222);
        border-radius: 18px;
        box-shadow: var(--shadow-3, 0 24px 70px rgba(0, 0, 0, 0.65));
        overflow: hidden;
        display: flex; flex-direction: column;
        animation: xeraMmScaleIn 220ms cubic-bezier(0.16, 1, 0.3, 1);
        color: var(--text, #f5f5f5);
      }

      /* Header épuré XERA1 */
      .xera-mm-header {
        padding: 18px 22px 15px;
        border-bottom: 1px solid var(--border, #222222);
        display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
      }
      .xera-mm-header-copy { min-width: 0; flex: 1; }
      .xera-mm-brand-line {
        display: inline-flex; align-items: center; gap: 9px; margin-bottom: 10px;
      }
      .xera-mm-brand-logo {
        width: 26px; height: 26px; border-radius: 7px; object-fit: cover; display: block;
      }
      .xera-mm-brand-name {
        font-family: var(--font-heading, 'Outfit', system-ui, sans-serif);
        font-size: 0.92rem; font-weight: 700; letter-spacing: 0.02em;
        color: var(--text, #f5f5f5);
      }
      .xera-mm-title {
        margin: 0; font-family: var(--font-heading, 'Outfit', system-ui, sans-serif);
        font-size: 1.08rem; font-weight: 700; color: var(--text, #f5f5f5);
        letter-spacing: -0.01em; line-height: 1.25;
      }
      .xera-mm-recipient {
        font-size: 0.8rem; color: var(--text-3, #888888); margin-top: 2px;
      }
      .xera-mm-close {
        background: transparent;
        border: 1px solid var(--border, #222222);
        color: var(--text-3, #888888); border-radius: 9px; width: 30px; height: 30px;
        display: grid; place-items: center; cursor: pointer; flex: 0 0 30px;
        transition: background 140ms ease, color 140ms ease; padding: 0;
      }
      .xera-mm-close:hover {
        background: var(--surface-2, #1a1a1a); color: var(--text, #f5f5f5);
      }

      .xera-mm-body {
        padding: 20px 22px 22px; overflow-y: auto;
      }

      /* Montant héro épuré */
      .xera-mm-hero-amount {
        text-align: center; padding: 4px 0 18px;
      }
      .xera-mm-hero-val {
        font-family: var(--font-heading, 'Outfit', system-ui, sans-serif);
        font-size: 2.25rem; font-weight: 700; color: var(--text, #f5f5f5);
        font-variant-numeric: tabular-nums; letter-spacing: -0.025em; line-height: 1.08;
      }
      .xera-mm-hero-sub {
        font-size: 0.74rem; color: var(--text-3, #888888); margin-top: 5px;
      }

      .xera-mm-section { margin-bottom: 16px; }
      .xera-mm-label {
        display: block; font-size: 0.69rem; font-weight: 600;
        text-transform: uppercase; letter-spacing: 0.07em;
        color: var(--text-3, #888888); margin-bottom: 8px;
      }

      /* Montants prédéfinis */
      .xera-mm-amounts {
        display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; margin-bottom: 8px;
      }
      .xera-mm-amt-btn {
        background: var(--surface, #121212);
        border: 1px solid var(--border, #222222);
        color: var(--text-2, #a3a3a3); border-radius: 9px; padding: 8px 0;
        font-size: 0.83rem; font-weight: 600; cursor: pointer;
        min-height: 38px; box-sizing: border-box; font-variant-numeric: tabular-nums;
        transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
      }
      .xera-mm-amt-btn:hover {
        background: var(--surface-2, #1a1a1a); color: var(--text, #f5f5f5);
      }
      .xera-mm-amt-btn.selected {
        background: var(--violet-soft, rgba(139, 92, 246, 0.14));
        border-color: var(--violet, #8b5cf6); color: var(--text, #f5f5f5);
      }

      .xera-mm-custom-wrap { position: relative; }
      .xera-mm-custom-sym {
        position: absolute; left: 13px; top: 50%; transform: translateY(-50%);
        color: var(--text-3, #888888); font-weight: 600; font-size: 0.84rem;
      }
      .xera-mm-input {
        width: 100%; box-sizing: border-box;
        background: var(--surface, #121212);
        border: 1px solid var(--border, #222222);
        border-radius: 10px; padding: 10px 12px;
        color: var(--text, #f5f5f5); font-size: 0.87rem; outline: none;
        transition: border-color 150ms ease, box-shadow 150ms ease; min-height: 40px;
      }
      .xera-mm-input::placeholder { color: var(--text-3, #888888); }
      .xera-mm-input:focus {
        border-color: var(--violet, #8b5cf6);
        box-shadow: 0 0 0 2px var(--violet-soft, rgba(139, 92, 246, 0.14));
      }
      .xera-mm-custom-input { padding-left: 26px; }

      /* Onglets méthode (Mobile Money / Carte) */
      .xera-mm-method-tabs {
        display: grid; grid-template-columns: 1fr 1fr; gap: 4px;
        padding: 4px;
        background: var(--surface, #121212);
        border: 1px solid var(--border, #222222);
        border-radius: 11px;
        margin-bottom: 16px;
      }
      .xera-mm-method-tab {
        display: flex; align-items: center; justify-content: center; gap: 7px;
        min-height: 36px; padding: 5px 10px; border-radius: 8px;
        border: 1px solid transparent; background: transparent;
        color: var(--text-2, #a3a3a3); font-size: 0.82rem; font-weight: 600;
        cursor: pointer; transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
      }
      .xera-mm-method-tab:hover { color: var(--text, #f5f5f5); }
      .xera-mm-method-tab.is-active {
        background: var(--surface-3, #232323);
        border-color: var(--border-strong, #2e2e2e);
        color: var(--text, #f5f5f5);
      }

      /* Cartes opérateurs & cartes bancaires */
      .xera-mm-operators {
        display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
      }
      .xera-mm-operator-card {
        background: var(--surface, #121212);
        border: 1px solid var(--border, #222222);
        border-radius: 11px; padding: 9px 11px;
        min-height: 58px; box-sizing: border-box;
        cursor: pointer; position: relative;
        display: flex; align-items: center; gap: 10px;
        text-align: left;
        transition: background 140ms ease, border-color 140ms ease;
      }
      .xera-mm-operator-card:hover {
        background: var(--surface-2, #1a1a1a);
        border-color: var(--border-strong, #2e2e2e);
      }
      .xera-mm-op-logo-well {
        flex: 0 0 50px; width: 50px; height: 34px; box-sizing: border-box;
        padding: 4px 6px; display: flex; align-items: center; justify-content: center;
        border-radius: 7px; overflow: hidden;
      }
      .xera-mm-op-logo-well svg {
        width: 100%; height: 100%; display: block; object-fit: contain;
      }
      .xera-mm-op-name {
        padding-right: 16px;
        font-size: 0.81rem; line-height: 1.25; font-weight: 600; color: var(--text, #f5f5f5);
      }
      .xera-mm-op-check {
        position: absolute; top: 8px; right: 8px;
        width: 16px; height: 16px; border-radius: 50%;
        background: var(--violet, #8b5cf6); color: #ffffff;
        display: none; place-items: center;
      }
      .xera-mm-operator-card.selected {
        border-color: var(--violet, #8b5cf6);
        background: var(--violet-soft, rgba(139, 92, 246, 0.12));
      }
      .xera-mm-operator-card.selected .xera-mm-op-check { display: grid; }

      /* Champ téléphone */
      .xera-mm-phone-row { position: relative; display: flex; align-items: center; }
      .xera-mm-prefix-badge {
        position: absolute; left: 9px;
        display: inline-flex; align-items: center; gap: 5px;
        background: var(--surface-2, #1a1a1a);
        border: 1px solid var(--border, #222222);
        border-radius: 6px; padding: 4px 8px;
        font-size: 0.76rem; font-weight: 600; color: var(--text-2, #a3a3a3);
        pointer-events: none;
      }
      .xera-mm-phone-input {
        padding: 10px 36px 10px 98px;
        font-size: 0.94rem; font-weight: 500;
        font-variant-numeric: tabular-nums; letter-spacing: 0.03em;
        min-height: 44px;
      }
      .xera-mm-phone-valid {
        position: absolute; right: 12px; color: #10b981;
        display: none; align-items: center; pointer-events: none;
      }
      .xera-mm-error-hint {
        font-size: 0.75rem; color: var(--failure, #ef4444); margin-top: 6px; display: none;
      }

      /* Formulaire carte */
      .xera-mm-card-fields {
        display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px;
      }
      .xera-mm-3ds-note {
        display: flex; align-items: center; gap: 8px;
        padding: 9px 12px; border-radius: 9px;
        background: var(--surface, #121212);
        border: 1px solid var(--border, #222222);
        font-size: 0.74rem; line-height: 1.4; color: var(--text-3, #888888);
      }
      .xera-mm-3ds-note svg { color: #10b981; flex: 0 0 14px; }

      /* CTA principal XERA1 */
      .xera-mm-submit-btn {
        width: 100%; height: 46px; border-radius: 10px; border: none;
        background: var(--accent, #ffffff);
        color: var(--on-accent, #050505);
        font-size: 0.9rem; font-weight: 700;
        cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px;
        transition: opacity 140ms ease, transform 120ms ease;
      }
      .xera-mm-submit-btn:disabled { opacity: 0.38; cursor: not-allowed; }
      .xera-mm-submit-btn.ready:hover { opacity: 0.9; }
      .xera-mm-submit-btn.ready:active { transform: scale(0.985); }

      .xera-mm-legal {
        margin-top: 11px;
        display: flex; align-items: center; justify-content: center; gap: 6px;
        font-size: 0.71rem; color: var(--text-3, #888888);
      }

      /* États d'attente, redirection, succès, échec */
      .xera-mm-waiting { text-align: center; padding: 12px 0 4px; }
      .xera-mm-ring-wrap { position: relative; width: 112px; height: 112px; margin: 0 auto 18px; }
      .xera-mm-ring-svg { transform: rotate(-90deg); width: 112px; height: 112px; }
      .xera-mm-ring-bg { fill: none; stroke: var(--border, #222222); stroke-width: 4; }
      .xera-mm-ring-meter {
        fill: none; stroke: var(--violet, #8b5cf6); stroke-width: 4; stroke-linecap: round;
        transition: stroke-dashoffset 1s linear;
      }
      .xera-mm-ring-timer {
        position: absolute; inset: 0; display: grid; place-items: center;
        font-family: var(--font-heading, 'Outfit', system-ui, sans-serif);
        font-size: 1.35rem; font-weight: 700; color: var(--text, #f5f5f5);
        font-variant-numeric: tabular-nums;
      }
      .xera-mm-waiting-title {
        font-family: var(--font-heading, 'Outfit', system-ui, sans-serif);
        font-size: 1.05rem; font-weight: 700; color: var(--text, #f5f5f5); margin: 0 0 8px;
      }
      .xera-mm-waiting-desc {
        font-size: 0.84rem; color: var(--text-2, #a3a3a3); margin: 0 0 18px; line-height: 1.5;
      }
      .xera-mm-waiting-sub {
        font-size: 0.75rem; color: var(--text-3, #888888);
        border-top: 1px solid var(--border, #222222); padding-top: 14px;
      }

      .xera-mm-state-icon { margin: 8px auto 14px; width: 56px; height: 56px; }
      .xera-mm-state-title {
        font-family: var(--font-heading, 'Outfit', system-ui, sans-serif);
        font-size: 1.15rem; font-weight: 700; color: var(--text, #f5f5f5); margin: 0 0 6px;
      }
      .xera-mm-state-desc {
        font-size: 0.85rem; color: var(--text-2, #a3a3a3); margin: 0 0 20px; line-height: 1.5;
      }

      .xera-mm-btn-ghost {
        background: var(--surface, #121212);
        border: 1px solid var(--border, #222222);
        color: var(--text, #f5f5f5); border-radius: 10px;
        height: 42px; padding: 0 18px; font-size: 0.85rem; font-weight: 600;
        cursor: pointer; transition: background 140ms ease; text-decoration: none;
        display: inline-flex; align-items: center; justify-content: center; gap: 7px;
      }
      .xera-mm-btn-ghost:hover { background: var(--surface-2, #1a1a1a); }

      @media (max-width: 440px) {
        .xera-mm-amounts { grid-template-columns: repeat(3, 1fr); }
        .xera-mm-card-fields { grid-template-columns: 1fr; }
      }
    `;
    document.head.appendChild(style);
  }

  // ─── Construction DOM ──────────────────────────────────────────────────────
  function createModalHtml(opts) {
    const isSupport = opts.type === "support";
    const title = escapeHtml(opts.title || (isSupport ? "Soutien direct" : "Finaliser l’abonnement"));
    const recipientName = escapeHtml(opts.creatorName || "");
    const initialUsd = Number(opts.defaultAmount || opts.amountUsd || 0);
    const defaultAmountText = initialUsd > 0
      ? formatCurrencyFr(initialUsd)
      : escapeHtml(opts.amountLabel || "Paiement sécurisé");

    const prefillName = escapeHtml(
      opts.customerName ||
      window.currentUser?.name ||
      window.currentUser?.user_metadata?.full_name ||
      window.currentUser?.user_metadata?.name ||
      ""
    );
    const prefillEmail = escapeHtml(
      opts.customerEmail ||
      window.currentUser?.email ||
      ""
    );
    const prefillPhone = escapeHtml(
      opts.customerPhone ||
      window.currentUser?.phone ||
      window.currentUser?.user_metadata?.phone ||
      ""
    );

    const circumference = 2 * Math.PI * 48;

    return `
      <div id="xera-mm-overlay" class="xera-mm-overlay" role="dialog" aria-modal="true" aria-labelledby="xera-mm-title">
        <div id="xera-mm-dialog" class="xera-mm-dialog">

          <div class="xera-mm-header">
            <div class="xera-mm-header-copy">
              <div class="xera-mm-brand-line">
                <img class="xera-mm-brand-logo" src="/icons/logo.png" alt="XERA1" width="26" height="26">
                <span class="xera-mm-brand-name">XERA1</span>
              </div>
              <h3 id="xera-mm-title" class="xera-mm-title">${title}</h3>
              ${recipientName ? `<div class="xera-mm-recipient">${appLang === "en" ? "For" : "Pour"} ${recipientName}</div>` : (opts.amountLabel && !isSupport ? `<div class="xera-mm-recipient">${escapeHtml(opts.amountLabel)}</div>` : "")}
            </div>
            <button id="xera-mm-close-btn" class="xera-mm-close" type="button" aria-label="Fermer">${SVG.close}</button>
          </div>

          <div class="xera-mm-body">

            <!-- STEP 1 : FORMULAIRE -->
            <div id="xera-mm-step-form">

              <!-- Montant Héro -->
              <div class="xera-mm-hero-amount">
                <div class="xera-mm-hero-val" id="xera-mm-hero-val">${defaultAmountText}</div>
                <div class="xera-mm-hero-sub" id="xera-mm-hero-sub">${isSupport ? "Montant à régler" : escapeHtml(opts.amountLabel || "Montant du forfait")}</div>
              </div>

              ${isSupport ? `
                <div class="xera-mm-section">
                  <div class="xera-mm-amounts">
                    ${[1, 3, 5, 10, 25, 50].map((v) => `
                      <button type="button" class="xera-mm-amt-btn ${v === initialUsd ? "selected" : ""}" data-amt="${v}">${appLang === "en" ? "$" + v : v + " $"}</button>
                    `).join("")}
                  </div>
                  <div class="xera-mm-custom-wrap">
                    <span class="xera-mm-custom-sym">$</span>
                    <input type="number" id="xera-mm-custom-amt" class="xera-mm-input xera-mm-custom-input" min="1" max="1000" step="1" placeholder="Autre montant…">
                  </div>
                </div>

                <div class="xera-mm-section">
                  <input type="text" id="xera-mm-support-msg" class="xera-mm-input" maxlength="200" placeholder="Message pour le créateur (optionnel)…">
                </div>
              ` : ""}

              <!-- Sélecteur de méthode : Mobile Money vs Carte bancaire -->
              <div class="xera-mm-method-tabs" role="tablist" aria-label="Mode de paiement">
                <button type="button" id="xera-mm-tab-mm" class="xera-mm-method-tab is-active" role="tab" aria-selected="true" data-method="mobile_money">
                  ${SVG.phone}
                  <span>Mobile Money</span>
                </button>
                <button type="button" id="xera-mm-tab-card" class="xera-mm-method-tab" role="tab" aria-selected="false" data-method="card">
                  ${SVG.card}
                  <span>Carte bancaire</span>
                </button>
              </div>

              <!-- PANEL MOBILE MONEY -->
              <div id="xera-mm-panel-mm">
                <div class="xera-mm-section">
                  <span class="xera-mm-label">Opérateur</span>
                  <div class="xera-mm-operators" role="radiogroup" aria-label="Choisir un opérateur Mobile Money">
                    ${OPERATORS.map((op) => `
                      <div class="xera-mm-operator-card" data-provider="${op.id}" role="radio" aria-checked="false" tabindex="0">
                        <span class="xera-mm-op-logo-well" style="background:${op.wellBg};">
                          ${op.logoSvg}
                        </span>
                        <span class="xera-mm-op-name">${op.label}</span>
                        <span class="xera-mm-op-check">${SVG.check}</span>
                      </div>
                    `).join("")}
                  </div>
                </div>

                <div class="xera-mm-section">
                  <label class="xera-mm-label" for="xera-mm-phone">Numéro de téléphone</label>
                  <div class="xera-mm-phone-row">
                    <div class="xera-mm-prefix-badge">
                      <span>RDC</span>
                      <span style="color:var(--text, #f5f5f5);">+243</span>
                    </div>
                    <input type="tel" id="xera-mm-phone" class="xera-mm-input xera-mm-phone-input" placeholder="974 000 123" autocomplete="tel-national" maxlength="15">
                    <span id="xera-mm-phone-check" class="xera-mm-phone-valid">${SVG.check}</span>
                  </div>
                  <div id="xera-mm-phone-error" class="xera-mm-error-hint">Veuillez saisir un numéro RDC valide (9 chiffres).</div>
                </div>
              </div>

              <!-- PANEL CARTE BANCAIRE -->
              <div id="xera-mm-panel-card" style="display:none;">
                <div class="xera-mm-section">
                  <span class="xera-mm-label">Réseau</span>
                  <div class="xera-mm-operators" role="radiogroup" aria-label="Choisir le type de carte">
                    ${CARD_BRANDS.map((cb, idx) => `
                      <div class="xera-mm-operator-card ${idx === 0 ? "selected" : ""}" data-card-brand="${cb.id}" role="radio" aria-checked="${idx === 0 ? "true" : "false"}" tabindex="0">
                        <span class="xera-mm-op-logo-well" style="background:#ffffff;">
                          ${cb.logoSvg}
                        </span>
                        <span class="xera-mm-op-name">${cb.label}</span>
                        <span class="xera-mm-op-check">${SVG.check}</span>
                      </div>
                    `).join("")}
                  </div>
                </div>

                <div class="xera-mm-card-fields">
                  <div>
                    <label class="xera-mm-label" for="xera-mm-card-name">Titulaire</label>
                    <input type="text" id="xera-mm-card-name" class="xera-mm-input" placeholder="Nom complet" value="${prefillName}" autocomplete="name">
                  </div>
                  <div>
                    <label class="xera-mm-label" for="xera-mm-card-phone">Téléphone</label>
                    <input type="tel" id="xera-mm-card-phone" class="xera-mm-input" placeholder="+243 974 000 123" value="${prefillPhone}" autocomplete="tel">
                  </div>
                </div>

                <div class="xera-mm-section" style="margin-bottom:12px;">
                  <label class="xera-mm-label" for="xera-mm-card-email">E-mail</label>
                  <input type="email" id="xera-mm-card-email" class="xera-mm-input" placeholder="vous@exemple.com" value="${prefillEmail}" autocomplete="email">
                </div>

                <div class="xera-mm-section">
                  <div class="xera-mm-3ds-note">
                    ${SVG.shield}
                    <span>Redirection sécurisée 3D Secure via MaishaPay.</span>
                  </div>
                </div>
              </div>

              <div id="xera-mm-form-error" class="xera-mm-error-hint" style="margin-bottom:12px;"></div>

              <div>
                <button id="xera-mm-submit-btn" type="button" class="xera-mm-submit-btn" disabled>
                  Payer
                </button>
                <div class="xera-mm-legal">
                  ${SVG.lock}
                  <span>Paiement sécurisé par MaishaPay</span>
                </div>
              </div>
            </div>

            <!-- STEP 2 : ATTENTE USSD (MOBILE MONEY) -->
            <div id="xera-mm-step-waiting" class="xera-mm-waiting" style="display:none;">
              <div class="xera-mm-ring-wrap">
                <svg class="xera-mm-ring-svg" viewBox="0 0 112 112">
                  <circle class="xera-mm-ring-bg" cx="56" cy="56" r="48"></circle>
                  <circle id="xera-mm-ring-meter" class="xera-mm-ring-meter" cx="56" cy="56" r="48"
                    stroke-dasharray="${circumference}" stroke-dashoffset="0"></circle>
                </svg>
                <div id="xera-mm-countdown" class="xera-mm-ring-timer">02:00</div>
              </div>

              <h4 class="xera-mm-waiting-title">Confirmez sur votre téléphone</h4>
              <p class="xera-mm-waiting-desc">
                Une demande <strong id="xera-mm-wait-op" style="color:var(--text, #fff);"></strong> vient d’être envoyée au
                <strong id="xera-mm-wait-phone" style="color:var(--text, #fff);"></strong>.<br>
                Saisissez votre code PIN pour valider le paiement.
              </p>

              <div class="xera-mm-waiting-sub">
                Vous pouvez fermer cette fenêtre, votre statut sera mis à jour automatiquement.
              </div>
            </div>

            <!-- STEP 2B : REDIRECTION CARTE 3D SECURE -->
            <div id="xera-mm-step-card-redirect" style="display:none;text-align:center;padding:16px 0 6px;">
              <div class="xera-mm-state-icon" style="display:grid;place-items:center;border-radius:50%;background:var(--violet-soft, rgba(139,92,246,0.14));color:var(--violet, #8b5cf6);">
                ${SVG.card}
              </div>
              <h4 class="xera-mm-state-title">Ouverture du paiement sécurisé</h4>
              <p class="xera-mm-state-desc">
                Redirection vers <strong>MaishaPay 3D Secure</strong> en cours…<br>
                Si la page ne s’ouvre pas automatiquement, utilisez le bouton ci-dessous.
              </p>
              <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                <a id="xera-mm-card-link" href="#" class="xera-mm-submit-btn ready" style="width:auto;padding:0 20px;text-decoration:none;">
                  <span>Payer par carte</span> ${SVG.arrowRight}
                </a>
                <button id="xera-mm-card-back-btn" type="button" class="xera-mm-btn-ghost">
                  Retour
                </button>
              </div>
            </div>

            <!-- STEP 3 : SUCCÈS -->
            <div id="xera-mm-step-success" style="display:none;text-align:center;padding:12px 0;">
              <div class="xera-mm-state-icon">${SVG.successRing}</div>
              <h4 class="xera-mm-state-title">Paiement confirmé</h4>
              <p class="xera-mm-state-desc">
                <span id="xera-mm-success-amount" style="font-weight:700;color:var(--text, #fff);"></span>
                ${recipientName ? ` envoyé à ${recipientName}` : " validé avec succès"}.
              </p>
              <button id="xera-mm-done-btn" type="button" class="xera-mm-submit-btn ready" style="width:auto;min-width:140px;margin:0 auto;padding:0 24px;">
                Terminé
              </button>
            </div>

            <!-- STEP 4 : ÉCHEC -->
            <div id="xera-mm-step-failed" style="display:none;text-align:center;padding:12px 0;">
              <div class="xera-mm-state-icon">${SVG.failedRing}</div>
              <h4 class="xera-mm-state-title">Paiement non confirmé</h4>
              <p id="xera-mm-failed-msg" class="xera-mm-state-desc">
                La transaction n’a pas abouti.
              </p>
              <button id="xera-mm-retry-btn" type="button" class="xera-mm-btn-ghost">
                Réessayer
              </button>
            </div>

            <!-- STEP 5 : DÉLAI DÉPASSÉ -->
            <div id="xera-mm-step-timeout" style="display:none;text-align:center;padding:12px 0;">
              <div class="xera-mm-state-icon">${SVG.timeoutRing}</div>
              <h4 class="xera-mm-state-title">Délai dépassé</h4>
              <p class="xera-mm-state-desc">
                Si vous avez validé votre code PIN, la confirmation reste en cours de traitement.
              </p>
              <div style="display:flex;gap:10px;justify-content:center;">
                <button id="xera-mm-recheck-btn" type="button" class="xera-mm-submit-btn ready" style="width:auto;padding:0 20px;">
                  Vérifier à nouveau
                </button>
                <button id="xera-mm-timeout-close-btn" type="button" class="xera-mm-btn-ghost">
                  Fermer
                </button>
              </div>
            </div>

          </div>
        </div>
      </div>`;
  }

  function cleanupModal() {
    if (pollIntervalId) {
      clearInterval(pollIntervalId);
      pollIntervalId = null;
    }
    if (countdownIntervalId) {
      clearInterval(countdownIntervalId);
      countdownIntervalId = null;
    }
    if (activeModalEl && activeModalEl.parentNode) {
      activeModalEl.parentNode.removeChild(activeModalEl);
    }
    activeModalEl = null;
  }

  // ─── Contrôleur principal ──────────────────────────────────────────────────
  async function openMobileMoneyCheckout(options) {
    options = options || {};
    injectStyles();
    cleanupModal();

    const isSupport = options.type === "support";
    const subUsdEstimate = Number(options.amountUsd || options.payload?.amount_usd || 0);
    let selectedAmount = isSupport ? (Number(options.amount || options.payload?.amount_usd) || 1) : null;
    let selectedMethod = options.defaultMethod === "card" ? "card" : "mobile_money";
    let selectedProvider = null;
    let selectedCardBrand = "VISA";
    let userManualProvider = false;

    const div = document.createElement("div");
    div.innerHTML = createModalHtml({ ...options, defaultAmount: selectedAmount, amountUsd: subUsdEstimate });
    translateElement(div);
    activeModalEl = div.firstElementChild;
    document.body.appendChild(activeModalEl);

    const closeBtn = document.getElementById("xera-mm-close-btn");
    const phoneInput = document.getElementById("xera-mm-phone");
    const phoneCheck = document.getElementById("xera-mm-phone-check");
    const phoneError = document.getElementById("xera-mm-phone-error");
    const cardNameInput = document.getElementById("xera-mm-card-name");
    const cardPhoneInput = document.getElementById("xera-mm-card-phone");
    const cardEmailInput = document.getElementById("xera-mm-card-email");
    const submitBtn = document.getElementById("xera-mm-submit-btn");
    const formError = document.getElementById("xera-mm-form-error");
    const heroAmountEl = document.getElementById("xera-mm-hero-val");
    const heroSubEl = document.getElementById("xera-mm-hero-sub");
    const ringMeter = document.getElementById("xera-mm-ring-meter");
    const countdownEl = document.getElementById("xera-mm-countdown");

    const tabMm = document.getElementById("xera-mm-tab-mm");
    const tabCard = document.getElementById("xera-mm-tab-card");
    const panelMm = document.getElementById("xera-mm-panel-mm");
    const panelCard = document.getElementById("xera-mm-panel-card");

    const stepForm = document.getElementById("xera-mm-step-form");
    const stepWaiting = document.getElementById("xera-mm-step-waiting");
    const stepCardRedirect = document.getElementById("xera-mm-step-card-redirect");
    const stepSuccess = document.getElementById("xera-mm-step-success");
    const stepFailed = document.getElementById("xera-mm-step-failed");
    const stepTimeout = document.getElementById("xera-mm-step-timeout");

    function showStep(step) {
      stepForm.style.display = step === "form" ? "block" : "none";
      stepWaiting.style.display = step === "waiting" ? "block" : "none";
      stepCardRedirect.style.display = step === "card-redirect" ? "block" : "none";
      stepSuccess.style.display = step === "success" ? "block" : "none";
      stepFailed.style.display = step === "failed" ? "block" : "none";
      stepTimeout.style.display = step === "timeout" ? "block" : "none";
    }

    function displayAmountValue() {
      if (isSupport) return selectedAmount;
      if (subUsdEstimate > 0) return selectedMethod === "card" ? Math.ceil(subUsdEstimate) : subUsdEstimate;
      return null;
    }

    function updateHero() {
      const val = displayAmountValue();
      if (heroAmountEl && val !== null) {
        heroAmountEl.textContent = formatCurrencyFr(val);
      }
      if (heroSubEl) {
        heroSubEl.textContent = selectedMethod === "card"
          ? "Facturation USD · Visa / Mastercard"
          : (isSupport ? "Montant à régler" : (options.amountLabel || "Conversion CDF automatique"));
      }
    }

    function updateButtonLabel() {
      const val = displayAmountValue();
      const amountTxt = val !== null ? formatCurrencyFr(val) : "";
      if (selectedMethod === "card") {
        submitBtn.innerHTML = `${SVG.lock} <span>${amountTxt ? `Payer ${amountTxt} par carte` : "Payer par carte"}</span> ${SVG.arrowRight}`;
      } else {
        submitBtn.innerHTML = `${SVG.lock} <span>${amountTxt ? `Payer ${amountTxt}` : "Payer par Mobile Money"}</span>`;
      }
    }

    function validateForm() {
      const amtOk = !isSupport || (selectedAmount && selectedAmount >= 1 && selectedAmount <= 1000);
      let isValid = false;

      if (selectedMethod === "card") {
        const emailOk = isValidEmail(cardEmailInput?.value);
        const cardPhoneOk = Boolean(normalizeCardPhone(cardPhoneInput?.value));
        isValid = Boolean(selectedCardBrand && emailOk && cardPhoneOk && amtOk);
      } else {
        const phoneOk = isValidDrcPhone(phoneInput?.value);
        isValid = Boolean(phoneOk && selectedProvider && amtOk);
      }

      submitBtn.disabled = !isValid;
      if (isValid) submitBtn.classList.add("ready");
      else submitBtn.classList.remove("ready");
      updateButtonLabel();
    }

    function switchMethod(nextMethod) {
      selectedMethod = nextMethod === "card" ? "card" : "mobile_money";
      formError.style.display = "none";
      if (selectedMethod === "card") {
        if (cardPhoneInput && !cardPhoneInput.value.trim() && isValidDrcPhone(phoneInput?.value)) {
          cardPhoneInput.value = normalizeDrcPhone(phoneInput.value);
        }
        tabCard.classList.add("is-active");
        tabCard.setAttribute("aria-selected", "true");
        tabMm.classList.remove("is-active");
        tabMm.setAttribute("aria-selected", "false");
        panelMm.style.display = "none";
        panelCard.style.display = "block";
      } else {
        tabMm.classList.add("is-active");
        tabMm.setAttribute("aria-selected", "true");
        tabCard.classList.remove("is-active");
        tabCard.setAttribute("aria-selected", "false");
        panelCard.style.display = "none";
        panelMm.style.display = "block";
      }
      updateHero();
      validateForm();
    }

    tabMm?.addEventListener("click", () => switchMethod("mobile_money"));
    tabCard?.addEventListener("click", () => switchMethod("card"));

    updateHero();
    validateForm();

    // Fermeture
    closeBtn.addEventListener("click", cleanupModal);
    activeModalEl.addEventListener("click", (e) => {
      if (e.target === activeModalEl) cleanupModal();
    });
    const onEsc = (e) => {
      if (e.key === "Escape") {
        cleanupModal();
        document.removeEventListener("keydown", onEsc);
      }
    };
    document.addEventListener("keydown", onEsc);

    // Sélection du montant (Soutien)
    if (isSupport) {
      const amtBtns = activeModalEl.querySelectorAll(".xera-mm-amt-btn");
      const customInput = document.getElementById("xera-mm-custom-amt");

      amtBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          amtBtns.forEach((b) => b.classList.remove("selected"));
          btn.classList.add("selected");
          if (customInput) customInput.value = "";
          selectedAmount = Number(btn.dataset.amt);
          updateHero();
          validateForm();
        });
      });

      if (customInput) {
        customInput.addEventListener("input", () => {
          amtBtns.forEach((b) => b.classList.remove("selected"));
          const val = Number(customInput.value);
          if (val >= 1) {
            selectedAmount = val;
            updateHero();
          } else {
            selectedAmount = 0;
            if (heroAmountEl) heroAmountEl.textContent = "— $";
          }
          validateForm();
        });
      }
    }

    // Sélection d'opérateur Mobile Money
    const opCards = activeModalEl.querySelectorAll("[data-provider]");
    function selectOperatorUI(providerId, isManual = false) {
      selectedProvider = providerId;
      if (isManual) userManualProvider = true;
      opCards.forEach((card) => {
        const match = card.dataset.provider === providerId;
        card.classList.toggle("selected", match);
        card.setAttribute("aria-checked", match ? "true" : "false");
      });
      validateForm();
    }

    opCards.forEach((card) => {
      card.addEventListener("click", () => selectOperatorUI(card.dataset.provider, true));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectOperatorUI(card.dataset.provider, true);
        }
      });
    });

    // Sélection réseau carte (Visa / Mastercard)
    const cardBrandCards = activeModalEl.querySelectorAll("[data-card-brand]");
    function selectCardBrandUI(brand) {
      selectedCardBrand = brand;
      cardBrandCards.forEach((card) => {
        const match = card.dataset.cardBrand === brand;
        card.classList.toggle("selected", match);
        card.setAttribute("aria-checked", match ? "true" : "false");
      });
      validateForm();
    }

    cardBrandCards.forEach((card) => {
      card.addEventListener("click", () => selectCardBrandUI(card.dataset.cardBrand));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectCardBrandUI(card.dataset.cardBrand);
        }
      });
    });

    cardNameInput?.addEventListener("input", validateForm);
    cardPhoneInput?.addEventListener("input", validateForm);
    cardEmailInput?.addEventListener("input", validateForm);

    // Formatage & Détection automatique opérateur sur saisie téléphone
    phoneInput?.addEventListener("input", () => {
      const formatted = formatDrcLocalDisplay(phoneInput.value);
      phoneInput.value = formatted;

      const isValid = isValidDrcPhone(formatted);
      if (phoneCheck) phoneCheck.style.display = isValid ? "flex" : "none";
      if (phoneError) phoneError.style.display = "none";
      phoneInput.style.borderColor = "";

      if (!userManualProvider) {
        const detected = detectOperatorFromPhone(formatted);
        if (detected) {
          selectOperatorUI(detected, false);
        } else {
          selectedProvider = null;
          opCards.forEach((c) => {
            c.classList.remove("selected");
            c.setAttribute("aria-checked", "false");
          });
        }
      }

      validateForm();
    });

    // Polling de statut (Mobile Money)
    let currentTxId = null;

    async function pollStatus(txId) {
      try {
        const headers = {};
        if (options.accessToken) headers["Authorization"] = "Bearer " + options.accessToken;
        const res = await fetch((window.XERA_API_BASE || "") + "/api/payments/status/" + encodeURIComponent(txId), {
          headers,
          credentials: "same-origin",
        });
        if (!res.ok) return;
        const data = await res.json();

        if (data.status === "succeeded") {
          clearInterval(pollIntervalId);
          clearInterval(countdownIntervalId);
          const succAmt = document.getElementById("xera-mm-success-amount");
          if (succAmt) {
            succAmt.textContent = isSupport
              ? formatCurrencyFr(selectedAmount)
              : (options.title || "Abonnement");
          }
          showStep("success");
          if (typeof options.onSuccess === "function") options.onSuccess(data);
        } else if (data.status === "failed") {
          clearInterval(pollIntervalId);
          clearInterval(countdownIntervalId);
          const failMsg = document.getElementById("xera-mm-failed-msg");
          if (failMsg && data.message) failMsg.textContent = data.message;
          showStep("failed");
          if (typeof options.onFailure === "function") options.onFailure(data);
        }
      } catch (e) {
        console.warn("[Checkout] Status polling error:", e?.message || e);
      }
    }

    function startWaitingTimer(txId) {
      currentTxId = txId;
      const opObj = OPERATORS.find((o) => o.id === selectedProvider);
      const waitOp = document.getElementById("xera-mm-wait-op");
      const waitPhone = document.getElementById("xera-mm-wait-phone");
      if (waitOp) waitOp.textContent = opObj ? opObj.label : "Mobile Money";
      if (waitPhone) waitPhone.textContent = "+243 " + phoneInput.value;

      showStep("waiting");

      const totalSeconds = 120;
      let secondsLeft = totalSeconds;
      const circumference = 2 * Math.PI * 48;

      if (ringMeter) ringMeter.style.strokeDashoffset = "0";
      if (countdownEl) countdownEl.textContent = "02:00";

      clearInterval(countdownIntervalId);
      clearInterval(pollIntervalId);

      countdownIntervalId = setInterval(() => {
        secondsLeft--;
        const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
        const secs = String(secondsLeft % 60).padStart(2, "0");
        if (countdownEl) countdownEl.textContent = mins + ":" + secs;

        if (ringMeter) {
          const progress = (totalSeconds - secondsLeft) / totalSeconds;
          ringMeter.style.strokeDashoffset = String(circumference * progress);
        }

        if (secondsLeft <= 0) {
          clearInterval(countdownIntervalId);
          clearInterval(pollIntervalId);
          showStep("timeout");
        }
      }, 1000);

      pollIntervalId = setInterval(() => pollStatus(txId), 3000);
      pollStatus(txId);
    }

    // Soumission du paiement (Mobile Money OU Carte bancaire)
    submitBtn.addEventListener("click", async () => {
      formError.style.display = "none";

      if (isSupport && (!selectedAmount || selectedAmount < 1)) {
        formError.textContent = "Veuillez choisir un montant valide (min 1 $).";
        formError.style.display = "block";
        return;
      }

      if (selectedMethod === "mobile_money") {
        const rawPhone = phoneInput.value.trim();
        if (!isValidDrcPhone(rawPhone)) {
          if (phoneError) phoneError.style.display = "block";
          phoneInput.style.borderColor = "#ef4444";
          return;
        }
        if (!selectedProvider) {
          formError.textContent = "Veuillez sélectionner un opérateur Mobile Money.";
          formError.style.display = "block";
          return;
        }
      } else {
        if (!normalizeCardPhone(cardPhoneInput?.value)) {
          formError.textContent = "Veuillez saisir un numéro de téléphone valide (ex: +243 974 000 123).";
          formError.style.display = "block";
          return;
        }
        if (!isValidEmail(cardEmailInput?.value)) {
          formError.textContent = "Veuillez saisir une adresse e-mail valide pour le reçu et la vérification 3DS.";
          formError.style.display = "block";
          return;
        }
      }

      const supportMsgInput = document.getElementById("xera-mm-support-msg");
      const supportMessage = supportMsgInput ? supportMsgInput.value.trim() : "";

      submitBtn.disabled = true;
      submitBtn.classList.remove("ready");
      submitBtn.innerHTML = `${SVG.spinner} <span>${selectedMethod === "card" ? "Préparation 3D Secure…" : "Traitement en cours…"}</span>`;

      try {
        const payload = { ...(options.payload || {}) };
        if (isSupport) {
          payload.amount_usd = selectedAmount;
          payload.to_user_id = options.creatorId || payload.to_user_id;
          if (supportMessage) payload.message = supportMessage;
        }

        const body = selectedMethod === "card"
          ? {
              type: options.type,
              method: "card",
              card_brand: selectedCardBrand,
              currency: "USD",
              phone: normalizeCardPhone(cardPhoneInput?.value),
              customer_name: cardNameInput?.value.trim() || undefined,
              customer_email: cardEmailInput?.value.trim(),
              return_path: options.returnPath || (window.location.pathname + window.location.search),
              ...payload,
            }
          : {
              type: options.type,
              method: "mobile_money",
              phone: normalizeDrcPhone(phoneInput.value.trim()),
              provider: selectedProvider,
              currency: "CDF",
              ...payload,
            };

        const headers = { "Content-Type": "application/json" };
        if (options.accessToken) {
          headers["Authorization"] = "Bearer " + options.accessToken;
        }

        const res = await fetch((window.XERA_API_BASE || "") + "/api/payments/initiate", {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          credentials: "same-origin",
        });

        const data = await res.json();

        if (res.status === 200 || res.status === 202) {
          if (typeof options.onPending === "function") {
            try {
              options.onPending(data);
            } catch (callbackError) {
              console.warn("[Checkout] Pending callback failed:", callbackError?.message || callbackError);
            }
          }

          if (selectedMethod === "card" && data.paymentPage) {
            const linkEl = document.getElementById("xera-mm-card-link");
            if (linkEl) linkEl.href = data.paymentPage;
            showStep("card-redirect");
            window.location.assign(data.paymentPage);
            return;
          }

          startWaitingTimer(data.transactionId);
        } else {
          submitBtn.disabled = false;
          submitBtn.classList.add("ready");
          updateButtonLabel();
          formError.textContent = data.message || "Impossible d’initier le paiement.";
          formError.style.display = "block";
        }
      } catch {
        submitBtn.disabled = false;
        submitBtn.classList.add("ready");
        updateButtonLabel();
        formError.textContent = "Erreur de connexion. Veuillez réessayer.";
        formError.style.display = "block";
      }
    });

    document.getElementById("xera-mm-card-back-btn")?.addEventListener("click", () => {
      showStep("form");
      validateForm();
    });

    document.getElementById("xera-mm-retry-btn")?.addEventListener("click", () => {
      showStep("form");
      validateForm();
    });

    document.getElementById("xera-mm-recheck-btn")?.addEventListener("click", () => {
      if (currentTxId) startWaitingTimer(currentTxId);
    });

    document.getElementById("xera-mm-done-btn")?.addEventListener("click", () => {
      cleanupModal();
      window.location.reload();
    });

    document.getElementById("xera-mm-timeout-close-btn")?.addEventListener("click", () => {
      cleanupModal();
    });
  }

  async function openSupportCheckout({ creatorId, creatorName, accessToken, onSuccess }) {
    return openMobileMoneyCheckout({
      type: "support",
      title: "Soutien direct",
      creatorId,
      creatorName,
      accessToken,
      onSuccess,
    });
  }

  window.XeraMobileMoney = {
    openCheckout: openMobileMoneyCheckout,
    openSupport: openSupportCheckout,
    isValidPhone: isValidDrcPhone,
    normalizePhone: normalizeDrcPhone,
    detectOperator: detectOperatorFromPhone,
  };

})(typeof window !== "undefined" ? window : this);
