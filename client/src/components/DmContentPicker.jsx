import { useEffect, useState } from 'react';
import { Sheet } from './ui';
import { fetchGiphyGifs, fetchGiphyStickers } from '../services/giphy';

const EMOJI_GROUPS = [
  { label: 'Récents', icon: '🕘', items: [] },
  { label: 'Smileys', icon: '😀', items: '😀 😃 😄 😁 😆 😅 😂 🤣 🥲 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 🙂‍↕️ 😏 😒 🙂‍↔️ 😞 😔 😟 😕 🙁 ☹️ 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🫣 🤗 🫡 🤔 🫢 🤭 🫠 🤫 🤥 😶 😶‍🌫️ 😐 😑 😬 🫨 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 😵‍💫 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕'.split(' ') },
  { label: 'Personnes', icon: '🙋', items: '👋 🤚 🖐️ ✋ 🖖 🫱 🫲 🫳 🫴 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 🫵 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 🦾 🦿 🦵 🦶 👂 🦻 👃 🧠 🫀 🫁 🦷 🦴 👀 👁️ 👅 👄 🫦 👶 🧒 👦 👧 🧑 👨 👩 🧔 👱 🧓 👴 👵 🙍 🙎 🙅 🙆 💁 🙋 🧏 🙇 🤦 🤷 👮 🕵️ 💂 🥷 👷 🤴 👸 👳 👲 🧕 🤵 👰 🤰 🫃 🫄 🤱 👼 🎅 🤶 🧑‍🎄 🦸 🦹 🧙 🧚 🧛 🧜 🧝 🧞 🧟 💆 💇 🚶 🧍 🧎 🏃 💃 🕺 🕴️ 👯 🧖 🧗 🏋️ 🤸 ⛹️ 🤾 🏌️ 🏄 🚣 🏊 ⛷️ 🏂 🏇 🧘'.split(' ') },
  { label: 'Animaux', icon: '🐾', items: '🐵 🐒 🦍 🦧 🐶 🐕 🦮 🐕‍🦺 🐩 🐺 🦊 🦝 🐱 🐈 🐈‍⬛ 🦁 🐯 🐅 🐆 🐴 🫎 🫏 🐎 🦄 🦓 🦌 🦬 🐮 🐂 🐃 🐄 🐷 🐖 🐗 🐽 🐏 🐑 🐐 🐪 🐫 🦙 🦒 🐘 🦣 🦏 🦛 🐭 🐁 🐀 🐹 🐰 🐇 🐿️ 🦫 🦔 🦇 🐻 🐻‍❄️ 🐨 🐼 🦥 🦦 🦨 🦘 🦡 🐾 🦃 🐔 🐓 🐣 🐤 🐥 🐦 🐧 🕊️ 🦅 🦆 🦢 🦉 🦤 🪶 🦩 🦚 🦜 🪽 🐸 🐊 🐢 🦎 🐍 🐲 🐉 🦕 🦖 🐳 🐋 🐬 🦭 🐟 🐠 🐡 🦈 🐙 🐚 🪸 🪼 🦀 🦞 🦐 🦑 🦪 🐌 🦋 🐛 🐜 🐝 🪲 🐞 🦗 🪳 🕷️ 🕸️ 🦂 🦟 🪰 🪱 🦠 🌵 🎄 🌲 🌳 🌴 🪵 🌱 🌿 ☘️ 🍀 🎍 🪴 🎋 🍃 🍂 🍁 🪺 🪹 🍄'.split(' ') },
  { label: 'Nourriture', icon: '🍓', items: '🍇 🍈 🍉 🍊 🍋 🍋‍🟩 🍌 🍍 🥭 🍎 🍏 🍐 🍑 🍒 🍓 🫐 🥝 🍅 🫒 🥥 🥑 🍆 🥔 🥕 🌽 🌶️ 🫑 🥒 🥬 🥦 🧄 🧅 🥜 🫘 🌰 🫚 🫛 🍄 🥐 🥯 🍞 🥖 🥨 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🌭 🍔 🍟 🍕 🫓 🥪 🥙 🧆 🌮 🌯 🫔 🥗 🥘 🫕 🥫 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🦪 🍤 🍙 🍚 🍘 🍥 🥠 🥮 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🌰 🥛 🍼 ☕ 🫖 🍵 🧃 🥤 🧋 🍶 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🧉 🍾 🧊 🥄 🍴 🥣 🥡 🥢 🧂'.split(' ') },
  { label: 'Activités', icon: '⚽', items: '⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🎱 🪀 🏓 🏸 🏒 🏑 🥍 🏏 🪃 🥅 ⛳ 🪁 🏹 🎣 🤿 🥊 🥋 🎽 🛹 🛼 🛷 ⛸️ 🥌 🎿 ⛷️ 🏂 🏋️ 🤼 🤸 ⛹️ 🤺 🏌️ 🏇 🧘 🏄 🏊 🚣 🧗 🚴 🚵 🎪 🎭 🩰 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🪘 🎷 🎺 🎸 🪕 🎻 🪇 🪈 🎲 ♟️ 🎯 🎳 🎮 🕹️ 🧩 🪅 🪩 🪄 🎰'.split(' ') },
  { label: 'Voyages', icon: '🚗', items: '🚗 🚕 🚙 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🛻 🚚 🚛 🚜 🦽 🦼 🛴 🚲 🛵 🏍️ 🛺 🚨 🚔 🚍 🚘 🚖 🚡 🚠 🚟 🚃 🚋 🚞 🚝 🚄 🚅 🚈 🚂 ✈️ 🛫 🛬 🛩️ 💺 🚀 🛸 🚁 🛶 ⛵ 🚤 🛥️ 🛳️ ⛴️ 🚢 ⚓ 🛟 🪝 🗺️ 🧭 🏖️ 🏝️ 🏜️ 🏕️ ⛺ 🏞️ 🏟️ 🏛️ 🏗️ 🧱 🛖 🏘️ 🏚️ 🏠 🏡 🏢 🏣 🏥 🏦 🏨 🏩 🏪 🏫 🏬 🏭 🏯 🏰 💒 🗼 🗽 ⛪ 🕌 🛕 🕍 ⛩️ 🕋 ⛲ 🌁 🌃 🌄 🌅 🌆 🌇 🌉 🌌 🌠 🎇 🎆 🌈 🗾 🏔️ ⛰️ 🌋 🗻 🛤️ 🛣️ 🏙️ 🌍 🌎 🌏 🌐'.split(' ') },
  { label: 'Objets', icon: '💡', items: '⌚ 📱 📲 💻 ⌨️ 🖥️ 🖨️ 🖱️ 🖲️ 🕹️ 💽 💾 💿 📀 📼 📷 📸 📹 🎥 📽️ 🎞️ 📞 ☎️ 📟 📠 📺 📻 🎙️ 🎚️ 🎛️ 🧭 ⏱️ ⏲️ ⏰ 🕰️ ⌛ ⏳ 📡 🔋 🪫 🔌 💡 🔦 🕯️ 🧯 🛢️ 💸 💵 💴 💶 💷 🪙 💰 💳 🧾 💹 ✉️ 📧 📨 📩 📤 📥 📦 📫 📪 📬 📭 📮 📯 📜 📃 📄 📑 🧾 📊 📈 📉 🗒️ 🗓️ 📆 📅 📇 🗃️ 🗄️ 🗑️ 📁 📂 🗂️ 🗞️ 📰 📓 📔 📒 📕 📗 📘 📙 📚 📖 🔖 🧷 🔗 📎 🖇️ 📐 📏 🧮 📌 📍 ✂️ 🖊️ 🖋️ ✒️ 🖌️ 🖍️ 📝 ✏️ 🔍 🔎 🔏 🔐 🔒 🔓 ❤️‍🔥 🧡 💛 💚 💙 💜 🖤 🩶 🤍 🤎 💔 ❤️‍🩹 💟 💌 💣 🧸 🪆 🪅 🎁 🎈 🎀 🪄 🪅 🛍️ 🛒'.split(' ') },
  { label: 'Symboles', icon: '✨', items: '💯 🔥 💫 ⭐ 🌟 ✨ ⚡ ☄️ 💥 🎉 🎊 🎈 🎇 🎆 🧨 🎀 🎁 🏆 🥇 🥈 🥉 🏅 🎖️ 🏵️ 🎗️ 🎫 🎟️ 🎪 🎭 🖼️ 🎨 🧵 🪡 🧶 🪢 ✅ ☑️ ✔️ ❌ ❎ ➕ ➖ ➗ ✖️ ♾️ 💲 💱 ™️ ©️ ®️ 〰️ ➰ ➿ ❗ ❕ ❓ ❔ ‼️ ⁉️ ⚠️ 🚫 ⛔ 🔞 🔕 🔔 💬 💭 🗯️ ♻️ 🔃 🔄 🔁 🔂 ⏩ ⏪ ⏫ ⏬ ⏭️ ⏮️ ⏯️ ▶️ ◀️ 🔼 🔽 ⏸️ ⏹️ ⏺️ ⏏️ 🔀 🔇 🔈 🔉 🔊 📣 📢 📴 📵 🔋 🔌 🛜 📶 🔒 🔑 🗝️ 🛡️ ⚙️ 🧰 🧲 🧪 🧬 🔬 🔭 📡 🧫 🩺 💊 🩹 🩻 🩼 🚩 🏳️ 🏴 🏁 🏳️‍🌈 🏳️‍⚧️'.split(' ') },
  { label: 'Drapeaux', icon: '🏁', items: '🏁 🚩 🎌 🏴 🏳️ 🏳️‍🌈 🏳️‍⚧️ 🇨🇩 🇨🇬 🇨🇮 🇨🇲 🇫🇷 🇧🇪 🇨🇦 🇺🇸 🇬🇧 🇩🇪 🇪🇸 🇮🇹 🇵🇹 🇳🇱 🇨🇭 🇸🇳 🇲🇦 🇩🇿 🇹🇳 🇿🇦 🇰🇪 🇳🇬 🇬🇭 🇷🇼 🇺🇬 🇦🇴 🇧🇷 🇦🇷 🇲🇽 🇯🇵 🇰🇷 🇨🇳 🇮🇳 🇦🇺 🇳🇿 🇺🇦 🇵🇸 🇮🇱 🇸🇦 🇹🇷 🇪🇬 🇸🇪 🇳🇴 🇫🇮 🇮🇪 🇵🇱 🇷🇺'.split(' ') },
];

const ALL_EMOJIS = [...new Set(EMOJI_GROUPS.flatMap((group) => group.items))];
const EMOJI_RECENTS_KEY = 'xera-dm-recent-emojis';

function readRecentEmojis() {
  try {
    const value = JSON.parse(localStorage.getItem(EMOJI_RECENTS_KEY) || '[]');
    return Array.isArray(value) ? value.filter((emoji) => ALL_EMOJIS.includes(emoji)).slice(0, 32) : [];
  } catch {
    return [];
  }
}

export default function DmContentPicker({ mode, onClose, onSelect }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [emojiCategory, setEmojiCategory] = useState('Smileys');
  const [recentEmojis, setRecentEmojis] = useState(readRecentEmojis);
  const stickerMode = mode === 'sticker';

  function chooseEmoji(emoji) {
    const recent = [emoji, ...recentEmojis.filter((item) => item !== emoji)].slice(0, 32);
    setRecentEmojis(recent);
    try { localStorage.setItem(EMOJI_RECENTS_KEY, JSON.stringify(recent)); } catch { /* stockage facultatif */ }
    onSelect(emoji);
  }

  useEffect(() => {
    if (!['gif', 'sticker'].includes(mode)) return undefined;
    const controller = new AbortController();
    const term = query.trim();
    if (term.length === 1) {
      setItems([]);
      setLoading(false);
      setError('Saisis au moins deux caractères.');
      return () => controller.abort();
    }
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      const search = stickerMode ? fetchGiphyStickers : fetchGiphyGifs;
      search(term, { signal: controller.signal })
        .then((results) => setItems(results.slice(0, 24)))
        .catch((fetchError) => {
          if (!controller.signal.aborted) {
            setItems([]);
            setError(fetchError.message || 'GIPHY est momentanément indisponible.');
          }
        })
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, term ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, query, stickerMode]);

  if (mode === 'emoji') {
    const group = EMOJI_GROUPS.find((item) => item.label === emojiCategory);
    const visibleEmojis = emojiCategory === 'Récents'
      ? (recentEmojis.length ? recentEmojis : EMOJI_GROUPS.find((item) => item.label === 'Smileys').items.slice(0, 24))
      : group?.items || [];
    return (
      <Sheet open onClose={onClose} title="Émojis">
        <div className="dm-emoji-picker">
          <nav className="dm-emoji-categories" aria-label="Catégories d’émojis">
            {EMOJI_GROUPS.map((item) => (
              <button key={item.label} type="button" className={`dm-emoji-category${emojiCategory === item.label ? ' is-active' : ''}`} onClick={() => setEmojiCategory(item.label)} aria-label={item.label} aria-pressed={emojiCategory === item.label}>
                {item.icon}
              </button>
            ))}
          </nav>
          <div className="dm-emoji-grid" role="group" aria-label={`Émojis : ${emojiCategory}`}>
            {visibleEmojis.map((emoji, index) => (
              <button key={`${emoji}-${index}`} type="button" className="dm-emoji-option" onClick={() => chooseEmoji(emoji)} aria-label={`Insérer ${emoji}`}>
                {emoji}
              </button>
            ))}
          </div>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open onClose={onClose} title={stickerMode ? 'Stickers' : 'GIF GIPHY'}>
      <div className="dm-content-picker" aria-busy={loading}>
        <label className="field-label" htmlFor="dm-giphy-search">{stickerMode ? 'Rechercher un sticker' : 'Rechercher un GIF'}</label>
        <input id="dm-giphy-search" className="input" type="search" value={query} maxLength={50} placeholder="Ex. victoire, fusée…" onChange={(event) => setQuery(event.target.value)} autoFocus />
        <div className="giphy-attribution"><a href="https://giphy.com/" target="_blank" rel="noreferrer">Powered by <strong>GIPHY</strong></a></div>
        {loading && <p className="giphy-status" role="status">Chargement…</p>}
        {!loading && error && <p className="giphy-status is-error" role="alert">{error}</p>}
        {!loading && !error && items.length === 0 && <p className="giphy-status" role="status">{query ? 'Aucun résultat.' : 'Aucun contenu tendance disponible.'}</p>}
        {items.length > 0 && (
          <div className={`dm-content-grid${stickerMode ? ' is-stickers' : ''}`}>
            {items.map((item) => (
              <button key={item.id} type="button" className="dm-content-option" onClick={() => onSelect(item)} aria-label={`Envoyer ${item.title}`}>
                <img src={item.previewUrl} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
