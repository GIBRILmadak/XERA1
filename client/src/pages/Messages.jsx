import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { TopBar } from '../components/Shell';
import DmContentPicker from '../components/DmContentPicker';
import Icon from '../components/Icon';
import { Avatar, Button, EmptyState, IconButton, Sheet, Skeleton, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { playMobileFeedback, playMobileNotificationFeedback } from '../services/mobileFeedback';
import { createDmCallSession } from '../services/dmCalls';
import { displayName, timeAgo } from '../lib/format';
import { announceUnreadCountsChanged } from '../lib/unreadEvents';
import { clearShownNotifications } from '../services/webPush';
import { isGiphyMediaUrl } from '../services/giphy';
import {
  DM_ACCEPT,
  DM_EDIT_WINDOW_MS,
  DM_MAX_LENGTH,
  DM_REACTION_EMOJI,
  DM_REPORT_REASONS,
  deleteMessage,
  editMessage,
  fetchInbox,
  fetchMessages,
  fetchMessageReactions,
  hideConversation,
  loadPrivateMedia,
  lockReason,
  markRead,
  relationship,
  report,
  sendMessage,
  setBlocked,
  setMuted,
  subscribeMessages,
  toggleMessageReaction,
  trustedLegacyMediaUrl,
  typingChannel,
  validateAttachment,
} from '../services/dm';

// ================================================================ Boîte de réception

function previewText(c, meId) {
  const m = c.lastMessage;
  if (!m) return 'Nouvelle conversation';
  const mine = m.sender_id === meId ? 'Vous : ' : '';
  if (m.deleted_at) return `${mine}Message supprimé`;
  if (m.message_kind === 'gif') return `${mine}GIF`;
  if (m.message_kind === 'sticker') return `${mine}Sticker`;
  if (m.message_kind === 'location') return `${mine}Position partagée`;
  if (m.message_kind === 'voice') return `${mine}Message vocal`;
  if (m.body) return `${mine}${m.body}`;
  if (m.media_type === 'video') return `${mine}Vidéo`;
  if (m.media_type === 'image' || m.media_path || m.media_url) return `${mine}Photo`;
  return mine ? `${mine}…` : '…';
}

export function Inbox() {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async ({ markUnreadOnOpen = false } = {}) => {
    try {
      let list = await fetchInbox();
      if (markUnreadOnOpen) {
        const unreadConversations = list.filter((c) => c.unreadCount > 0);
        const results = await Promise.allSettled(unreadConversations.map((c) => markRead(c.id)));
        if (results.some((result) => result.status === 'fulfilled')) {
          try {
            list = await fetchInbox();
          } catch {
            const readIds = new Set(
              unreadConversations.filter((_, index) => results[index].status === 'fulfilled').map((c) => c.id),
            );
            list = list.map((c) => (readIds.has(c.id) ? { ...c, unreadCount: 0 } : c));
          }
        }
        announceUnreadCountsChanged();
      }
      setItems(list);
      setError('');
    } catch (e) {
      setItems((prev) => prev || []);
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load({ markUnreadOnOpen: true });
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 20000);
    return () => clearInterval(t);
  }, [load]);

  const list = (items || []).filter((c) => !q || displayName(c.other).toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <TopBar title="Messages" />
      <main className="main">
        <div className="input-wrap" style={{ marginBottom: 12 }}>
          <Icon name="search" />
          <input className="input" type="search" placeholder="Rechercher une conversation" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher une conversation" />
        </div>
        <div className="secure-note">
          <Icon name="lock" size={16} />
          Messages privés : visibles uniquement par les deux participants.
        </div>
        {error && (
          <div className="form-error" style={{ marginBottom: 12 }}>
            <Icon name="error" />
            <span>{error}</span>
          </div>
        )}
        {items === null ? (
          <div className="stack">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={64} radius={10} />
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState art="chat" animation="creative-team" icon="forum" title="Aucune conversation" text="Écrivez à un bâtisseur depuis son profil pour démarrer." />
        ) : (
          <div className="list">
            {list.map((c) => (
              <Link key={c.id} to={`/messages/${c.id}`} className="list-item inbox-item">
                <Avatar user={c.other} size={50} />
                <span className="grow" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
                  <span className="row" style={{ justifyContent: 'space-between', minWidth: 0 }}>
                    <UserName user={c.other} className="title grow" />
                    <span className={`time${c.unreadCount ? ' is-unread' : ''}`} style={{ flexShrink: 0 }}>{timeAgo(c.lastAt)}</span>
                  </span>
                  <span className="preview">
                    {c.lastMessage?.sender_id === user.id && !c.lastMessage?.deleted_at && (
                      <Icon name="done_all" size={16} className={`ticks${c.otherLastReadAt && Date.parse(c.otherLastReadAt) >= Date.parse(c.lastMessage.created_at) ? ' is-read' : ''}`} />
                    )}
                    <span className="sub grow" style={{ color: c.unreadCount ? 'var(--text)' : undefined, fontWeight: c.unreadCount ? 600 : 400 }}>
                      {previewText(c, user.id)}
                    </span>
                    {c.muted && <Icon name="notifications_off" size={16} className="muted" />}
                    {c.unreadCount > 0 && <span className="unread">{c.unreadCount}</span>}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </main>
    </>
  );
}

// ================================================================ Conversation

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === y.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

const hhmm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function PrivateMedia({ message, onOpen }) {
  const [url, setUrl] = useState(() => (message.media_path ? null : trustedLegacyMediaUrl(message.media_url)));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!message.media_path) return undefined;
    let alive = true;
    loadPrivateMedia(message.media_path)
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [message.media_path]);
  if (failed || (!message.media_path && !url)) return <div className="dm-media dm-media--missing"><Icon name="broken_image" /> Pièce jointe indisponible</div>;
  if (!url) return <div className="dm-media dm-media--loading"><span className="spinner" /></div>;
  if (message.media_type === 'audio') {
    const duration = Number(message.metadata?.duration_seconds);
    return (
      <div className="dm-audio-wrap">
        <audio className="dm-audio" src={url} controls preload="metadata" onClick={(e) => e.stopPropagation()} />
        {message.message_kind === 'voice' && Number.isFinite(duration) && <small>{Math.floor(duration / 60)}:{String(duration % 60).padStart(2, '0')}</small>}
      </div>
    );
  }
  if (message.media_type === 'video') return <video className="dm-media" src={url} controls playsInline preload="metadata" onClick={(e) => e.stopPropagation()} />;
  return (
    <button
      type="button"
      className="dm-media"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(url);
      }}
      aria-label="Agrandir la photo"
    >
      <img src={url} alt={message.media_name || 'Photo'} />
    </button>
  );
}

function RichMessageBody({ message, onOpen }) {
  const metadata = message.metadata || {};
  const mediaUrl = isGiphyMediaUrl(metadata.url) ? metadata.url : null;
  const latitude = Number(metadata.latitude);
  const longitude = Number(metadata.longitude);
  const validLocation = message.message_kind === 'location'
    && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;

  return (
    <>
      {(message.media_path || message.media_url) && <PrivateMedia message={message} onOpen={onOpen} />}
      {['gif', 'sticker'].includes(message.message_kind) && mediaUrl && (
        <a className={`dm-giphy-message${message.message_kind === 'sticker' ? ' is-sticker' : ''}`} href={mediaUrl} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
          <img src={mediaUrl} alt={metadata.title || (message.message_kind === 'sticker' ? 'Sticker' : 'GIF')} loading="lazy" />
          <small>GIPHY</small>
        </a>
      )}
      {validLocation && (
        <a
          className="dm-location-message"
          href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="dm-location-message__icon"><Icon name="location_on" /></span>
          <span><strong>{metadata.label || 'Position partagée'}</strong><small>Ouvrir la carte · OpenStreetMap</small></span>
          <Icon name="open_in_new" />
        </a>
      )}
      {message.body && <span className="dm-message-text">{message.body}</span>}
    </>
  );
}

export function Conversation() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [other, setOther] = useState(null);
  const [meta, setMeta] = useState({ muted: false, otherLastReadAt: null });
  const [rel, setRel] = useState({ blockedByMe: false, blockedMe: false, canMessage: true, restricted: false });
  const [messages, setMessages] = useState(null);
  const [reactions, setReactions] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [sending, setSending] = useState(false);
  const [typingUntil, setTypingUntil] = useState(0);
  const [actionsFor, setActionsFor] = useState(null);
  const [pickerMode, setPickerMode] = useState(null);
  const [reactionFor, setReactionFor] = useState(null);
  const [locating, setLocating] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [voiceDuration, setVoiceDuration] = useState(0);
  const [callState, setCallState] = useState('idle');
  const [incomingCall, setIncomingCall] = useState(null);
  const [callKind, setCallKind] = useState('audio');
  const [localCallStream, setLocalCallStream] = useState(null);
  const [remoteCallStream, setRemoteCallStream] = useState(null);
  const [callMuted, setCallMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [callError, setCallError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportFor, setReportFor] = useState(undefined);
  const [viewer, setViewer] = useState(null);
  const end = useRef();
  const typing = useRef(null);
  const fileInput = useRef();
  const textarea = useRef();
  const recorderRef = useRef(null);
  const recorderStreamRef = useRef(null);
  const recorderStartedAt = useRef(0);
  const recorderTimerRef = useRef(null);
  const discardRecordingRef = useRef(false);
  const callSessionRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const byId = useMemo(() => Object.fromEntries((messages || []).map((m) => [m.id, m])), [messages]);
  const reactionsByMessage = useMemo(() => {
    const grouped = new Map();
    reactions.forEach((reaction) => {
      const entries = grouped.get(reaction.message_id) || new Map();
      const entry = entries.get(reaction.emoji) || { emoji: reaction.emoji, count: 0, mine: false };
      entry.count += 1;
      entry.mine ||= reaction.user_id === user.id;
      entries.set(reaction.emoji, entry);
      grouped.set(reaction.message_id, entries);
    });
    return grouped;
  }, [reactions, user.id]);
  const locked = lockReason(rel);

  useEffect(() => {
    const session = createDmCallSession({
      conversationId: id,
      userId: user.id,
      onState: (next) => {
        setCallState(next);
        if (next === 'idle') {
          setCallMuted(false);
          setCameraEnabled(true);
          setCallError('');
        }
      },
      onIncoming: setIncomingCall,
      onLocalStream: setLocalCallStream,
      onRemoteStream: setRemoteCallStream,
      onError: (error) => {
        const message = error?.message || 'La connexion de l’appel a échoué.';
        setCallError(message);
        toastRef.current('error', 'Appel interrompu', message);
      },
    });
    callSessionRef.current = session;
    void session.listen().catch(() => {});
    return () => {
      callSessionRef.current = null;
      void session.close();
    };
  }, [id, user.id]);

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localCallStream;
  }, [localCallStream]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteCallStream;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteCallStream;
  }, [remoteCallStream]);

  const incomingCallId = incomingCall?.id;
  useEffect(() => {
    if (incomingCallId) playMobileNotificationFeedback('incoming-call');
  }, [incomingCallId]);

  useEffect(() => () => {
    clearInterval(recorderTimerRef.current);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      discardRecordingRef.current = true;
      recorder.stop();
    }
    recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const upsert = useCallback((row) => {
    setMessages((list) => {
      if (!list) return list;
      const i = list.findIndex((m) => m.id === row.id);
      if (i === -1) return [...list, row];
      const copy = list.slice();
      copy[i] = { ...copy[i], ...row };
      return copy;
    });
  }, []);

  // Chargement + temps réel
  useEffect(() => {
    let alive = true;
    setMessages(null);
    setReactions([]);
    fetchInbox()
      .then((list) => {
        const c = list.find((x) => x.id === id);
        if (!alive || !c) return;
        setOther(c.other);
        setMeta({ muted: c.muted, otherLastReadAt: c.otherLastReadAt });
        relationship(c.other?.id).then((r) => alive && setRel(r));
      })
      .catch(() => {});
    fetchMessages(id)
      .then((r) => {
        if (!alive) return;
        setMessages(r.messages);
        setHasMore(r.hasMore);
      })
      .catch((e) => {
        if (alive) setMessages([]);
        toast('error', 'Conversation indisponible', e.message);
      });
    fetchMessageReactions(id)
      .then((rows) => alive && setReactions(rows))
      .catch(() => {});
    markRead(id).then(announceUnreadCountsChanged).catch(() => {});
    clearShownNotifications(`dm:${id}`);
    const unsub = subscribeMessages(id, {
      onInsert: (row) => {
        upsert(row);
        if (row.sender_id !== user.id) {
          setTypingUntil(0);
          if (!meta.muted) playMobileNotificationFeedback('incoming-message');
          markRead(id).then(announceUnreadCountsChanged).catch(() => {});
        }
      },
      onUpdate: upsert,
      onReaction: (row, eventType) => {
        if (!row?.message_id) return;
        setReactions((current) => {
          if (eventType === 'DELETE') return current.filter((item) => item.id !== row.id && !(item.message_id === row.message_id && item.user_id === row.user_id && item.emoji === row.emoji));
          if (current.some((item) => item.id === row.id || (item.message_id === row.message_id && item.user_id === row.user_id && item.emoji === row.emoji))) return current;
          return [...current, row];
        });
      },
    });
    typing.current = typingChannel(id, user.id, () => setTypingUntil(Date.now() + 4500));
    return () => {
      alive = false;
      unsub();
      typing.current?.close();
    };
  }, [id, user.id, upsert, toast, meta.muted]);

  // Accusés de lecture : rafraîchis régulièrement depuis la boîte de réception.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      fetchInbox()
        .then((list) => {
          const c = list.find((x) => x.id === id);
          if (c) setMeta((m) => ({ ...m, otherLastReadAt: c.otherLastReadAt }));
        })
        .catch(() => {});
    }, 15000);
    return () => clearInterval(t);
  }, [id]);

  useEffect(() => {
    if (!typingUntil) return undefined;
    const t = setTimeout(() => setTypingUntil(0), Math.max(0, typingUntil - Date.now()));
    return () => clearTimeout(t);
  }, [typingUntil]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages?.length]);

  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      return undefined;
    }
    const u = URL.createObjectURL(file);
    setFilePreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  async function loadOlder() {
    const first = messages?.[0];
    if (!first) return;
    try {
      const r = await fetchMessages(id, { before: first.created_at });
      setMessages((list) => [...r.messages, ...list]);
      setHasMore(r.hasMore);
    } catch (e) {
      toast('error', 'Chargement impossible', e.message);
    }
  }

  async function toggleVoiceRecording() {
    const current = recorderRef.current;
    if (voiceProcessing || sending || file || (current && current.state === 'inactive')) return;
    if (current && current.state !== 'inactive') {
      current.stop();
      setRecording(false);
      setVoiceProcessing(true);
      clearInterval(recorderTimerRef.current);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('error', 'Message vocal indisponible', 'Cet appareil ou navigateur ne permet pas l’enregistrement audio.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorderStreamRef.current = stream;
      const mimeTypes = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const preferredType = mimeTypes.find((type) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(type));
      let recorder;
      if (preferredType) {
        try { recorder = new MediaRecorder(stream, { mimeType: preferredType }); } catch { /* essaie le format natif */ }
      }
      recorder ||= new MediaRecorder(stream);
      const chunks = [];
      let recorderFailed = false;
      discardRecordingRef.current = false;
      setVoiceProcessing(false);
      recorderStartedAt.current = Date.now();
      recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
      recorder.onerror = () => {
        recorderFailed = true;
        setRecording(false);
        setVoiceProcessing(true);
        toast('error', 'Enregistrement interrompu', 'Réessaie d’enregistrer ton message vocal.');
      };
      recorder.onstop = () => {
        const elapsedSeconds = (Date.now() - recorderStartedAt.current) / 1000;
        const duration = Math.min(180, Math.round(elapsedSeconds));
        const rawType = recorder.mimeType || chunks[0]?.type || preferredType || '';
        const mimeType = String(rawType).split(';')[0].trim().toLowerCase();
        try {
          if (!discardRecordingRef.current && !recorderFailed) {
            if (elapsedSeconds < 1) {
              toast('info', 'Message vocal trop court', 'Enregistre au moins une seconde avant de l’envoyer.');
            } else if (!chunks.length) {
              toast('error', 'Aucun son enregistré', 'Vérifie l’autorisation du micro, puis réessaie.');
            } else if (!['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/wav'].includes(mimeType)) {
              toast('error', 'Format audio non pris en charge', 'Ton appareil a fourni un format audio incompatible. Réessaie après avoir mis l’application à jour.');
            } else {
              const extension = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }[mimeType];
              const recorded = new File(chunks, `message-vocal-${Date.now()}.${extension}`, { type: mimeType });
              const problem = validateAttachment(recorded);
              if (problem) toast('error', 'Message vocal refusé', problem);
              else {
                setFile(recorded);
                setVoiceDuration(Math.max(1, duration));
              }
            }
          }
        } finally {
          stream.getTracks().forEach((track) => track.stop());
          if (recorderRef.current === recorder) recorderRef.current = null;
          if (recorderStreamRef.current === stream) recorderStreamRef.current = null;
          clearInterval(recorderTimerRef.current);
          setRecording(false);
          setVoiceProcessing(false);
          setRecordElapsed(0);
        }
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecordElapsed(0);
      recorderTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recorderStartedAt.current) / 1000);
        setRecordElapsed(elapsed);
        if (elapsed >= 180 && recorder.state !== 'inactive') {
          recorder.stop();
          setRecording(false);
          setVoiceProcessing(true);
          clearInterval(recorderTimerRef.current);
        }
      }, 250);
    } catch (error) {
      recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
      recorderStreamRef.current = null;
      recorderRef.current = null;
      setRecording(false);
      setVoiceProcessing(false);
      toast('error', 'Micro indisponible', error?.name === 'NotAllowedError' ? 'Autorise le micro dans les réglages de ton appareil.' : 'Impossible de démarrer l’enregistrement vocal.');
    }
  }

  function cancelVoiceRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    discardRecordingRef.current = true;
    clearInterval(recorderTimerRef.current);
    setRecording(false);
    setVoiceProcessing(true);
    recorder.stop();
  }

  function pickFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const problem = validateAttachment(f);
    if (problem) {
      toast('error', 'Pièce jointe refusée', problem);
      return;
    }
    setFile(f);
  }

  async function submit(e) {
    e?.preventDefault();
    if (sending || locked || recording || voiceProcessing) return;
    const body = text.trim();
    if (editing) {
      if (!body) return;
      setSending(true);
      try {
        const row = await editMessage(editing.id, body);
        upsert({ ...editing, ...(row || {}), body, edited_at: row?.edited_at || new Date().toISOString() });
        setEditing(null);
        setText('');
      } catch (err) {
        toast('error', 'Modification impossible', err.message);
      } finally {
        setSending(false);
      }
      return;
    }
    if (!body && !file) return;
    const isVoice = file?.type?.startsWith('audio/');
    setSending(true);
    try {
      const row = await sendMessage({
        conversationId: id,
        senderId: user.id,
        body,
        replyToId: replyTo?.id,
        file,
        messageKind: isVoice ? 'voice' : undefined,
        metadata: isVoice ? { duration_seconds: voiceDuration } : {},
      });
      upsert(row);
      playMobileFeedback('message-sent');
      setText('');
      setFile(null);
      setVoiceDuration(0);
      setReplyTo(null);
    } catch (err) {
      toast('error', isVoice ? 'Message vocal non envoyé' : 'Message non envoyé', err.message);
    } finally {
      setSending(false);
      textarea.current?.focus();
    }
  }

  function insertEmoji(emoji) {
    const input = textarea.current;
    const start = input?.selectionStart ?? text.length;
    const finish = input?.selectionEnd ?? start;
    const next = `${text.slice(0, start)}${emoji}${text.slice(finish)}`;
    setText(next);
    setPickerMode(null);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  async function sendGiphyContent(item) {
    if (!item || sending || locked || recording) return;
    setSending(true);
    try {
      const row = await sendMessage({
        conversationId: id,
        senderId: user.id,
        replyToId: replyTo?.id,
        messageKind: pickerMode,
        metadata: { giphy_id: item.id, url: item.gifUrl, title: item.title },
      });
      upsert(row);
      playMobileFeedback('message-sent');
      setReplyTo(null);
      setPickerMode(null);
    } catch (err) {
      toast('error', 'Envoi impossible', err.message);
    } finally {
      setSending(false);
    }
  }

  async function shareLocation() {
    if (locating || sending || locked || recording) return;
    if (!Capacitor.isNativePlatform() && !navigator.geolocation) {
      toast('error', 'Localisation indisponible', 'Ton appareil ne permet pas le partage de position ici.');
      return;
    }
    setLocating(true);
    try {
      const position = Capacitor.isNativePlatform()
        ? await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 })
        : await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }));
      const { latitude, longitude } = position.coords;
      const row = await sendMessage({
        conversationId: id,
        senderId: user.id,
        replyToId: replyTo?.id,
        messageKind: 'location',
        metadata: {
          latitude: Number(latitude.toFixed(5)),
          longitude: Number(longitude.toFixed(5)),
          label: 'Ma position actuelle',
        },
      });
      upsert(row);
      playMobileFeedback('message-sent');
      setReplyTo(null);
    } catch (error) {
      toast('error', 'Localisation indisponible', error?.code === 1 || error?.code === error?.PERMISSION_DENIED ? 'Autorise la localisation dans les réglages de ton appareil.' : 'Impossible de déterminer ou d’envoyer ta position. Réessaie dans un instant.');
    } finally {
      setLocating(false);
    }
  }

  async function reactToMessage(message, emoji) {
    if (!message || message.deleted_at) return;
    setReactionFor(null);
    try {
      const added = await toggleMessageReaction(message.id, emoji, id, user.id);
      setReactions((current) => {
        const existing = current.some((row) => row.message_id === message.id && row.user_id === user.id && row.emoji === emoji);
        if (added && !existing) return [...current, { id: `pending:${message.id}:${emoji}`, conversation_id: id, message_id: message.id, user_id: user.id, emoji, created_at: new Date().toISOString() }];
        if (!added && existing) return current.filter((row) => !(row.message_id === message.id && row.user_id === user.id && row.emoji === emoji));
        return current;
      });
    } catch (err) {
      toast('error', 'Réaction non envoyée', err.message);
    }
  }

  async function startCall(kind) {
    if (locked || !other?.id || callState !== 'idle') return;
    setCallKind(kind);
    setCallError('');
    try {
      await callSessionRef.current?.start(other.id, kind);
    } catch (error) {
      toast('error', kind === 'video' ? 'Appel vidéo impossible' : 'Appel audio impossible', error.message);
    }
  }

  async function acceptCall() {
    setCallKind(incomingCall?.kind || 'audio');
    setCallError('');
    await callSessionRef.current?.accept();
  }

  function toggleCallMute() {
    const next = !callMuted;
    callSessionRef.current?.setMuted(next);
    setCallMuted(next);
  }

  function toggleCamera() {
    const next = !cameraEnabled;
    callSessionRef.current?.setCameraEnabled(next);
    setCameraEnabled(next);
  }

  async function doDelete(m) {
    setActionsFor(null);
    try {
      await deleteMessage(m.id);
      upsert({ ...m, deleted_at: new Date().toISOString(), body: null, media_path: null, media_url: null });
    } catch (err) {
      toast('error', 'Suppression impossible', err.message);
    }
  }

  async function toggleMute() {
    setMenuOpen(false);
    try {
      await setMuted(id, !meta.muted);
      setMeta((m) => ({ ...m, muted: !m.muted }));
      toast('success', meta.muted ? 'Notifications réactivées' : 'Notifications coupées');
    } catch (err) {
      toast('error', 'Action impossible', err.message);
    }
  }

  async function hide() {
    setMenuOpen(false);
    try {
      await hideConversation(id);
      toast('success', 'Conversation masquée', 'Elle réapparaîtra au prochain message.');
      navigate('/messages', { replace: true });
    } catch (err) {
      toast('error', 'Action impossible', err.message);
    }
  }

  async function toggleBlock() {
    setMenuOpen(false);
    if (!other?.id) return;
    const next = !rel.blockedByMe;
    if (next && !window.confirm(`Bloquer ${displayName(other)} ? Vous ne recevrez plus ses messages.`)) return;
    try {
      await setBlocked(other.id, next);
      setRel(await relationship(other.id));
      toast('success', next ? 'Utilisateur bloqué' : 'Utilisateur débloqué');
    } catch (err) {
      toast('error', 'Action impossible', err.message);
    }
  }

  const canEdit = (m) => m.sender_id === user.id && !m.deleted_at && m.body && Date.now() - Date.parse(m.created_at) < DM_EDIT_WINDOW_MS;
  const isTyping = typingUntil > Date.now();

  let lastDay = '';
  return (
    <>
      <TopBar
        back="/messages"
        title={
          other ? (
            <Link to={`/u/${other.id}`} className="row" style={{ gap: 10, minWidth: 0 }}>
              <Avatar user={other} size={34} />
              <span style={{ display: 'grid', minWidth: 0 }}>
                <UserName user={other} />
                <span className={`chat-sub${isTyping ? ' is-typing' : ''}`}>{isTyping ? 'écrit…' : meta.muted ? 'Notifications coupées' : 'Conversation privée'}</span>
              </span>
            </Link>
          ) : (
            'Conversation'
          )
        }
        actions={(
          <div className="dm-header-actions">
            <IconButton icon="call" label="Appel audio" disabled={!other?.id || Boolean(locked) || callState !== 'idle'} onClick={() => startCall('audio')} />
            <IconButton icon="video_call" label="Appel vidéo" disabled={!other?.id || Boolean(locked) || callState !== 'idle'} onClick={() => startCall('video')} />
            <IconButton icon="more_vert" label="Options de la conversation" onClick={() => setMenuOpen(true)} />
          </div>
        )}
      />
      {incomingCall && callState === 'idle' && (
        <Sheet open onClose={() => callSessionRef.current?.reject()} title={incomingCall.kind === 'video' ? 'Appel vidéo entrant' : 'Appel audio entrant'}>
          <div className="dm-incoming-call">
            <Avatar user={other} size={76} />
            <strong>{displayName(other)}</strong>
            <span>{incomingCall.kind === 'video' ? 'Appelle en vidéo…' : 'Appelle…'}</span>
            <div className="dm-call-actions">
              <button type="button" className="dm-call-control is-danger" onClick={() => callSessionRef.current?.reject()} aria-label="Refuser l’appel"><Icon name="call_end" /></button>
              <button type="button" className="dm-call-control is-accept" onClick={acceptCall} aria-label="Accepter l’appel"><Icon name={incomingCall.kind === 'video' ? 'videocam' : 'call'} /></button>
            </div>
          </div>
        </Sheet>
      )}
      {callState !== 'idle' && (
        <Sheet open onClose={() => callSessionRef.current?.hangup()} title={callKind === 'video' ? 'Appel vidéo' : 'Appel audio'}>
          <div className={`dm-call-screen${callKind === 'video' ? ' is-video' : ''}`}>
            {callKind === 'video' ? (
              <>
                <video ref={remoteVideoRef} className="dm-call-remote-video" autoPlay muted playsInline />
                <video ref={localVideoRef} className="dm-call-local-video" autoPlay muted playsInline />
                {!remoteCallStream && <div className="dm-call-placeholder"><Avatar user={other} size={76} /><strong>{displayName(other)}</strong></div>}
              </>
            ) : (
              <div className="dm-call-placeholder">
                <Avatar user={other} size={88} />
                <strong>{displayName(other)}</strong>
                <span>{callState === 'ringing' ? 'Appel en cours…' : callState === 'connected' ? 'Appel connecté' : 'Connexion…'}</span>
              </div>
            )}
            <audio ref={remoteAudioRef} autoPlay playsInline />
            {callError && <p className="dm-call-error" role="status">{callError}</p>}
            <div className="dm-call-actions">
              <button type="button" className={`dm-call-control${callMuted ? ' is-active' : ''}`} onClick={toggleCallMute} aria-label={callMuted ? 'Activer le micro' : 'Couper le micro'}><Icon name={callMuted ? 'mic_off' : 'mic'} /></button>
              {callKind === 'video' && <button type="button" className={`dm-call-control${!cameraEnabled ? ' is-active' : ''}`} onClick={toggleCamera} aria-label={cameraEnabled ? 'Couper la caméra' : 'Activer la caméra'}><Icon name={cameraEnabled ? 'videocam' : 'videocam_off'} /></button>}
              <button type="button" className="dm-call-control is-danger" onClick={() => callSessionRef.current?.hangup()} aria-label="Raccrocher"><Icon name="call_end" /></button>
            </div>
          </div>
        </Sheet>
      )}
      <div className={`chat${file || replyTo || editing || voiceProcessing ? ' has-composer-context' : ''}`}>
        <div className="chat-log">
          {hasMore && (
            <Button size="sm" variant="ghost" onClick={loadOlder} style={{ alignSelf: 'center' }}>
              Messages précédents
            </Button>
          )}
          {messages === null ? (
            <Skeleton height={40} width="60%" radius={14} />
          ) : messages.length === 0 ? (
          <EmptyState art="chat" animation="creative-team" icon="waving_hand" title="Dites bonjour" text="Présentez-vous et parlez de vos projets." />
          ) : (
            messages.map((m, idx) => {
              const day = dayLabel(m.created_at);
              const showDay = day !== lastDay;
              lastDay = day;
              const mine = m.sender_id === user.id;
              const prev = messages[idx - 1];
              // Bulles consécutives du même auteur (moins de 5 min) : regroupées, sans pointe.
              const cont = !showDay && prev && prev.sender_id === m.sender_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60000;
              const read = mine && meta.otherLastReadAt && Date.parse(meta.otherLastReadAt) >= Date.parse(m.created_at);
              const quoted = m.reply_to_id ? byId[m.reply_to_id] : null;
              return (
                <div key={m.id} style={{ display: 'contents' }}>
                  {showDay && <span className="chat-day">{day}</span>}
                  <div
                    className={`bubble${mine ? ' is-me' : ''}${cont ? ' is-cont' : ''}${m.deleted_at ? ' is-deleted' : ''}`}
                    onClick={() => !m.deleted_at && setActionsFor(m)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!m.deleted_at) setActionsFor(m);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && !m.deleted_at && setActionsFor(m)}
                  >
                    {m.reply_to_id && (
                      <span className="bubble-quote">
                        {quoted ? (quoted.deleted_at ? 'Message supprimé' : quoted.body || 'Pièce jointe') : 'Message précédent'}
                      </span>
                    )}
                    {m.deleted_at ? (
                      <em>Message supprimé</em>
                    ) : (
                      <RichMessageBody message={m} onOpen={setViewer} />
                    )}
                    <span className="bubble-meta">
                      {m.edited_at && !m.deleted_at && <em>modifié</em>}
                      {hhmm(m.created_at)}
                      {mine && !m.deleted_at && (
                        <Icon name="done_all" size={16} className={`ticks${read ? ' is-read' : ''}`} label={read ? 'Lu' : 'Envoyé'} />
                      )}
                    </span>
                  </div>
                  {!m.deleted_at && reactionsByMessage.get(m.id)?.size > 0 && (
                    <div className={`dm-reactions${mine ? ' is-mine' : ''}`} aria-label="Réactions">
                      {[...reactionsByMessage.get(m.id).values()].map((reaction) => (
                        <button
                          key={reaction.emoji}
                          type="button"
                          className={`dm-reaction${reaction.mine ? ' is-selected' : ''}`}
                          aria-pressed={reaction.mine}
                          aria-label={`${reaction.emoji}, ${reaction.count} réaction${reaction.count === 1 ? '' : 's'}`}
                          onClick={(event) => { event.stopPropagation(); reactToMessage(m, reaction.emoji); }}
                        >
                          <span>{reaction.emoji}</span><small>{reaction.count}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={end} />
        </div>

        <div className="composer">
          {locked ? (
            <div className="composer-locked">
              <Icon name="block" />
              <span className="grow">{locked}</span>
              {rel.blockedByMe && (
                <Button size="sm" onClick={toggleBlock}>
                  Débloquer
                </Button>
              )}
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="composer-stack">
                {(replyTo || editing) && (
                  <div className="composer-context">
                    <Icon name={editing ? 'edit' : 'reply'} size={18} />
                    <span className="grow">
                      <strong>{editing ? 'Modifier le message' : `Réponse à ${replyTo.sender_id === user.id ? 'vous' : displayName(other)}`}</strong>
                      <span>{(editing || replyTo).body || 'Pièce jointe'}</span>
                    </span>
                    <IconButton
                      icon="close"
                      label="Annuler"
                      type="button"
                      onClick={() => {
                        setReplyTo(null);
                        if (editing) setText('');
                        setEditing(null);
                      }}
                    />
                  </div>
                )}
                {file && (
                  <div className="composer-context">
                    {file.type.startsWith('audio/') ? <Icon name="graphic_eq" /> : file.type.startsWith('video/') ? <Icon name="movie" /> : <img src={filePreview || ''} alt="" className="composer-thumb" />}
                    <span className="grow">
                      <strong>{file.type.startsWith('audio/') ? 'Message vocal' : file.type.startsWith('video/') ? 'Vidéo' : 'Photo'}</strong>
                      <span>{file.type.startsWith('audio/') ? `${Math.floor(voiceDuration / 60)}:${String(voiceDuration % 60).padStart(2, '0')} · ${(file.size / 1024 / 1024).toFixed(1)} Mo` : `${(file.size / 1024 / 1024).toFixed(1)} Mo · pièce jointe privée`}</span>
                      {file.type.startsWith('audio/') && <audio className="dm-audio dm-audio-preview" src={filePreview || undefined} controls preload="metadata" aria-label="Écouter le message vocal avant envoi" />}
                    </span>
                    <IconButton icon="close" label="Retirer la pièce jointe" type="button" onClick={() => { setFile(null); setVoiceDuration(0); }} />
                  </div>
                )}
                {!editing && (
                  <div className={`dm-composer-tools${recording ? ' is-recording' : ''}${voiceProcessing ? ' is-processing' : ''}`} aria-label="Ajouter au message">
                    {recording ? (
                      <>
                        <button type="button" className="dm-recording-stop" onClick={toggleVoiceRecording} aria-label="Arrêter l’enregistrement vocal" title="Arrêter l’enregistrement">
                          <span className="dm-recording-stop__glyph" aria-hidden="true" />
                        </button>
                        <span className="dm-recording-label">Enregistrement vocal</span>
                        <span className="dm-recording-status" role="status"><i aria-hidden="true" />{Math.floor(recordElapsed / 60)}:{String(recordElapsed % 60).padStart(2, '0')} / 3:00</span>
                        <button type="button" className="dm-recording-cancel" onClick={cancelVoiceRecording}>Annuler</button>
                      </>
                    ) : voiceProcessing ? (
                      <span className="dm-recording-status is-processing" role="status"><span className="spinner" />Préparation du vocal…</span>
                    ) : (
                      <>
                        <button type="button" className="dm-composer-tool" onClick={() => setPickerMode('emoji')} aria-label="Insérer un émoji"><span>😊</span></button>
                        <button type="button" className="dm-composer-tool" onClick={() => setPickerMode('gif')} aria-label="Envoyer un GIF GIPHY"><strong>GIF</strong></button>
                        <button type="button" className="dm-composer-tool" onClick={() => setPickerMode('sticker')} aria-label="Envoyer un sticker"><Icon name="auto_awesome" /></button>
                        <button type="button" className="dm-composer-tool" onClick={shareLocation} disabled={locating || sending} aria-label="Partager ma position"><Icon name={locating ? 'progress_activity' : 'location_on'} /></button>
                        <button type="button" className="dm-composer-tool" onClick={toggleVoiceRecording} disabled={sending || Boolean(file)} aria-label="Enregistrer un message vocal"><Icon name="mic" /></button>
                      </>
                    )}
                  </div>
                )}
                <div className="composer-row">
                  {!editing && (
                    <IconButton icon="attach_file" label="Joindre une photo ou une vidéo" type="button" disabled={recording || voiceProcessing} onClick={() => fileInput.current?.click()} />
                  )}
                  <input ref={fileInput} type="file" accept={DM_ACCEPT} hidden onChange={pickFile} />
                  <textarea
                    ref={textarea}
                    className="textarea"
                    rows={1}
                    placeholder={editing ? 'Modifier le message' : 'Votre message'}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      typing.current?.notify();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) submit(e);
                    }}
                    aria-label="Votre message"
                    maxLength={DM_MAX_LENGTH}
                    disabled={recording || voiceProcessing || sending}
                  />
                  <button type="submit" className="send-btn" data-feedback="none" disabled={recording || voiceProcessing || sending || (!text.trim() && !file)} aria-label="Envoyer">
                    {sending ? <span className="spinner" /> : <Icon name={editing ? 'check' : 'send'} filled />}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      <Sheet open={Boolean(actionsFor)} onClose={() => setActionsFor(null)} title="Message">
        {actionsFor && (
          <div className="list">
            <button
              className="list-item"
              onClick={() => {
                setReplyTo(actionsFor);
                setEditing(null);
                setActionsFor(null);
                textarea.current?.focus();
              }}
            >
              <Icon name="reply" /> <span className="grow">Répondre</span>
            </button>
            {actionsFor.body && (
              <button
                className="list-item"
                onClick={() => {
                  navigator.clipboard?.writeText(actionsFor.body).then(() => toast('success', 'Message copié'));
                  setActionsFor(null);
                }}
              >
                <Icon name="content_copy" /> <span className="grow">Copier</span>
              </button>
            )}
            {!actionsFor.deleted_at && (
              <button className="list-item" onClick={() => { setReactionFor(actionsFor); setActionsFor(null); }}>
                <Icon name="add_reaction" /> <span className="grow">Réagir</span>
              </button>
            )}
            {canEdit(actionsFor) && (
              <button
                className="list-item"
                onClick={() => {
                  setEditing(actionsFor);
                  setReplyTo(null);
                  setText(actionsFor.body || '');
                  setActionsFor(null);
                  textarea.current?.focus();
                }}
              >
                <Icon name="edit" /> <span className="grow">Modifier</span>
              </button>
            )}
            {actionsFor.sender_id === user.id ? (
              <button className="list-item" onClick={() => doDelete(actionsFor)} style={{ color: 'var(--failure)' }}>
                <Icon name="delete" /> <span className="grow">Supprimer pour tout le monde</span>
              </button>
            ) : (
              <button
                className="list-item"
                onClick={() => {
                  setReportFor(actionsFor);
                  setActionsFor(null);
                }}
              >
                <Icon name="flag" /> <span className="grow">Signaler ce message</span>
              </button>
            )}
          </div>
        )}
      </Sheet>

      {reactionFor && (
        <Sheet open onClose={() => setReactionFor(null)} title="Ajouter une réaction">
          <div className="dm-emoji-grid dm-reaction-picker" role="group" aria-label="Choisir une réaction">
            {DM_REACTION_EMOJI.map((emoji) => (
              <button key={emoji} type="button" className="dm-emoji-option" onClick={() => reactToMessage(reactionFor, emoji)} aria-label={`Réagir avec ${emoji}`}>
                {emoji}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {pickerMode && <DmContentPicker mode={pickerMode} onClose={() => setPickerMode(null)} onSelect={pickerMode === 'emoji' ? insertEmoji : sendGiphyContent} />}

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Conversation">
        <div className="list">
          {other && (
            <Link className="list-item" to={`/u/${other.id}`}>
              <Icon name="person" /> <span className="grow">Voir le profil</span>
            </Link>
          )}
          <button className="list-item" onClick={toggleMute}>
            <Icon name={meta.muted ? 'notifications_active' : 'notifications_off'} />
            <span className="grow">{meta.muted ? 'Réactiver les notifications' : 'Couper les notifications'}</span>
          </button>
          <button className="list-item" onClick={hide}>
            <Icon name="visibility_off" /> <span className="grow">Masquer la conversation</span>
          </button>
          <button
            className="list-item"
            onClick={() => {
              setMenuOpen(false);
              setReportFor(null);
            }}
          >
            <Icon name="flag" /> <span className="grow">Signaler la conversation</span>
          </button>
          <button className="list-item" onClick={toggleBlock} style={{ color: rel.blockedByMe ? undefined : 'var(--failure)' }}>
            <Icon name="block" />
            <span className="grow">
              {rel.blockedByMe ? 'Débloquer' : 'Bloquer'} {displayName(other)}
            </span>
          </button>
        </div>
      </Sheet>

      <ReportSheet open={reportFor !== undefined} message={reportFor} onClose={() => setReportFor(undefined)} conversationId={id} />

      {viewer && (
        <div className="media-viewer" role="dialog" aria-modal="true" onClick={() => setViewer(null)}>
          <img src={viewer} alt="" />
          <span className="media-viewer-note">
            <Icon name="lock" size={16} /> Visible uniquement dans XERA1
          </span>
        </div>
      )}
    </>
  );
}

function ReportSheet({ open, onClose, message, conversationId }) {
  const { toast } = useUi();
  const [reason, setReason] = useState(DM_REPORT_REASONS[0].value);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setReason(DM_REPORT_REASONS[0].value);
      setDetails('');
    }
  }, [open]);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await report({ conversationId, messageId: message?.id, reason, details });
      toast('success', 'Signalement envoyé', 'L’équipe XERA1 va examiner la situation.');
      onClose();
    } catch (err) {
      toast('error', 'Signalement impossible', err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={message ? 'Signaler le message' : 'Signaler la conversation'}>
      <form className="stack" onSubmit={submit}>
        <div className="list" role="radiogroup">
          {DM_REPORT_REASONS.map((r) => (
            <label key={r.value} className="list-item" style={{ cursor: 'pointer' }}>
              <input type="radio" name="dm-report" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
              <span className="grow">{r.label}</span>
            </label>
          ))}
        </div>
        <textarea className="textarea" placeholder="Détails (facultatif)" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} />
        <Button variant="primary" block loading={busy}>
          Envoyer le signalement
        </Button>
      </form>
    </Sheet>
  );
}
