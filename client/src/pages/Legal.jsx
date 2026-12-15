import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { LEGAL_DOCS, LEGAL_DOCS_EN } from '../lib/legal';
import { publisherRows } from '../lib/legal/publisher';
import { lang, translateMessage } from '../lib/i18n';

const DOCS = lang === 'en' ? LEGAL_DOCS_EN : LEGAL_DOCS;

/** Espaces insécables du français : « mot », 10 $, 1 000, n° 23, pourquoi ? */
function typography(text) {
  return text
    .replace(/(«|n°) /g, '$1\u00a0')
    .replace(/ (?=[»:;?!%$])/g, '\u00a0')
    .replace(/(\d) (?=\d{3}\b)/g, '$1\u00a0');
}

function TextLink({ href, children }) {
  if (href.startsWith('#')) return <Link to={href} replace>{children}</Link>;
  if (href.startsWith('/')) return <Link to={href}>{children}</Link>;
  return <a href={href}>{children}</a>;
}

/** Texte avec **gras** et [libellé](lien). */
function Inline({ text }) {
  return text.split(/(\*\*.+?\*\*|\[[^\]]+\]\([^)\s]+\))/).map((part, index) => {
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) return <TextLink key={index} href={link[2]}>{typography(link[1])}</TextLink>;
    if (part.startsWith('**')) return <strong key={index}>{typography(part.slice(2, -2))}</strong>;
    return typography(part);
  });
}

/** `wide` : sur petit écran, chaque ligne du tableau devient une fiche. */
function Table({ head, rows, wide }) {
  return (
    <table className={`legal-table${wide ? ' legal-table--wide' : ''}`}>
      <thead>
        <tr>{head.map((cell) => <th key={cell} scope="col">{typography(cell)}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={name}>
            <th scope="row">{typography(name)}</th>
            {cells.map((cell, index) => (
              <td key={head[index + 1]} data-label={typography(`${head[index + 1]} : `)}><Inline text={cell} /></td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Publisher() {
  return (
    <dl className="legal-publisher">
      {publisherRows().map(([label, value, href]) => (
        <div key={label}>
          <dt>{translateMessage(label)}</dt>
          <dd>{href ? <TextLink href={href}>{typography(value)}</TextLink> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Block({ block }) {
  if (typeof block === 'string') return <p><Inline text={block} /></p>;
  if (Array.isArray(block)) return <ul>{block.map((item) => <li key={item}><Inline text={item} /></li>)}</ul>;
  if (block.sub) return <h3>{typography(block.sub)}</h3>;
  if (block.publisher) return <Publisher />;
  return <Table {...block.table} />;
}

/** CGU, politique d'utilisation et politique de confidentialité (textes : lib/legal). */
export default function Legal({ doc }) {
  const { hash, key } = useLocation();
  const { path, icon, title, updated, intro, summary, sections } = DOCS.find((item) => item.slug === doc);

  useEffect(() => {
    if (!hash) return undefined;
    // Une image plus tard : Shell remonte en haut de page à chaque changement d'adresse.
    const frame = requestAnimationFrame(() => {
      const section = document.getElementById(hash.slice(1));
      section?.scrollIntoView();
      section?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, key]);

  return (
    <>
      <TopBar back title="Informations légales" />
      <main className="main legal">
        <nav className="tabs" aria-label="Textes légaux">
          {DOCS.map((item) => (
            <Link key={item.path} to={item.path} replace className={`tab${item.path === path ? ' is-active' : ''}`} aria-current={item.path === path ? 'page' : undefined}>
              {item.tab}
            </Link>
          ))}
        </nav>

        <header className="legal-head">
          <span className="legal-icon"><Icon name={icon} /></span>
          <h1>{title}</h1>
          <p className="legal-date">Version du {updated}</p>
          {lang === 'en' && <p className="legal-date">This is a translation. If it differs from the French version, the French version prevails.</p>}
          <p>{typography(intro)}</p>
        </header>

        <section className="card card--pad legal-summary">
          <h2>L’essentiel</h2>
          <ul>{summary.map((item) => <li key={item}>{typography(item)}</li>)}</ul>
          <p className="legal-date">Ce résumé aide à lire. Seul le texte complet ci-dessous fait foi.</p>
        </section>

        <details className="card legal-toc" open={window.matchMedia('(min-width: 720px)').matches}>
          <summary>Sommaire <Icon name="expand_more" /></summary>
          <ol>
            {sections.map((section) => (
              <li key={section.id}><Link to={`#${section.id}`} replace>{typography(section.title)}</Link></li>
            ))}
          </ol>
        </details>

        {sections.map((section, index) => (
          <section key={section.id}>
            <h2 id={section.id} tabIndex={-1}>{index + 1}. {typography(section.title)}</h2>
            {section.blocks.map((block, position) => <Block key={position} block={block} />)}
          </section>
        ))}
      </main>
    </>
  );
}
