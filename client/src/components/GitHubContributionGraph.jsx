import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE, getAccessToken } from '../services/api';
import Icon from './Icon';

function contributionTitle(day) {
  const count = Number(day.count) || 0;
  return `${count} contribution${count === 1 ? '' : 's'} le ${day.date}`;
}

export default function GitHubContributionGraph({
  userId,
  isOwner,
  accent,
  secondary,
  panelStyle,
  graphStyle,
}) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    (async () => {
      try {
        const token = await getAccessToken();
        const response = await fetch(
          `${API_BASE}/api/app/github/contributions/${encodeURIComponent(userId)}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: 'no-store',
          },
        );
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Le calendrier GitHub est indisponible.');
        if (active) setResult(body);
      } catch (requestError) {
        if (active) setError(requestError.message || 'Le calendrier GitHub est indisponible.');
      }
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  if (result?.visible === false) return null;

  const classes = [
    'github-calendar',
    `github-calendar--${panelStyle}`,
    `github-calendar--${graphStyle}`,
  ].join(' ');
  const style = { '--github-accent': accent, '--github-secondary': secondary };

  if (error) {
    return isOwner ? (
      <section className={classes} style={style} aria-live="polite">
        <strong>Contributions GitHub</strong>
        <p className="muted">{error}</p>
      </section>
    ) : null;
  }
  if (!result) {
    return (
      <section className={classes} style={style} aria-label="Chargement des contributions GitHub">
        <div className="github-calendar-loading" />
      </section>
    );
  }
  if (!result.connected || !result.data) {
    return isOwner ? (
      <section className={classes} style={style}>
        <strong>Contributions GitHub</strong>
        <p className="muted">Reliez GitHub pour afficher votre calendrier de contributions.</p>
        <Link className="btn btn--sm" to="/reglages/profil">Configurer GitHub</Link>
      </section>
    ) : null;
  }

  const { data } = result;
  const weeks = data.weeks || [];
  const monthLabels = [];
  let previousMonth = '';
  weeks.forEach((week, index) => {
    const firstDay = week.find(Boolean);
    const month = firstDay ? firstDay.date.slice(0, 7) : '';
    const label = month && month !== previousMonth
      ? new Intl.DateTimeFormat('fr', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))
      : '';
    monthLabels.push(<span key={index}>{label}</span>);
    if (month) previousMonth = month;
  });

  return (
    <section className={classes} style={style} aria-label="Calendrier des contributions GitHub">
      <div className="github-calendar-heading">
        <div>
          <strong>Contributions GitHub</strong>
          <span className="muted">{Number(data.totalContributions).toLocaleString('fr-FR')} contributions sur la dernière année</span>
        </div>
        <a href={`https://github.com/${encodeURIComponent(data.login)}`} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir le profil GitHub">
          <Icon name="open_in_new" size={18} />
        </a>
      </div>
      <div className="github-calendar-scroll">
        <div className="github-calendar-months" style={{ '--github-week-count': weeks.length }}>{monthLabels}</div>
        <div
          className="github-calendar-grid"
          role="img"
          aria-label={`${Number(data.totalContributions).toLocaleString('fr-FR')} contributions GitHub sur la dernière année`}
          style={{ '--github-week-count': weeks.length }}
        >
          {weeks.map((week, weekIndex) => (
            <div className="github-calendar-week" key={weekIndex}>
              {week.map((day) => (
                <span
                  key={day.date}
                  className={`github-calendar-day level-${Math.max(0, Math.min(4, Number(day.level) || 0))}`}
                  style={{ gridRow: new Date(`${day.date}T00:00:00Z`).getUTCDay() + 1 }}
                  title={contributionTitle(day)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="github-calendar-footer">
        <span className="muted">Activité GitHub agrégée · aucun dépôt ni code n’est affiché</span>
        <span className="github-calendar-legend" aria-hidden="true">
          <span className="level-0" />
          <span className="level-1" />
          <span className="level-2" />
          <span className="level-3" />
          <span className="level-4" />
        </span>
      </div>
    </section>
  );
}
