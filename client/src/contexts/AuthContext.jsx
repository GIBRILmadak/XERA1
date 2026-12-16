import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { buildAuthProfileData, PENDING_GOOGLE_CONSENT_KEY, supabase, isProUser, signOut as supabaseSignOut } from '../services/supabase';
import { DEMO, demoMe } from '../services/demo';
import { disableNativePush } from '../services/nativePush';
import { pauseWebPush } from '../services/webPush';
import { claimReferral } from '../services/growth';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // undefined = chargement, null = déconnecté
  const [user, setUser] = useState(DEMO ? (new URLSearchParams(window.location.search).has('invite') ? null : demoMe) : undefined);
  const consentUpdateInFlight = useRef(new Set());

  const loadFullUser = useCallback(async (authUser) => {
    let resolvedAuthUser = authUser;
    let pendingConsentRequired = false;
    if (
      sessionStorage.getItem(PENDING_GOOGLE_CONSENT_KEY)
      && consentUpdateInFlight.current.has(authUser.id)
    ) return;
    try {
      // OAuth quitte puis recharge la page. Récupérer l’accord mis de côté avant
      // la redirection et l’enregistrer dans les métadonnées Auth du compte.
      const rawConsent = sessionStorage.getItem(PENDING_GOOGLE_CONSENT_KEY);
      if (rawConsent) {
        pendingConsentRequired = true;
        consentUpdateInFlight.current.add(authUser.id);
        try {
          const consent = JSON.parse(rawConsent);
          if (consent?.accepted_terms !== true || consent?.accepted_privacy !== true) {
            throw new Error('Le consentement Google est incomplet.');
          }
          const { data, error } = await supabase.auth.updateUser({
            data: { ...authUser.user_metadata, ...consent },
          });
          if (error || !data?.user) throw error || new Error('Consentement non enregistré.');
          resolvedAuthUser = data.user;
          sessionStorage.removeItem(PENDING_GOOGLE_CONSENT_KEY);
        } finally {
          consentUpdateInFlight.current.delete(authUser.id);
        }
      }

      const consentMetadata = resolvedAuthUser.user_metadata || {};
      const acceptedTerms = consentMetadata.accepted_terms === true;
      const acceptedTermsAt = consentMetadata.accepted_terms_at || null;
      let { data: profile } = await supabase.from('users').select('*').eq('id', resolvedAuthUser.id).maybeSingle();
      if (!profile) {
        // Premier passage (nouveau compte, Google…) : crée la fiche publique,
        // sans quoi le profil est « introuvable » et rien ne peut être publié.
        const base = buildAuthProfileData(authUser);
        const name = String(base.name || '').replace(/\b(undefined|null)\b/gi, '').trim() || (authUser.email || '').split('@')[0] || 'Membre XERA1';
        const { data: created } = await supabase
          .from('users')
          .upsert({
            id: resolvedAuthUser.id,
            name,
            avatar: base.avatar || null,
            account_type: 'personal',
            account_subtype: 'fan',
            ...(acceptedTerms ? { accepted_terms: true, accepted_terms_at: acceptedTermsAt } : {}),
            updated_at: new Date().toISOString(),
          }, { onConflict: 'id' })
          .select('*')
          .maybeSingle();
        profile = created;
      } else if (acceptedTerms && profile.accepted_terms_at !== acceptedTermsAt) {
        const { error } = await supabase
          .from('users')
          .update({ accepted_terms: true, accepted_terms_at: acceptedTermsAt })
          .eq('id', resolvedAuthUser.id);
        if (!error) profile = { ...profile, accepted_terms: true, accepted_terms_at: acceptedTermsAt };
      }
      setUser(profile ? { ...resolvedAuthUser, ...profile, id: resolvedAuthUser.id } : resolvedAuthUser);
      // Nouveau compte ouvert depuis le lien d'un ami ou d'un projet.
      if (profile) claimReferral(resolvedAuthUser).catch(() => {});
    } catch {
      if (pendingConsentRequired) {
        sessionStorage.removeItem(PENDING_GOOGLE_CONSENT_KEY);
        try { await supabase.auth.signOut(); } catch { /* fermeture locale assurée ci-dessous */ }
        setUser(null);
        return;
      }
      setUser(resolvedAuthUser);
    }
  }, []);

  useEffect(() => {
    if (DEMO) return undefined;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) loadFullUser(session.user);
      else setUser(null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && !window.location.search.includes('mode=nouveau')) {
        window.location.replace('/connexion?mode=nouveau');
        return;
      }
      if (session?.user) loadFullUser(session.user);
      else setUser(null);
    });
    return () => subscription.unsubscribe();
  }, [loadFullUser]);

  useEffect(() => {
    // Lu par le module de paiement pour préremplir le nom, l'e-mail et le téléphone.
    window.currentUser = user || null;
  }, [user]);

  const refresh = useCallback(async () => {
    if (DEMO) return;
    const { data } = await supabase.auth.getUser();
    if (data?.user) await loadFullUser(data.user);
  }, [loadFullUser]);

  const signOut = useCallback(async () => {
    if (!DEMO && user?.id) {
      try {
        await Promise.all([disableNativePush(user.id, { pause: true }), pauseWebPush()]);
      } catch {
        /* L'échec de désinscription push ne bloque pas la déconnexion. */
      }
    }
    if (!DEMO) await supabaseSignOut();
    setUser(null);
  }, [user?.id]);

  return (
    <AuthContext.Provider
      value={{ user, loading: user === undefined, isPro: isProUser(user), refresh, signOut, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
