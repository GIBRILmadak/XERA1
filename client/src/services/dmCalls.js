import { supabase } from './supabase';
import { API_BASE, getAccessToken } from './api';

const STUN_FALLBACK = [{ urls: 'stun:stun.l.google.com:19302' }];

async function loadIceServers() {
  try {
    const token = await getAccessToken();
    if (!token) return STUN_FALLBACK;
    const response = await fetch(`${API_BASE}/api/dm-calls/ice-servers`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return STUN_FALLBACK;
    const data = await response.json();
    return Array.isArray(data.iceServers) && data.iceServers.length ? data.iceServers : STUN_FALLBACK;
  } catch {
    return STUN_FALLBACK;
  }
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** 1:1 WebRTC calls. SDP/ICE travel only over an authenticated private DM topic. */
export function createDmCallSession({ conversationId, userId, onState, onIncoming, onLocalStream, onRemoteStream, onError }) {
  let channel = null;
  let pc = null;
  let localStream = null;
  let remoteStream = null;
  let pendingIncoming = null;
  let call = null;
  let state = 'idle';
  let subscribed = null;
  let timeout = null;
  let disposed = false;
  let queuedCandidates = [];

  const setState = (value) => {
    state = value;
    onState?.(value);
  };

  async function openChannel() {
    if (channel && subscribed) return subscribed;
    if (disposed) throw new Error('Cet écran de conversation est fermé.');
    channel = supabase.channel(`dm-call:${conversationId}`, {
      config: { private: true, broadcast: { self: false } },
    });
    channel.on('broadcast', { event: 'signal' }, ({ payload }) => {
      void receive(payload || {});
    });
    subscribed = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Le canal d’appel ne répond pas.')), 12000);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer);
          reject(new Error('Impossible de joindre la conversation pour démarrer l’appel.'));
        }
      });
    });
    try {
      await subscribed;
      return subscribed;
    } catch (error) {
      subscribed = null;
      if (channel) await supabase.removeChannel(channel);
      channel = null;
      throw error;
    }
  }

  async function send(type, extra = {}) {
    await openChannel();
    if (!call?.id) return;
    const result = await channel.send({
      type: 'broadcast',
      event: 'signal',
      payload: {
        type,
        conversationId,
        callId: call.id,
        from: userId,
        to: call.peerId,
        kind: call.kind,
        ...extra,
      },
    });
    if (result !== 'ok') throw new Error('Le signal d’appel n’a pas été transmis.');
  }

  async function startMedia(kind) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Les appels audio/vidéo ne sont pas pris en charge par cet appareil.');
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: kind === 'video' ? { facingMode: 'user' } : false,
    });
    onLocalStream?.(localStream);
  }

  async function createPeer() {
    pc = new RTCPeerConnection({ iceServers: await loadIceServers() });
    localStream?.getTracks().forEach((track) => pc.addTrack(track, localStream));
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && call) void send('candidate', { candidate: candidate.toJSON() }).catch((error) => onError?.(error));
    };
    pc.ontrack = (event) => {
      remoteStream = event.streams[0] || remoteStream;
      if (!remoteStream) remoteStream = new MediaStream();
      if (!event.streams[0]) remoteStream.addTrack(event.track);
      onRemoteStream?.(remoteStream);
    };
    pc.onconnectionstatechange = () => {
      if (!pc || !call) return;
      if (pc.connectionState === 'connected') {
        clearTimeout(timeout);
        timeout = null;
        setState('connected');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        onError?.(new Error('La connexion de l’appel est interrompue. Vérifiez le réseau puis réessayez.'));
        void end(false);
      }
    };
  }

  async function flushCandidates() {
    if (!pc?.remoteDescription) return;
    const pending = queuedCandidates;
    queuedCandidates = [];
    await Promise.all(pending.map((candidate) => pc.addIceCandidate(candidate).catch(() => {})));
  }

  async function receive(message) {
    if (disposed || message.conversationId !== conversationId || message.to !== userId || message.from === userId) return;
    if (message.type === 'invite') {
      if (state !== 'idle' || pendingIncoming) {
        if (channel) {
          void channel.send({
            type: 'broadcast',
            event: 'signal',
            payload: {
              type: 'busy',
              conversationId,
              callId: message.callId,
              from: userId,
              to: message.from,
              kind: message.kind,
            },
          }).catch(() => {});
        }
        return;
      }
      pendingIncoming = { id: message.callId, peerId: message.from, kind: message.kind === 'video' ? 'video' : 'audio', offer: null };
      onIncoming?.(pendingIncoming);
      return;
    }
    if (message.type === 'offer' && (pendingIncoming?.id === message.callId || call?.id === message.callId)) {
      if (pendingIncoming?.id === message.callId) pendingIncoming.offer = message.description;
      if (pc && call?.id === message.callId) await acceptOffer(message.description);
      return;
    }
    if (message.type === 'candidate' && message.candidate && pendingIncoming?.id === message.callId && call?.id !== message.callId) {
      if (pc?.remoteDescription) await pc.addIceCandidate(message.candidate).catch(() => {});
      else queuedCandidates.push(message.candidate);
      return;
    }
    if (['end', 'reject'].includes(message.type) && pendingIncoming?.id === message.callId && call?.id !== message.callId) {
      pendingIncoming = null;
      queuedCandidates = [];
      onIncoming?.(null);
      return;
    }
    if (!call || message.callId !== call.id || message.from !== call.peerId) return;

    if (message.type === 'accept' && state === 'ringing') {
      setState('connecting');
    } else if (message.type === 'answer' && pc) {
      await pc.setRemoteDescription(message.description);
      await flushCandidates();
      setState('connecting');
    } else if (message.type === 'candidate' && message.candidate) {
      if (pc?.remoteDescription) await pc.addIceCandidate(message.candidate).catch(() => {});
      else queuedCandidates.push(message.candidate);
    } else if (message.type === 'reject') {
      await end(false);
      onError?.(new Error('L’appel a été refusé.'));
    } else if (message.type === 'busy') {
      await end(false);
      onError?.(new Error('Cette personne est déjà en appel.'));
    } else if (message.type === 'end') {
      await end(false);
    }
  }

  async function acceptOffer(description) {
    if (!pc || !description) return;
    await pc.setRemoteDescription(description);
    await flushCandidates();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await send('answer', { description: pc.localDescription.toJSON() });
    setState('connecting');
  }

  async function start(peerId, kind = 'audio') {
    if (!peerId || peerId === userId) throw new Error('Destinataire d’appel invalide.');
    if (state !== 'idle') throw new Error('Un appel est déjà en cours.');
    try {
      await openChannel();
      call = { id: newId(), peerId, kind: kind === 'video' ? 'video' : 'audio' };
      await startMedia(call.kind);
      await createPeer();
      setState('ringing');
      await send('invite');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await send('offer', { description: pc.localDescription.toJSON() });
      timeout = setTimeout(async () => {
        await end(true);
        onError?.(new Error('Personne n’a répondu à l’appel.'));
      }, 45000);
    } catch (error) {
      await end(false);
      throw error;
    }
  }

  async function accept() {
    if (!pendingIncoming || state !== 'idle') return;
    try {
      const incoming = pendingIncoming;
      call = { id: incoming.id, peerId: incoming.peerId, kind: incoming.kind };
      await startMedia(call.kind);
      if (pendingIncoming?.id !== incoming.id || call?.id !== incoming.id) {
        localStream?.getTracks().forEach((track) => track.stop());
        localStream = null;
        onLocalStream?.(null);
        return;
      }
      await createPeer();
      const offer = pendingIncoming?.offer || incoming.offer;
      pendingIncoming = null;
      setState('connecting');
      await send('accept');
      if (offer) await acceptOffer(offer);
    } catch (error) {
      await end(true);
      onError?.(error);
    }
  }

  async function end(notify = true) {
    const previousCall = call;
    clearTimeout(timeout);
    timeout = null;
    if (notify && previousCall) await send('end').catch(() => {});
    call = null;
    pendingIncoming = null;
    queuedCandidates = [];
    pc?.close();
    pc = null;
    localStream?.getTracks().forEach((track) => track.stop());
    localStream = null;
    remoteStream?.getTracks().forEach((track) => track.stop());
    remoteStream = null;
    onLocalStream?.(null);
    onRemoteStream?.(null);
    onIncoming?.(null);
    setState('idle');
  }

  async function reject() {
    const incoming = pendingIncoming;
    if (!incoming) return;
    call = { id: incoming.id, peerId: incoming.peerId, kind: incoming.kind };
    await send('reject').catch(() => {});
    await end(false);
  }

  async function close() {
    disposed = true;
    if (pendingIncoming && !call) {
      call = { id: pendingIncoming.id, peerId: pendingIncoming.peerId, kind: pendingIncoming.kind };
      await send('reject').catch(() => {});
      await end(false);
    } else {
      await end(true);
    }
    if (channel) await supabase.removeChannel(channel);
    channel = null;
    subscribed = null;
  }

  function setMuted(muted) {
    localStream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
  }

  function setCameraEnabled(enabled) {
    localStream?.getVideoTracks().forEach((track) => { track.enabled = enabled; });
  }

  return { listen: openChannel, start, accept, reject, hangup: () => end(true), close, setMuted, setCameraEnabled };
}
