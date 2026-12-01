import { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import {
  FiCamera,
  FiCameraOff,
  FiMessageSquare,
  FiMic,
  FiMicOff,
  FiMonitor,
  FiPhoneOff,
  FiSliders,
  FiUser,
  FiX,
} from 'react-icons/fi';
import { getElapsedSeconds } from '../utils/callTimer.js';
import { API_BASE } from '../config/api';
import './VideoConsultation.css';

const SOCKET_SERVER_URL =
  import.meta.env.VITE_SOCKET_SERVER_URL ||
  API_BASE;

const turnUrl = import.meta.env.VITE_TURN_URL;
const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    ...(turnUrl
      ? [{
          urls: turnUrl,
          username: import.meta.env.VITE_TURN_USERNAME || '',
          credential: import.meta.env.VITE_TURN_CREDENTIAL || '',
        }]
      : []),
  ],
};

function formatCallTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function ParticipantAvatar({ profilePic, displayName }) {
  const [failedImage, setFailedImage] = useState('');
  const isImageSource =
    typeof profilePic === 'string' &&
    /^(data:image\/|https?:\/\/|blob:|\/)/i.test(profilePic);

  if (isImageSource && failedImage !== profilePic) {
    return (
      <img
        className="vcon-placeholder-avatar vcon-profile-avatar"
        src={profilePic}
        alt={`${displayName || 'Participant'} profile`}
        onError={() => setFailedImage(profilePic)}
      />
    );
  }

  return (
    <div
      className="vcon-placeholder-avatar"
      role={profilePic ? 'img' : undefined}
      aria-label={profilePic ? `${displayName || 'Participant'} profile` : undefined}
    >
      {profilePic && !isImageSource ? profilePic : <FiUser aria-hidden="true" />}
    </div>
  );
}

function hasLiveVideo(stream) {
  return Boolean(
    stream?.getVideoTracks().some((track) => track.readyState === 'live')
  );
}

function hasLiveAudio(stream) {
  return Boolean(
    stream?.getAudioTracks().some((track) => track.readyState === 'live')
  );
}

function formatCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Camera permission was denied. Allow camera access in your browser bar and click the camera button.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was detected by this browser.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera could not start (in use by another app/tab or busy hardware). Close other camera apps or switch cameras in Device Settings.';
  }
  if (name === 'OverconstrainedError' || name === 'AbortError') {
    return 'Camera failed to initialize. Try choosing a different camera in Device Settings.';
  }
  const detail = [name, err?.message].filter(Boolean).join(': ');
  return detail
    ? `Camera failed to start (${detail}).`
    : 'Camera is unavailable on this device.';
}

async function acquireVideoTrack(preferredDeviceId = '') {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { track: null, error: new Error('Camera is not supported by this browser.') };
  }

  let lastError = null;
  const triedIds = new Set();

  if (preferredDeviceId) {
    triedIds.add(preferredDeviceId);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: preferredDeviceId } },
      });
      const track = s.getVideoTracks()[0] || null;
      if (track) return { track, error: null };
    } catch (err) {
      lastError = err;
    }
  }

  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: true });
    const track = s.getVideoTracks()[0] || null;
    if (track) return { track, error: null };
  } catch (err) {
    lastError = err;
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' || err?.name === 'SecurityError') {
      return { track: null, error: err };
    }
  }

  if (navigator.mediaDevices?.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter(
        (d) => d.kind === 'videoinput' && d.deviceId && !triedIds.has(d.deviceId)
      );
      for (const device of videoInputs) {
        triedIds.add(device.deviceId);
        try {
          const s = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: device.deviceId } },
          });
          const track = s.getVideoTracks()[0] || null;
          if (track) return { track, error: null };
        } catch (err) {
          lastError = err;
        }
      }
    } catch {
    }
  }

  return { track: null, error: lastError };
}

function VideoConsultation({
  roomId = 'default-telehealth-room',
  username: providedUsername,
  role: providedRole,
  displayName: providedDisplayName,
  consultationDetails = null,
  onClose = () => {},
}) {
  const username =
    providedUsername || localStorage.getItem('healthcare_user') || 'Participant';
  const role = providedRole || localStorage.getItem('aura_role') || 'user';
  const displayName =
    providedDisplayName ||
    (role === 'doctor' ? `Dr. ${username}` : username);
  const [localStream, setLocalStream] = useState(null);
  const [localProfilePic, setLocalProfilePic] = useState(
    () => localStorage.getItem('aura_user_avatar') || ''
  );
  const [remoteParticipants, setRemoteParticipants] = useState([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [duration, setDuration] = useState(0);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [callNotice, setCallNotice] = useState('');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);
  const [audioDevices, setAudioDevices] = useState([]);
  const [videoDevices, setVideoDevices] = useState([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState('');
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);
  const socketRef = useRef(null);
  const peerConnectionsRef = useRef(new Map());
  const pendingIceCandidatesRef = useRef(new Map());
  const remoteStreamsRef = useRef(new Map());
  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const isVideoOffRef = useRef(false);
  const isMutedRef = useRef(false);
  const isScreenSharingRef = useRef(false);
  const screenTrackRef = useRef(null);
  const screenPreviewStreamRef = useRef(null);
  const iceServersRef = useRef(ICE_SERVERS.iceServers);
  const chatBottomRef = useRef(null);
  const isChatOpenRef = useRef(isChatOpen);
  const callStartedAtRef = useRef(null);
  const isMountedRef = useRef(true);
  const onCloseRef = useRef(onClose);
  const displayNameRef = useRef(displayName);
  const roomEndedTimerRef = useRef(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    displayNameRef.current = displayName;
  }, [displayName]);

  useEffect(() => {
    isScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refreshMediaDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((device) => device.kind === 'audioinput');
      const cams = devices.filter((device) => device.kind === 'videoinput');
      setAudioDevices(mics);
      setVideoDevices(cams);
      const activeAudioId = localStreamRef.current?.getAudioTracks()[0]?.getSettings?.().deviceId || '';
      const activeVideoId = localStreamRef.current?.getVideoTracks()[0]?.getSettings?.().deviceId || '';
      if (activeAudioId) setSelectedAudioDeviceId(activeAudioId);
      else if (mics[0]?.deviceId) setSelectedAudioDeviceId((prev) => prev || mics[0].deviceId);
      if (activeVideoId) setSelectedVideoDeviceId(activeVideoId);
      else if (cams[0]?.deviceId) setSelectedVideoDeviceId((prev) => prev || cams[0].deviceId);
    } catch {
    }
  }, []);

  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return undefined;
    const handleDeviceChange = () => {
      void refreshMediaDevices();
    };
    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    };
  }, [refreshMediaDevices]);

  useEffect(() => {
    isChatOpenRef.current = isChatOpen;
  }, [isChatOpen]);
  useEffect(() => {
    if (connectionStatus !== 'connected') return undefined;
    if (callStartedAtRef.current === null) {
      callStartedAtRef.current = performance.now();
    }

    const updateDuration = () => {
      setDuration(getElapsedSeconds(callStartedAtRef.current, performance.now()));
    };
    updateDuration();
    const timer = window.setInterval(updateDuration, 1000);
    return () => window.clearInterval(timer);
  }, [connectionStatus]);
  useEffect(() => {
    if (isChatOpen) {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, isChatOpen]);
  const closeAllPeerConnections = useCallback(() => {
    peerConnectionsRef.current.forEach((connection) => connection.close());
    peerConnectionsRef.current.clear();
    pendingIceCandidatesRef.current.clear();
    remoteStreamsRef.current.clear();
  }, []);

  const cleanupCall = useCallback(() => {
    if (roomEndedTimerRef.current) {
      clearTimeout(roomEndedTimerRef.current);
      roomEndedTimerRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenTrackRef.current) {
      screenTrackRef.current.onended = null;
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }
    screenPreviewStreamRef.current = null;
    closeAllPeerConnections();
    if (socketRef.current) {
      socketRef.current.emit('leave-room');
      socketRef.current.disconnect();
      socketRef.current = null;
    }
  }, [closeAllPeerConnections]);

  const getMediaSender = useCallback((connection, kind) => {
    const transceivers = connection.getTransceivers();
    const negotiatedTransceiver = transceivers.find(
      (item) =>
        item.mid !== null &&
        (item.receiver?.track?.kind === kind || item.sender?.track?.kind === kind)
    );
    if (negotiatedTransceiver?.sender) return negotiatedTransceiver.sender;
    const anyTransceiver = transceivers.find(
      (item) => item.receiver?.track?.kind === kind || item.sender?.track?.kind === kind
    );
    if (anyTransceiver?.sender) return anyTransceiver.sender;
    return connection.getSenders().find((item) => item.track?.kind === kind) || null;
  }, []);

  const replaceOutgoingTrack = useCallback(async (kind, newTrack) => {
    await Promise.all(
      [...peerConnectionsRef.current.entries()].map(async ([targetSocketId, connection]) => {
        const sender = getMediaSender(connection, kind);
        const transceiver = sender
          ? connection.getTransceivers().find((item) => item.sender === sender)
          : null;
        const needsRenegotiation = Boolean(
          newTrack &&
            (!transceiver || !['sendrecv', 'sendonly'].includes(transceiver.currentDirection))
        );

        if (sender) {
          if (transceiver && newTrack) {
            transceiver.direction = 'sendrecv';
          }
          if (newTrack && localStreamRef.current && typeof sender.setStreams === 'function') {
            sender.setStreams(localStreamRef.current);
          }
          await sender.replaceTrack(newTrack).catch(() => {});
        } else if (newTrack) {
          const stream = localStreamRef.current || new MediaStream([newTrack]);
          connection.addTrack(newTrack, stream);
        }

        if (needsRenegotiation && socketRef.current?.connected && connection.signalingState === 'stable') {
          try {
            const offer = await connection.createOffer();
            await connection.setLocalDescription(offer);
            socketRef.current.emit('signal-offer', {
              to: targetSocketId,
              offer,
            });
          } catch (error) {
            console.error('Failed to renegotiate media track:', error);
          }
        }
      })
    );
  }, [getMediaSender]);

  const attachLocalTracksToAnswerer = useCallback(async (pc) => {
    const stream = localStreamRef.current;
    const outgoingAudioTrack =
      stream?.getAudioTracks().find((track) => track.readyState === 'live') || null;
    const outgoingVideoTrack =
      screenTrackRef.current ||
      stream?.getVideoTracks().find((track) => track.readyState === 'live') ||
      null;

    const transceivers = pc.getTransceivers();
    const audioTransceiver = transceivers.find(
      (item) => item.receiver?.track?.kind === 'audio' || item.sender?.track?.kind === 'audio'
    );
    if (audioTransceiver) {
      audioTransceiver.direction = 'sendrecv';
      if (outgoingAudioTrack && audioTransceiver.sender.track !== outgoingAudioTrack) {
        if (stream && typeof audioTransceiver.sender.setStreams === 'function') {
          audioTransceiver.sender.setStreams(stream);
        }
        await audioTransceiver.sender.replaceTrack(outgoingAudioTrack);
      }
    } else if (outgoingAudioTrack && stream) {
      pc.addTrack(outgoingAudioTrack, stream);
    }

    const videoTransceiver = transceivers.find(
      (item) => item.receiver?.track?.kind === 'video' || item.sender?.track?.kind === 'video'
    );
    if (videoTransceiver) {
      videoTransceiver.direction = 'sendrecv';
      if (outgoingVideoTrack && videoTransceiver.sender.track !== outgoingVideoTrack) {
        if (stream && typeof videoTransceiver.sender.setStreams === 'function') {
          videoTransceiver.sender.setStreams(stream);
        }
        await videoTransceiver.sender.replaceTrack(outgoingVideoTrack);
      }
    } else if (outgoingVideoTrack) {
      pc.addTrack(outgoingVideoTrack, stream || new MediaStream([outgoingVideoTrack]));
    }
  }, []);

  const createPeerConnection = useCallback((targetSocketId, isOfferer = false) => {
    const existingConnection = peerConnectionsRef.current.get(targetSocketId);
    if (existingConnection) return existingConnection;

    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
    peerConnectionsRef.current.set(targetSocketId, pc);

    if (isOfferer) {
      const stream = localStreamRef.current;
      const outgoingAudioTrack =
        stream?.getAudioTracks().find((track) => track.readyState === 'live') || 'audio';
      pc.addTransceiver(outgoingAudioTrack, {
        direction: 'sendrecv',
        streams: stream ? [stream] : [],
      });
      const outgoingVideoTrack =
        screenTrackRef.current ||
        stream?.getVideoTracks().find((track) => track.readyState === 'live') ||
        'video';
      pc.addTransceiver(outgoingVideoTrack, {
        direction: 'sendrecv',
        streams: stream ? [stream] : [],
      });
    }
    pc.ontrack = (event) => {
      const incomingTracks = event.streams?.[0]?.getTracks()?.length
        ? event.streams[0].getTracks()
        : event.track
          ? [event.track]
          : [];
      if (!incomingTracks.length) return;

      const peerStream = remoteStreamsRef.current.get(targetSocketId) || new MediaStream();
      incomingTracks.forEach((incomingTrack) => {
        peerStream.getTracks().forEach((existingTrack) => {
          if (existingTrack.kind === incomingTrack.kind && existingTrack.id !== incomingTrack.id) {
            peerStream.removeTrack(existingTrack);
          }
        });
        if (!peerStream.getTracks().some((t) => t.id === incomingTrack.id)) {
          peerStream.addTrack(incomingTrack);
        }
      });
      remoteStreamsRef.current.set(targetSocketId, peerStream);
      const snapshotStream = new MediaStream(peerStream.getTracks());

      setRemoteParticipants((participants) => {
        const exists = participants.some((participant) => participant.socketId === targetSocketId);
        if (!exists) {
          return [
            ...participants,
            {
              socketId: targetSocketId,
              username: 'Participant',
              displayName: 'Participant',
              profilePic: '',
              isVideoOff: false,
              isMuted: false,
              stream: snapshotStream,
            },
          ];
        }
        return participants.map((participant) =>
          participant.socketId === targetSocketId
            ? { ...participant, stream: snapshotStream }
            : participant
        );
      });
      setConnectionStatus('connected');
    };
    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        socketRef.current.emit('ice-candidate', {
          to: targetSocketId,
          candidate: event.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCallNotice('');
        setConnectionStatus('connected');
      } else if (
        pc.connectionState === 'disconnected' ||
        pc.connectionState === 'failed' ||
        pc.connectionState === 'closed'
      ) {
        setConnectionStatus(
          [...peerConnectionsRef.current.values()].some(
            (connection) => connection.connectionState === 'connected'
          )
            ? 'connected'
            : 'waiting'
        );
        if (pc.connectionState === 'failed') {
          setCallNotice(
            'The secure media connection failed. Check both camera/microphone permissions and configure a TURN server for calls across different networks.'
          );
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') {
        setCallNotice(
          'Could not find a network path to the other participant. A TURN server is required on many mobile, office, and cross-network connections.'
        );
      }
    };

    return pc;
  }, []);

  const applyPendingIceCandidates = useCallback(async (socketId, pc) => {
    const candidates = pendingIceCandidatesRef.current.get(socketId) || [];
    pendingIceCandidatesRef.current.delete(socketId);
    for (const candidate of candidates) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, []);
  useEffect(() => {
    let isMounted = true;
    const initTimer = window.setTimeout(() => {
      if (isMounted) void initMediaAndSocket();
    }, 0);

    async function initMediaAndSocket() {
      let stream = null;
      let cameraError = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      } catch (err) {
        cameraError = err;
        console.warn('Camera/mic full access failed, trying separately:', err);
        const collectedTracks = [];
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: true,
          });
          collectedTracks.push(...audioStream.getAudioTracks());
        } catch (audioErr) {
          console.warn('Audio-only access failed:', audioErr);
        }
        const videoResult = await acquireVideoTrack();
        if (videoResult.track) {
          collectedTracks.push(videoResult.track);
          cameraError = null;
        } else if (videoResult.error) {
          cameraError = videoResult.error;
          console.warn('Separate camera access failed:', videoResult.error);
        }
        if (collectedTracks.length > 0) {
          stream = new MediaStream(collectedTracks);
        }
      }

      if (!isMounted) {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        return;
      }

      let mediaNotice = '';
      if (stream) {
        if (isMutedRef.current) {
          stream.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
        }
        if (isVideoOffRef.current) {
          stream.getVideoTracks().forEach((t) => {
            stream.removeTrack(t);
            t.stop();
          });
        }
        localStreamRef.current = stream;
        setLocalStream(new MediaStream(stream.getTracks()));
        const hasVideo = hasLiveVideo(stream);
        const hasAudio = hasLiveAudio(stream);
        const nextVideoOff = !hasVideo || isVideoOffRef.current;
        const nextMuted = !hasAudio || isMutedRef.current;
        isVideoOffRef.current = nextVideoOff;
        isMutedRef.current = nextMuted;
        setIsVideoOff(nextVideoOff);
        setIsMuted(nextMuted);
        if (!hasVideo && cameraError) {
          mediaNotice = formatCameraError(cameraError);
          setCallNotice(mediaNotice);
        }
      } else {
        localStreamRef.current = null;
        setLocalStream(null);
        isVideoOffRef.current = true;
        isMutedRef.current = true;
        setIsVideoOff(true);
        setIsMuted(true);
        mediaNotice = cameraError
          ? formatCameraError(cameraError)
          : 'Camera and microphone are unavailable. Allow browser access and click the icons below to retry.';
        setCallNotice(mediaNotice);
      }
      void refreshMediaDevices();
      const authToken = role === 'doctor'
        ? localStorage.getItem('aura_doctor_access_token')
        : localStorage.getItem('aura_medical_records_token');
      try {
        const response = await fetch(
          `${SOCKET_SERVER_URL.replace(/\/$/, '')}/video/ice-servers`,
          {
            method: 'POST',
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          }
        );
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload.iceServers) || !payload.iceServers.length) {
          throw new Error(payload.error || 'No relay credentials were returned.');
        }
        iceServersRef.current = payload.iceServers;
      } catch (error) {
        console.warn('TURN credentials unavailable; using STUN fallback:', error);
        if (!mediaNotice) {
          setCallNotice('Using direct connection fallback. Calls across different networks may need the media relay.');
        }
      }
      if (!isMounted) return;

      const socket = io(SOCKET_SERVER_URL, {
        transports: ['websocket', 'polling'],
        auth: authToken ? { token: authToken } : {},
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        if (!isMounted) return;
        closeAllPeerConnections();
        setRemoteParticipants([]);
        setConnectionStatus('waiting');
        console.log('[Telehealth] Connected to socket server. Joining room:', roomId);
        socket.emit('join-room', {
          roomId,
          username,
          role,
          displayName: displayNameRef.current,
          token: authToken || undefined,
          isVideoOff: isVideoOffRef.current,
          isMuted: isMutedRef.current,
        });
      });

      socket.on('participant-profile-picture', ({ profilePic } = {}) => {
        if (typeof profilePic !== 'string' || !profilePic) return;
        localStorage.setItem('aura_user_avatar', profilePic);
        setLocalProfilePic(profilePic);
      });

      socket.on('room-error', ({ message }) => {
        setCallNotice(message || 'Could not join this consultation.');
        setConnectionStatus('waiting');
      });

      socket.on('room-ended', ({ endedBy }) => {
        setCallNotice(`The doctor ended this consultation${endedBy ? ` (${endedBy})` : ''}. Closing...`);
        cleanupCall();
        roomEndedTimerRef.current = setTimeout(() => {
          roomEndedTimerRef.current = null;
          if (isMounted) onCloseRef.current();
        }, 1800);
      });
      socket.on('all-users', async (existingUsers) => {
        if (!isMounted) return;
        if (!existingUsers || existingUsers.length === 0) {
          setConnectionStatus('waiting');
          return;
        }

        for (const peer of existingUsers) {
          const existingPeerStream = remoteStreamsRef.current.get(peer.socketId) || null;
          setRemoteParticipants((participants) =>
            participants.some((item) => item.socketId === peer.socketId)
              ? participants.map((item) =>
                  item.socketId === peer.socketId
                    ? { ...item, ...peer, stream: item.stream || existingPeerStream }
                    : item
                )
              : [...participants, { ...peer, stream: existingPeerStream }]
          );
          const pc = createPeerConnection(peer.socketId, true);
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            socket.emit('signal-offer', {
              to: peer.socketId,
              offer,
            });
          } catch (e) {
            console.error('Failed to create WebRTC offer:', e);
          }
        }
      });
      socket.on('user-connected', (peer) => {
        if (!isMounted) return;
        console.log('[Telehealth] New user connected:', peer.displayName);
        const existingPeerStream = remoteStreamsRef.current.get(peer.socketId) || null;
        setRemoteParticipants((participants) =>
          participants.some((item) => item.socketId === peer.socketId)
            ? participants.map((item) =>
                item.socketId === peer.socketId
                  ? { ...item, ...peer, stream: item.stream || existingPeerStream }
                  : item
              )
            : [...participants, { ...peer, stream: existingPeerStream }]
        );
      });
      socket.on('signal-offer', async ({
        from,
        offer,
        fromUser,
        fromRole,
        fromName,
        fromProfilePic,
        fromVideoOff,
        fromMuted,
      }) => {
        if (!isMounted) return;
        const existingPeerStream = remoteStreamsRef.current.get(from) || null;
        setRemoteParticipants((participants) =>
          participants.some((item) => item.socketId === from)
            ? participants.map((participant) =>
                participant.socketId === from
                  ? {
                      ...participant,
                      username: fromUser || participant.username,
                      role: fromRole || participant.role,
                      displayName: fromName || participant.displayName,
                      profilePic: participant.profilePic || fromProfilePic || '',
                      isVideoOff: fromVideoOff ?? participant.isVideoOff,
                      isMuted: fromMuted ?? participant.isMuted,
                      stream: participant.stream || existingPeerStream,
                    }
                  : participant
              )
            : [
                ...participants,
                {
                  socketId: from,
                  username: fromUser,
                  role: fromRole,
                  displayName: fromName,
                  profilePic: fromProfilePic || '',
                  isVideoOff: Boolean(fromVideoOff),
                  isMuted: Boolean(fromMuted),
                  stream: existingPeerStream,
                },
              ]
        );
        const pc = createPeerConnection(from, false);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          await attachLocalTracksToAnswerer(pc);
          await applyPendingIceCandidates(from, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('signal-answer', {
            to: from,
            answer,
          });
        } catch (e) {
          console.error('Error handling WebRTC offer:', e);
        }
      });
      socket.on('signal-answer', async ({ from, answer }) => {
        const pc = peerConnectionsRef.current.get(from);
        if (!isMounted || !pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
          await applyPendingIceCandidates(from, pc);
        } catch (e) {
          console.error('Error handling WebRTC answer:', e);
        }
      });
      socket.on('ice-candidate', async ({ from, candidate }) => {
        if (!isMounted) return;
        const pc = peerConnectionsRef.current.get(from);
        if (!pc || !pc.remoteDescription) {
          const pending =
            pendingIceCandidatesRef.current.get(from) || [];
          pendingIceCandidatesRef.current.set(from, [...pending, candidate]);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (e) {
          console.error('Error adding ICE candidate:', e);
        }
      });
      socket.on('chat-history', (history) => {
        if (!isMounted || !Array.isArray(history)) return;
        setChatMessages(history);
      });
      socket.on('receive-chat-message', (msg) => {
        if (!isMounted || !msg) return;
        setChatMessages((prev) => (prev.some((item) => item.id === msg.id) ? prev : [...prev, msg]));
        if (!isChatOpenRef.current) {
          setUnreadChat((prev) => prev + 1);
        }
      });

      socket.on('user-toggle-audio', ({ socketId, isMuted: peerMuted }) => {
        setRemoteParticipants((participants) =>
          participants.map((participant) =>
            participant.socketId === socketId
              ? { ...participant, isMuted: peerMuted }
              : participant
          )
        );
      });

      socket.on('user-toggle-video', ({ socketId, isVideoOff: peerVideoOff }) => {
        setRemoteParticipants((participants) =>
          participants.map((participant) =>
            participant.socketId === socketId
              ? { ...participant, isVideoOff: peerVideoOff }
              : participant
          )
        );
      });

      socket.on('user-toggle-screen-share', ({ socketId, isScreenSharing: peerSharing }) => {
        setRemoteParticipants((participants) =>
          participants.map((participant) =>
            participant.socketId === socketId
              ? { ...participant, isScreenSharing: peerSharing }
              : participant
          )
        );
      });
      socket.on('user-disconnected', ({ socketId }) => {
        if (!isMounted) return;
        peerConnectionsRef.current.get(socketId)?.close();
        peerConnectionsRef.current.delete(socketId);
        pendingIceCandidatesRef.current.delete(socketId);
        remoteStreamsRef.current.delete(socketId);
        setRemoteParticipants((participants) =>
          participants.filter((participant) => participant.socketId !== socketId)
        );
        setConnectionStatus(
          peerConnectionsRef.current.size > 0 ? 'connected' : 'waiting'
        );
      });
    }

    return () => {
      isMounted = false;
      window.clearTimeout(initTimer);
      cleanupCall();
    };
  }, [
    roomId,
    username,
    role,
    cleanupCall,
    closeAllPeerConnections,
    createPeerConnection,
    attachLocalTracksToAnswerer,
    applyPendingIceCandidates,
    refreshMediaDevices,
  ]);
  useEffect(() => {
    if (localVideoRef.current) {
      const nextStream = screenPreviewStreamRef.current || localStream || null;
      if (localVideoRef.current.srcObject !== nextStream) {
        localVideoRef.current.srcObject = nextStream;
      }
      if (nextStream) {
        localVideoRef.current.play?.().catch(() => {});
      }
    }
  }, [localStream, isVideoOff, isScreenSharing]);
  const handleToggleAudio = async () => {
    const nextMuted = !isMuted;
    const liveAudioTracks = localStreamRef.current
      ?.getAudioTracks()
      .filter((track) => track.readyState === 'live') || [];

    if (nextMuted) {
      isMutedRef.current = true;
      liveAudioTracks.forEach((t) => {
        t.enabled = false;
      });
      setIsMuted(true);
      socketRef.current?.emit('toggle-audio', { roomId, isMuted: true });
      return;
    }

    if (liveAudioTracks.length > 0) {
      isMutedRef.current = false;
      liveAudioTracks.forEach((t) => {
        t.enabled = true;
      });
      setIsMuted(false);
      setCallNotice('');
      socketRef.current?.emit('toggle-audio', { roomId, isMuted: false });
      return;
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        let audioStream;
        try {
          audioStream = await navigator.mediaDevices.getUserMedia({
            audio: selectedAudioDeviceId ? { deviceId: { exact: selectedAudioDeviceId } } : true,
          });
        } catch {
          audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        const newAudioTrack = audioStream.getAudioTracks()[0];
        if (newAudioTrack && isMountedRef.current) {
          if (!localStreamRef.current) {
            localStreamRef.current = new MediaStream();
          }
          localStreamRef.current.getAudioTracks().forEach((oldTrack) => {
            localStreamRef.current.removeTrack(oldTrack);
            oldTrack.stop();
          });
          localStreamRef.current.addTrack(newAudioTrack);
          setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
          await replaceOutgoingTrack('audio', newAudioTrack);
          isMutedRef.current = false;
          setIsMuted(false);
          setCallNotice('');
          void refreshMediaDevices();
          socketRef.current?.emit('toggle-audio', { roomId, isMuted: false });
          return;
        }
      } catch {
      }
    }

    isMutedRef.current = true;
    setIsMuted(true);
    setCallNotice('No microphone is available. Allow microphone access and try again.');
  };

  const handleToggleVideo = async () => {
    const videoTracks = localStreamRef.current?.getVideoTracks() || [];
    const activeTrack = videoTracks.find((track) => track.readyState === 'live') || null;
    const nextVideoOff = !isVideoOff;

    if (nextVideoOff) {
      isVideoOffRef.current = true;
      setIsVideoOff(true);
      socketRef.current?.emit('toggle-video', { roomId, isVideoOff: true });
      if (localStreamRef.current) {
        videoTracks.forEach((t) => {
          localStreamRef.current.removeTrack(t);
          t.stop();
        });
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      }
      if (!isScreenSharingRef.current) {
        await replaceOutgoingTrack('video', null);
      }
      return;
    }

    if (activeTrack) {
      isVideoOffRef.current = false;
      videoTracks.forEach((t) => {
        t.enabled = true;
      });
      setIsVideoOff(false);
      setCallNotice('');
      socketRef.current?.emit('toggle-video', { roomId, isVideoOff: false });
      return;
    }

    const { track: realTrack, error: cameraError } = await acquireVideoTrack(selectedVideoDeviceId);
    if (realTrack && isMountedRef.current) {
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream();
      }
      localStreamRef.current.getVideoTracks().forEach((oldTrack) => {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
      });
      localStreamRef.current.addTrack(realTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      if (!isScreenSharingRef.current) {
        await replaceOutgoingTrack('video', realTrack);
      }
      isVideoOffRef.current = false;
      setIsVideoOff(false);
      setCallNotice('');
      void refreshMediaDevices();
      socketRef.current?.emit('toggle-video', { roomId, isVideoOff: false });
      return;
    }

    if (cameraError) {
      console.warn('Camera toggle failed:', cameraError);
    }
    setCallNotice(formatCameraError(cameraError));
  };

  const handleSwitchAudioDevice = async (deviceId) => {
    setSelectedAudioDeviceId(deviceId);
    if (!deviceId || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } },
      });
      const nextTrack = nextStream.getAudioTracks()[0];
      if (!nextTrack || !isMountedRef.current) return;
      nextTrack.enabled = !isMutedRef.current;
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream();
      }
      localStreamRef.current.getAudioTracks().forEach((oldTrack) => {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
      });
      localStreamRef.current.addTrack(nextTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      await replaceOutgoingTrack('audio', nextTrack);
      setCallNotice('');
    } catch {
      setCallNotice('Could not switch to the selected microphone.');
    }
  };

  const handleSwitchVideoDevice = async (deviceId) => {
    setSelectedVideoDeviceId(deviceId);
    if (!deviceId || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId } },
      });
      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack || !isMountedRef.current) return;
      nextTrack.enabled = !isVideoOffRef.current;
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream();
      }
      localStreamRef.current.getVideoTracks().forEach((oldTrack) => {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
      });
      localStreamRef.current.addTrack(nextTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      if (!isScreenSharingRef.current) {
        await replaceOutgoingTrack('video', nextTrack);
      }
      if (isVideoOffRef.current) {
        nextTrack.enabled = true;
        isVideoOffRef.current = false;
        setIsVideoOff(false);
        socketRef.current?.emit('toggle-video', { roomId, isVideoOff: false });
      }
      setCallNotice('');
    } catch {
      setCallNotice('Could not switch to the selected camera.');
    }
  };
  const handleToggleScreenShare = async () => {
    if (!isScreenSharing) {
      try {
        setCallNotice('');
        if (!navigator.mediaDevices?.getDisplayMedia) {
          setCallNotice('Screen sharing is not supported by this browser.');
          return;
        }
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
        });
        const screenTrack = screenStream.getVideoTracks()[0];
        if (!screenTrack) {
          screenStream.getTracks().forEach((track) => track.stop());
          setCallNotice('No screen-sharing video track was provided.');
          return;
        }
        screenTrackRef.current = screenTrack;
        screenPreviewStreamRef.current = new MediaStream([screenTrack]);

        for (const connection of peerConnectionsRef.current.values()) {
          const sender = getMediaSender(connection, 'video');
          if (!sender) throw new Error('No video track is available for this call.');
          await sender.replaceTrack(screenTrack);
        }

        setIsScreenSharing(true);
        socketRef.current?.emit('toggle-screen-share', {
          roomId,
          isScreenSharing: true,
        });

        screenTrack.onended = () => {
          void stopScreenSharing();
        };
      } catch (err) {
        if (screenTrackRef.current) await stopScreenSharing();
        if (err?.name !== 'NotAllowedError') {
          setCallNotice(err.message || 'Could not start screen sharing.');
        }
      }
    } else {
      await stopScreenSharing();
    }
  };

  const stopScreenSharing = async () => {
    const screenTrack = screenTrackRef.current;
    screenTrackRef.current = null;
    screenPreviewStreamRef.current = null;
    if (screenTrack) {
      screenTrack.onended = null;
      if (screenTrack.readyState !== 'ended') screenTrack.stop();
    }
    const cameraTrack = localStreamRef.current?.getVideoTracks().find((track) => track.readyState === 'live') || null;
    try {
      await replaceOutgoingTrack('video', cameraTrack);
    } catch (error) {
      console.error('Failed to restore camera video after screen sharing:', error);
      setCallNotice('Screen sharing stopped, but the camera stream could not be restored.');
    }
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play?.().catch(() => {});
    }
    setIsScreenSharing(false);
    socketRef.current?.emit('toggle-screen-share', {
      roomId,
      isScreenSharing: false,
    });
  };
  const handleSendChatMessage = (e) => {
    e.preventDefault();
    if (!chatInput.trim() || !socketRef.current) return;

    socketRef.current.emit('send-chat-message', {
      roomId,
      message: chatInput.trim(),
    });

    setChatInput('');
  };
  const handleCopyRoomId = () => {
    navigator.clipboard?.writeText(roomId);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 2000);
  };

  const handleLeaveCall = () => {
    try {
      socketRef.current?.emit('leave-room', roomId);
    } catch {
    }
    cleanupCall();
    onCloseRef.current();
  };

  const handleEndCallForEveryone = () => {
    if (socketRef.current?.connected) {
      let resolved = false;
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanupCall();
          onCloseRef.current();
        }
      }, 1200);

      socketRef.current.emit('end-call', { roomId }, () => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          cleanupCall();
          onCloseRef.current();
        }
      });
      return;
    }

    cleanupCall();
    onCloseRef.current();
  };

  const otherPersonRole = role === 'doctor' ? 'Patient' : 'Doctor';
  const headerOtherParty =
    role === 'doctor'
      ? consultationDetails?.patientAlias ||
        consultationDetails?.patientDetails?.displayName ||
        consultationDetails?.patientUsername ||
        remoteParticipants[0]?.displayName ||
        'Patient'
      : consultationDetails?.doctorName ||
        remoteParticipants[0]?.displayName ||
        'Doctor';

  return (
    <div className="vcon-overlay">
      <div className="vcon-modal-container">
        <header className="vcon-header">
          <div className="vcon-header-info">
            <div className="vcon-title-group">
              <h2>
                <span>🩺</span> AURA Telehealth Consultation
              </h2>
              <p>
                {consultationDetails?.reason || 'Clinical Consultation'} • With {headerOtherParty}
              </p>
            </div>
          </div>

          <div className="vcon-badge-row">
            <div className="vcon-timer">
              <span className="vcon-pulse-dot" />
              {formatCallTime(duration)}
            </div>

            <span
              className={`vcon-status-pill ${
                connectionStatus === 'connected' ? 'connected' : 'waiting'
              }`}
            >
              {connectionStatus === 'connected'
                ? 'P2P Encrypted • Live'
                : 'Waiting for ' + otherPersonRole + '...'}
            </span>

            <button
              type="button"
              className="vcon-room-tag"
              title="Click to copy Room Code"
              onClick={handleCopyRoomId}
            >
              {copiedNotice ? '✓ Copied ID' : `Room: ${roomId.slice(-6).toUpperCase()}`}
            </button>
          </div>
        </header>

        {callNotice && (
          <div className="vcon-call-notice" role="status">
            {callNotice}
          </div>
        )}

        <div className="vcon-body">
          <div className="vcon-stage">
            <div className="vcon-video-grid">
              {remoteParticipants.length === 0 ? (
                <div className="vcon-video-box">
                  <div className="vcon-placeholder-card">
                    <div className="vcon-placeholder-avatar">
                      <FiUser aria-hidden="true" />
                    </div>
                    <h3>Waiting for {otherPersonRole}...</h3>
                    <p>
                      The encrypted video and voice session will start automatically
                      when the other participant joins.
                    </p>
                  </div>
                </div>
              ) : (
                remoteParticipants.map((participant) => {
                  const canShowVideo =
                    participant.stream &&
                    (participant.isScreenSharing ||
                      (!participant.isVideoOff && hasLiveVideo(participant.stream)));
                  const canPlayAudio =
                    participant.stream && hasLiveAudio(participant.stream);

                  return (
                  <div className="vcon-video-box" key={participant.socketId}>
                    {canShowVideo ? (
                      <video
                        autoPlay
                        playsInline
                        ref={(element) => {
                          if (element && element.srcObject !== participant.stream) {
                            element.srcObject = participant.stream;
                            element.play?.().catch(() => {});
                          }
                        }}
                      />
                    ) : (
                      <div className="vcon-placeholder-card">
                        <ParticipantAvatar
                          profilePic={participant.profilePic}
                          displayName={participant.displayName || participant.username}
                        />
                        <h3>{participant.displayName || participant.username}</h3>
                        <p>
                          {participant.isVideoOff
                            ? 'Camera is off'
                            : 'Connecting securely...'}
                        </p>
                      </div>
                    )}
                    {canPlayAudio && !canShowVideo && (
                      <audio
                        autoPlay
                        ref={(element) => {
                          if (element && element.srcObject !== participant.stream) {
                            element.srcObject = participant.stream;
                            element.play?.().catch(() => {});
                          }
                        }}
                      />
                    )}
                    <div className="vcon-participant-label">
                      <span>
                        {participant.displayName || participant.username || 'Participant'}
                      </span>
                      {participant.isMuted && (
                        <FiMicOff aria-label="Microphone muted" />
                      )}
                      {participant.isScreenSharing && <span>Sharing screen</span>}
                    </div>
                  </div>
                  );
                })
              )}
            </div>

            <div className="vcon-pip-box">
              {isScreenSharing || (localStream && !isVideoOff) ? (
                <video
                  ref={localVideoRef}
                  className={isScreenSharing ? 'vcon-pip-unmirrored' : ''}
                  autoPlay
                  playsInline
                  muted
                />
              ) : (
                <div className="vcon-local-camera-off">
                  <ParticipantAvatar profilePic={localProfilePic} displayName={displayName} />
                  {isVideoOff ? 'Camera Off' : 'No Camera'}
                </div>
              )}
              <div className="vcon-participant-label">
                <span>You ({displayName})</span>
                {isScreenSharing && <span>Sharing screen</span>}
                {isMuted && <span style={{ color: '#ef4444' }}>🔇</span>}
              </div>
            </div>
          </div>

          {isChatOpen && (
            <aside className="vcon-chat-drawer">
              <div className="vcon-chat-header">
                <h4>Chat</h4>
                <button
                  type="button"
                  aria-label="Close chat"
                  onClick={() => setIsChatOpen(false)}
                  style={{
                    border: 'none',
                    background: 'none',
                    fontSize: '18px',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <FiX aria-hidden="true" />
                </button>
              </div>

              <div className="vcon-chat-messages">
                {chatMessages.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      fontSize: '12px',
                      color: 'var(--text-secondary)',
                      marginTop: '30px',
                    }}
                  >
                    No messages yet. Send a message here.
                  </div>
                ) : (
                  chatMessages.map((msg) => {
                    const isMine = msg.senderUsername === username;
                    return (
                      <div
                        key={msg.id}
                        className={`vcon-chat-msg ${isMine ? 'mine' : 'other'}`}
                      >
                        <div className="vcon-chat-msg-header">
                          <strong>{isMine ? 'You' : msg.senderName}</strong>
                          <span>{msg.timestamp}</span>
                        </div>
                        <div>{msg.message}</div>
                      </div>
                    );
                  })
                )}
                <div ref={chatBottomRef} />
              </div>

              <form className="vcon-chat-input-bar" onSubmit={handleSendChatMessage}>
                <input
                  type="text"
                  className="vcon-chat-input"
                  placeholder="Type a message..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                />
                <button type="submit" className="vcon-chat-send-btn">
                  Send
                </button>
              </form>
            </aside>
          )}
        </div>

        <footer className="vcon-controls">
          <button
            type="button"
            className={`vcon-ctrl-btn ${isMuted ? 'off' : ''}`}
            onClick={handleToggleAudio}
            title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <FiMicOff aria-hidden="true" /> : <FiMic aria-hidden="true" />}
          </button>

          <button
            type="button"
            className={`vcon-ctrl-btn ${isVideoOff ? 'off' : ''}`}
            onClick={handleToggleVideo}
            title={isVideoOff ? 'Turn Video On' : 'Turn Video Off'}
            aria-label={isVideoOff ? 'Turn camera on' : 'Turn camera off'}
          >
            {isVideoOff ? <FiCameraOff aria-hidden="true" /> : <FiCamera aria-hidden="true" />}
          </button>

          <button
            type="button"
            className={`vcon-ctrl-btn ${isScreenSharing ? 'active-feature' : ''}`}
            onClick={handleToggleScreenShare}
            title={isScreenSharing ? 'Stop Screen Sharing' : 'Share Screen'}
            aria-label={isScreenSharing ? 'Stop screen sharing' : 'Share screen'}
          >
            <FiMonitor aria-hidden="true" />
          </button>

          <div className="vcon-device-wrap">
            <button
              type="button"
              className={`vcon-ctrl-btn ${showDeviceMenu ? 'active-feature' : ''}`}
              onClick={() => {
                setShowDeviceMenu((prev) => {
                  const next = !prev;
                  if (next) void refreshMediaDevices();
                  return next;
                });
              }}
              title="Audio & Video Devices"
              aria-label="Audio and video device settings"
            >
              <FiSliders aria-hidden="true" />
            </button>

            {showDeviceMenu && (
              <div className="vcon-device-popover" role="dialog" aria-label="Device settings">
                <div className="vcon-device-row">
                  <label htmlFor="vcon-mic-select">Microphone</label>
                  <select
                    id="vcon-mic-select"
                    className="vcon-device-select"
                    value={selectedAudioDeviceId}
                    onChange={(event) => handleSwitchAudioDevice(event.target.value)}
                    disabled={audioDevices.length === 0}
                  >
                    {audioDevices.length === 0 ? (
                      <option value="">No microphones found</option>
                    ) : (
                      audioDevices.map((device, index) => (
                        <option key={device.deviceId || index} value={device.deviceId}>
                          {device.label || `Microphone ${index + 1}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="vcon-device-row">
                  <label htmlFor="vcon-cam-select">Camera</label>
                  <select
                    id="vcon-cam-select"
                    className="vcon-device-select"
                    value={selectedVideoDeviceId}
                    onChange={(event) => handleSwitchVideoDevice(event.target.value)}
                    disabled={videoDevices.length === 0}
                  >
                    {videoDevices.length === 0 ? (
                      <option value="">No cameras found</option>
                    ) : (
                      videoDevices.map((device, index) => (
                        <option key={device.deviceId || index} value={device.deviceId}>
                          {device.label || `Camera ${index + 1}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`vcon-ctrl-btn ${isChatOpen ? 'active-feature' : ''}`}
            onClick={() => {
              setIsChatOpen((prev) => {
                const next = !prev;
                if (next) setUnreadChat(0);
                return next;
              });
            }}
            title="Toggle Live Chat"
            aria-label={isChatOpen ? 'Close chat' : 'Open chat'}
            style={{ position: 'relative' }}
          >
            <FiMessageSquare aria-hidden="true" />
            {unreadChat > 0 && !isChatOpen && (
              <span
                style={{
                  position: 'absolute',
                  top: '-4px',
                  right: '-4px',
                  background: '#dc2626',
                  color: '#fff',
                  borderRadius: '50%',
                  width: '18px',
                  height: '18px',
                  fontSize: '11px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                }}
              >
                {unreadChat}
              </span>
            )}
          </button>

          {role === 'doctor' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                className="vcon-ctrl-btn leave-call-btn"
                onClick={handleLeaveCall}
                title="Leave this consultation"
                aria-label="Leave consultation"
              >
                <FiPhoneOff aria-hidden="true" />
                <span>Leave call</span>
              </button>
              <button
                type="button"
                className="vcon-ctrl-btn end-call"
                onClick={handleEndCallForEveryone}
                title="End consultation for everyone"
                aria-label="End consultation for everyone"
              >
                <FiPhoneOff aria-hidden="true" />
                <span>End for everyone</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="vcon-ctrl-btn end-call"
              onClick={handleLeaveCall}
              title="Leave this consultation"
              aria-label="Leave consultation"
            >
              <FiPhoneOff aria-hidden="true" />
              <span>Leave call</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

export default VideoConsultation;
