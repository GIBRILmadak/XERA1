import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { PUBLISHER } from '../lib/legal/publisher';
import { supabase } from '../services/supabase';

/** Prévient une personne suspendue : jusqu'à quand, pourquoi, et comment contester. */
export default function SuspensionNotice({ user }) {
  const ends = Date.parse(user?.banned_until || '');
  const active = ends > Date.now();
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    supabase
      .from('account_suspensions')
      .select('reason')
      .eq('user_id', user.id)
      .is('lifted_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => alive && setReason(data?.reason || user.banned_reason || ''));
    return () => {
      alive = false;
    };
  }, [active, user?.id, user?.banned_reason]);
  if (!active) return null;
  const date = new Date(ends).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
  return (
    <section className="card card--pad stack suspension-notice" role="status">
      <strong className="row"><Icon name="gavel" /> Votre compte est suspendu</strong>
      <span>{`Jusqu’au ${date}, vous pouvez lire XERA1 et supprimer vos contenus, mais pas publier, commenter ni envoyer de message.`}</span>
      {reason && <span>{`Motif : ${reason}`}</span>}
      <span className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
        <Link to="/politique-utilisation#contester">Comment contester</Link>
        <a href={`mailto:${PUBLISHER.email}`}>{`Écrire à ${PUBLISHER.email}`}</a>
      </span>
    </section>
  );
}
