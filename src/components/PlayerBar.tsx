import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  Maximize2,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Song } from '../types';
import { apiRequest, buildSongStreamUrl, getMemoryAuthToken } from '../lib/api';
import { getOfflineTrack } from '../lib/offlineAudio';

export type RepeatMode = 'off' | 'all' | 'one';

// Shared reference to the always-mounted <audio> element so user taps trigger play() synchronously
let mountedAudioEl: HTMLAudioElement | null = null;
let sharedVolume = 0.85;
let sharedMuted = false;
const memoryBlobCache = new Map<number, string>();

function cacheSongBlobUrl(songId: number, url: string) {
  const existing = memoryBlobCache.get(songId);
  if (existing && existing !== url) {
    URL.revokeObjectURL(existing);
  }
  memoryBlobCache.set(songId, url);
  if (memoryBlobCache.size > 4) {
    const oldestKey = memoryBlobCache.keys().next().value;
    if (oldestKey !== undefined && oldestKey !== songId) {
      const oldUrl = memoryBlobCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      memoryBlobCache.delete(oldestKey);
    }
  }
}

// Ensures iOS Safari / iPadOS / WebView uses hardware Playback audio session (ignores silent switch)
// without starting a silent AudioContext buffer that can downgrade session category to Ambient.
function ensurePlaybackAudioSession() {
  try {
    const nav = navigator as Navigator & {
      audioSession?: { type: string };
    };
    if (nav.audioSession && nav.audioSession.type !== 'playback') {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // ignore on browsers without Navigator.audioSession
  }
}

function getPreferredSyncUrl(song: Song): string {
  if (song.offlineBlobUrl) return song.offlineBlobUrl;
  const cached = memoryBlobCache.get(song.id);
  if (cached) return cached;
  return buildSongStreamUrl(song);
}

export function triggerDirectSongPlay(song: Song) {
  ensurePlaybackAudioSession();
  const audio = mountedAudioEl;
  if (!audio) return;
  if (!song.offlineBlobUrl && !memoryBlobCache.has(song.id) && typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  const targetUrl = getPreferredSyncUrl(song);
  try {
    audio.defaultMuted = false;
    audio.muted = sharedMuted;
    audio.volume = sharedVolume;
    const resolvedTarget = new URL(targetUrl, window.location.href).href;
    if (
      audio.src !== resolvedTarget ||
      audio.error ||
      audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE
    ) {
      audio.src = targetUrl;
      audio.load();
    }
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (err?.name !== 'AbortError') {
          console.warn('Direct audio start deferred:', err?.name || err);
        }
      });
    }
  } catch {
    // fallback handled by PlayerBar effect
  }
}

export function triggerDirectTogglePlay(shouldPlay: boolean) {
  if (shouldPlay) ensurePlaybackAudioSession();
  const audio = mountedAudioEl;
  if (!audio) return;
  if (shouldPlay) {
    if (audio.src) {
      audio.defaultMuted = false;
      audio.muted = sharedMuted;
      audio.volume = sharedVolume;
      if (audio.error || audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
        audio.load();
      }
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err?.name !== 'AbortError') {
            console.warn('Direct audio resume deferred:', err?.name || err);
          }
        });
      }
    }
  } else {
    audio.pause();
  }
}

interface PlayerBarProps {
  currentSong: Song | null;
  queue: Song[];
  isPlaying: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  allowDownloads: boolean;
  onTogglePlay: () => void;
  onSetPlaying: (playing: boolean) => void;
  onNext: () => void;
  onPrev: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSelectFromQueue: (song: Song) => void;
  onRemoveFromQueue: (songId: number) => void;
  onToggleLike: (song: Song) => void;
  onDownloadOffline: (song: Song) => void;
  onShareSong: (song: Song) => void;
  onOpenDetail: (song: Song) => void;
  onViewCounted: (songId: number, viewsCount: number) => void;
  isMobileLayout: boolean;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  currentSong,
  queue,
  isPlaying,
  shuffle,
  repeat,
  allowDownloads,
  onTogglePlay,
  onSetPlaying,
  onNext,
  onPrev,
  onToggleShuffle,
  onCycleRepeat,
  onSelectFromQueue,
  onRemoveFromQueue,
  onToggleLike,
  onDownloadOffline,
  onShareSong,
  onOpenDetail,
  onViewCounted,
  isMobileLayout,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [offlineBlobSrc, setOfflineBlobSrc] = useState<{ songId: number; url: string } | null>(null);
  const [fallbackBlobSrc, setFallbackBlobSrc] = useState<{ songId: number; url: string } | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [audioError, setAudioError] = useState('');

  const playSecondsRef = useRef(0);
  const viewReportedSongRef = useRef<number | null>(null);
  const activeOfflineUrlRef = useRef<string | null>(null);
  const blobFetchAbortRef = useRef<AbortController | null>(null);
  const fallbackAttemptedSongRef = useRef<number | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const currentSongRef = useRef(currentSong);
  isPlayingRef.current = isPlaying;
  currentSongRef.current = currentSong;
  sharedVolume = volume;
  sharedMuted = muted;

  useEffect(() => {
    mountedAudioEl = audioRef.current;
    return () => {
      if (mountedAudioEl === audioRef.current) {
        mountedAudioEl = null;
      }
      if (activeOfflineUrlRef.current) {
        URL.revokeObjectURL(activeOfflineUrlRef.current);
        activeOfflineUrlRef.current = null;
      }
      blobFetchAbortRef.current?.abort();
    };
  }, []);

  const loadAuthenticatedBlobFallback = async (song: Song) => {
    if (fallbackAttemptedSongRef.current === song.id) return;
    fallbackAttemptedSongRef.current = song.id;

    const cached = memoryBlobCache.get(song.id);
    if (cached) {
      setFallbackBlobSrc({ songId: song.id, url: cached });
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    blobFetchAbortRef.current?.abort();
    const controller = new AbortController();
    blobFetchAbortRef.current = controller;

    try {
      setAudioError('Cargando audio...');
      const token = getMemoryAuthToken();
      const headers: HeadersInit = { 'X-Requested-With': 'POMELIX' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(buildSongStreamUrl(song), {
        credentials: 'include',
        headers,
        signal: controller.signal,
      });
      if (!res.ok) {
        let msg = 'No se pudo cargar el audio.';
        try {
          const payload = await res.json();
          if (payload?.error) msg = String(payload.error);
        } catch {
          // ignore
        }
        if (currentSongRef.current?.id === song.id) {
          setAudioError(msg);
          onSetPlaying(false);
        }
        return;
      }

      const rawBlob = await res.blob();
      const typedBlob =
        rawBlob.type && rawBlob.type.startsWith('audio/')
          ? rawBlob
          : new Blob([rawBlob], { type: song.mime_type || 'audio/mpeg' });
      const blobUrl = URL.createObjectURL(typedBlob);
      cacheSongBlobUrl(song.id, blobUrl);

      if (currentSongRef.current?.id === song.id) {
        setAudioError('');
        setFallbackBlobSrc({ songId: song.id, url: blobUrl });
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      if (currentSongRef.current?.id === song.id) {
        setAudioError('No se pudo reproducir el audio.');
        onSetPlaying(false);
      }
    }
  };

  // Reset track progress & load IndexedDB Blob when offline
  useEffect(() => {
    let cancelled = false;
    blobFetchAbortRef.current?.abort();
    fallbackAttemptedSongRef.current = null;
    setAudioError('');
    setCurrentTime(0);
    setDuration(currentSong?.duration_seconds || 0);
    playSecondsRef.current = 0;
    viewReportedSongRef.current = null;

    if (activeOfflineUrlRef.current) {
      URL.revokeObjectURL(activeOfflineUrlRef.current);
      activeOfflineUrlRef.current = null;
    }
    setOfflineBlobSrc(null);
    setFallbackBlobSrc(null);

    if (!currentSong || currentSong.offlineBlobUrl) {
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      (async () => {
        try {
          const offline = await getOfflineTrack(currentSong.id);
          if (!cancelled && offline?.audioBlob) {
            const url = URL.createObjectURL(offline.audioBlob);
            activeOfflineUrlRef.current = url;
            setOfflineBlobSrc({ songId: currentSong.id, url });
          }
        } catch {
          // ignore
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [currentSong?.id, currentSong?.offlineBlobUrl]);

  const cachedBlobUrl = currentSong ? memoryBlobCache.get(currentSong.id) || null : null;

  const audioSrc = !currentSong
    ? null
    : currentSong.offlineBlobUrl
      ? currentSong.offlineBlobUrl
      : fallbackBlobSrc?.songId === currentSong.id
        ? fallbackBlobSrc.url
        : cachedBlobUrl
          ? cachedBlobUrl
          : typeof navigator !== 'undefined' && !navigator.onLine
            ? offlineBlobSrc?.songId === currentSong.id
              ? offlineBlobSrc.url
              : null
            : buildSongStreamUrl(currentSong);

  // Synchronize <audio> element src & playback state
  useLayoutEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.defaultMuted = false;
    audio.muted = muted;
    audio.volume = volume;

    if (!audioSrc) {
      if (!currentSong) {
        audio.pause();
        if (audio.hasAttribute('src')) {
          audio.removeAttribute('src');
          audio.load();
        }
      }
      return;
    }

    const resolvedSrc = new URL(audioSrc, window.location.href).href;
    const srcChanged = audio.src !== resolvedSrc;
    if (srcChanged || audio.error) {
      audio.src = audioSrc;
      audio.load();
    }

    if (isPlaying) {
      ensurePlaybackAudioSession();
      if (audio.paused || srcChanged) {
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch((err) => {
            if (err?.name === 'AbortError') return;
            if (err?.name === 'NotAllowedError') {
              setAudioError('Toca Play para iniciar el audio');
              onSetPlaying(false);
            } else if (currentSongRef.current) {
              void loadAuthenticatedBlobFallback(currentSongRef.current);
            }
          });
        }
      }
    } else if (!audio.paused) {
      audio.pause();
    }
  }, [isPlaying, audioSrc, currentSong?.id]);

  // Stall/silent-stream watchdog: if direct stream does not start advancing within 2s, switch to authenticated Blob URL
  useEffect(() => {
    if (!isPlaying || !currentSong || !audioSrc || audioSrc.startsWith('blob:')) return;
    const timer = setTimeout(() => {
      const audio = audioRef.current;
      if (!audio || !isPlayingRef.current) return;
      if (audio.currentTime === 0 && (audio.paused || audio.readyState < 2)) {
        void loadAuthenticatedBlobFallback(currentSong);
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [isPlaying, currentSong?.id, audioSrc]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.defaultMuted = false;
      audioRef.current.muted = muted;
      audioRef.current.volume = volume;
    }
  }, [volume, muted]);

  // Media Session API for Android/iOS/Windows/macOS lock screen controls & OS audio focus
  useEffect(() => {
    if (!currentSong || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentSong.title,
        artist: currentSong.artist_display,
        album: currentSong.album_title || 'POMELIX',
        artwork: currentSong.cover_url
          ? [{ src: currentSong.cover_url, sizes: '512x512', type: 'image/jpeg' }]
          : [],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => {
        triggerDirectTogglePlay(true);
        onSetPlaying(true);
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        triggerDirectTogglePlay(false);
        onSetPlaying(false);
      });
      navigator.mediaSession.setActionHandler('previoustrack', onPrev);
      navigator.mediaSession.setActionHandler('nexttrack', onNext);
    } catch {
      // ignore unsupported MediaSession handlers on older browsers
    }
  }, [currentSong, isPlaying, onPrev, onNext, onSetPlaying]);

  // Anti-bot playback view tracking (only counts real active playback seconds)
  useEffect(() => {
    if (!isPlaying || !currentSong) return;
    const interval = setInterval(async () => {
      const audio = audioRef.current;
      if (!audio || audio.paused || audio.currentTime <= 0) return;
      playSecondsRef.current += 1;
      const reqMin = currentSong.duration_seconds > 0 && currentSong.duration_seconds < 15 ? 3 : 8;
      if (
        playSecondsRef.current >= reqMin &&
        viewReportedSongRef.current !== currentSong.id &&
        navigator.onLine
      ) {
        viewReportedSongRef.current = currentSong.id;
        try {
          const res = await apiRequest<{ counted: boolean; viewsCount: number }>(
            `/api/songs/${currentSong.id}/play`,
            {
              method: 'POST',
              body: JSON.stringify({ elapsedSeconds: playSecondsRef.current }),
            }
          );
          if (res.counted) {
            onViewCounted(currentSong.id, res.viewsCount);
          }
        } catch {
          // ignore network hiccup
        }
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isPlaying, currentSong?.id]);

  const handleSeek = (val: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      <audio
        ref={audioRef}
        playsInline
        preload="auto"
        onPlay={(e) => {
          e.currentTarget.defaultMuted = false;
          e.currentTarget.muted = muted;
          e.currentTarget.volume = volume;
        }}
        onPlaying={(e) => {
          e.currentTarget.defaultMuted = false;
          e.currentTarget.muted = muted;
          e.currentTarget.volume = volume;
          setAudioError('');
        }}
        onCanPlay={(e) => {
          e.currentTarget.defaultMuted = false;
          e.currentTarget.muted = muted;
          e.currentTarget.volume = volume;
          if (isPlayingRef.current && e.currentTarget.paused) {
            const p = e.currentTarget.play();
            if (p && typeof p.catch === 'function') {
              p.catch((err) => {
                if (err?.name === 'NotAllowedError') {
                  setAudioError('Toca Play para iniciar el audio');
                  onSetPlaying(false);
                }
              });
            }
          }
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          if (t > 0 && audioError) setAudioError('');
        }}
        onLoadedMetadata={(e) => {
          e.currentTarget.defaultMuted = false;
          e.currentTarget.muted = muted;
          e.currentTarget.volume = volume;
          const d = e.currentTarget.duration;
          setDuration(Number.isFinite(d) && d > 0 ? d : currentSongRef.current?.duration_seconds || 0);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onEnded={() => {
          if (repeat === 'one' && audioRef.current) {
            audioRef.current.currentTime = 0;
            audioRef.current.play().catch(() => {});
          } else {
            onNext();
          }
        }}
        onError={(e) => {
          const activeSrc = e.currentTarget.getAttribute('src') || '';
          if (!activeSrc) return;
          const mediaErr = e.currentTarget.error;
          if (mediaErr && mediaErr.code === 1) return;
          if (!activeSrc.startsWith('blob:') && currentSongRef.current) {
            void loadAuthenticatedBlobFallback(currentSongRef.current);
            return;
          }
          setAudioError('No se pudo reproducir el audio.');
          onSetPlaying(false);
        }}
      />

      {currentSong && (
        <>
          {/* Compact persistent bar (above bottom nav on mobile, bottom full width on desktop) */}
          <div
            className={`fixed left-0 right-0 z-30 border-t border-zinc-800/90 bg-[#0b0b0f]/95 backdrop-blur-md ${
              isMobileLayout ? 'bottom-16' : 'bottom-0'
            }`}
          >
        {/* Top thin progress track */}
        <div className="h-0.5 w-full bg-zinc-800">
          <div className="h-full bg-red-600 transition-all duration-150" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="max-w-7xl mx-auto px-3 md:px-6 h-16 flex items-center justify-between gap-3">
          {/* Song Identity */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
          >
            <div className="w-11 h-11 rounded-lg bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
              {currentSong.cover_url ? (
                <img
                  src={currentSong.cover_url}
                  alt={currentSong.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Music2 className="w-5 h-5 text-red-500" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate group-hover:text-red-400 transition-colors">
                {currentSong.title}
              </p>
              <p className="text-xs text-zinc-400 truncate">
                {currentSong.artist_display}
                {audioError ? ` · ${audioError}` : ''}
              </p>
            </div>
          </button>

          {/* Main Playback Controls */}
          <div className="flex items-center gap-1 md:gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleShuffle}
              title="Aleatorio"
              className={`hidden md:flex p-2 rounded-lg transition-colors cursor-pointer ${
                shuffle ? 'text-red-500 bg-red-500/10' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onPrev}
              title="Anterior"
              className="p-2 rounded-lg text-zinc-200 hover:text-white hover:bg-zinc-800 cursor-pointer"
            >
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (!isPlaying && audioRef.current?.error) {
                  fallbackAttemptedSongRef.current = null;
                }
                onTogglePlay();
              }}
              title={isPlaying ? 'Pausar' : 'Reproducir'}
              className="w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={onNext}
              title="Siguiente"
              className="p-2 rounded-lg text-zinc-200 hover:text-white hover:bg-zinc-800 cursor-pointer"
            >
              <SkipForward className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onCycleRepeat}
              title="Repetir"
              className={`hidden md:flex p-2 rounded-lg transition-colors cursor-pointer ${
                repeat !== 'off' ? 'text-red-500 bg-red-500/10' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeat === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>
          </div>

          {/* Desktop Seek & Utilities */}
          <div className="hidden lg:flex items-center gap-3 w-72 shrink-0">
            <span className="text-xs font-mono-num text-zinc-400 w-10 text-right">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 1}
              value={currentTime}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="w-full accent-red-600 cursor-pointer h-1.5"
              aria-label="Progreso de reproducción"
            />
            <span className="text-xs font-mono-num text-zinc-400 w-10">{formatTime(duration)}</span>
          </div>

          <div className="hidden md:flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onToggleLike(currentSong)}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                currentSong.liked_by_me ? 'text-red-500' : 'text-zinc-400 hover:text-white'
              }`}
              title="Me gusta"
            >
              <Heart className="w-4 h-4" fill={currentSong.liked_by_me ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={() => setMuted(!muted)}
              className="p-2 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              title="Silenciar"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setMuted(false);
                setVolume(Number(e.target.value));
              }}
              className="w-16 accent-red-600 cursor-pointer h-1"
              aria-label="Volumen"
            />
            <button
              type="button"
              onClick={() => setShowQueue(!showQueue)}
              className={`p-2 rounded-lg cursor-pointer ${showQueue ? 'text-red-500 bg-red-500/10' : 'text-zinc-400 hover:text-white'}`}
              title="Cola de reproducción"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="p-2 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              title="Expandir reproductor"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Queue Drawer */}
      {showQueue && (
        <div className="fixed right-4 bottom-20 z-40 w-80 max-h-96 rounded-2xl bg-[#111116] border border-zinc-800 shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-white">Cola de reproducción ({queue.length})</h3>
            <button
              type="button"
              onClick={() => setShowQueue(false)}
              className="p-1 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-y-auto divide-y divide-zinc-800/70">
            {queue.length === 0 ? (
              <p className="p-4 text-xs text-zinc-400">La cola está vacía.</p>
            ) : (
              queue.map((qSong) => (
                <div
                  key={qSong.id}
                  className={`px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-zinc-900/70 ${
                    qSong.id === currentSong.id ? 'bg-red-950/30' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectFromQueue(qSong)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className={`text-xs font-medium truncate ${qSong.id === currentSong.id ? 'text-red-400' : 'text-white'}`}>
                      {qSong.title}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">{qSong.artist_display}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveFromQueue(qSong.id)}
                    className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                    title="Quitar de la cola"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Full-Screen Now Playing Sheet ("Reproduciendo") */}
      {expanded && (
        <div className="fixed inset-0 z-50 bg-[#070709] flex flex-col overflow-y-auto">
          <div className="max-w-3xl w-full mx-auto px-5 py-6 flex flex-col flex-1 justify-between gap-6">
            {/* Top Bar */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 hover:text-white cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
              <span className="text-sm font-display font-semibold text-white">Reproduciendo</span>
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  onOpenDetail(currentSong);
                }}
                className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-medium text-zinc-200 hover:text-white cursor-pointer"
              >
                Comentarios y stats
              </button>
            </div>

            {/* Artwork */}
            <div className="flex flex-col items-center">
              <div className="w-full max-w-sm aspect-square rounded-3xl overflow-hidden border border-red-900/40 bg-gradient-to-br from-red-950/40 via-[#101016] to-black shadow-2xl flex items-center justify-center">
                {currentSong.cover_url ? (
                  <img
                    src={currentSong.cover_url}
                    alt={currentSong.title}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Music2 className="w-24 h-24 text-red-500" />
                )}
              </div>

              <div className="w-full max-w-sm mt-6 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-2xl font-display font-bold text-white truncate">{currentSong.title}</h2>
                  <p className="text-sm text-zinc-400 truncate mt-0.5">{currentSong.artist_display}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleLike(currentSong)}
                  className={`p-2.5 rounded-xl border border-zinc-800 cursor-pointer shrink-0 ${
                    currentSong.liked_by_me ? 'text-red-500 bg-red-950/40 border-red-800/50' : 'text-zinc-300 bg-zinc-900'
                  }`}
                >
                  <Heart className="w-5 h-5" fill={currentSong.liked_by_me ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>

            {/* Seek + Main Controls */}
            <div className="w-full max-w-sm mx-auto space-y-5">
              <div>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  value={currentTime}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  className="w-full accent-red-600 cursor-pointer h-1.5"
                />
                <div className="flex justify-between text-xs font-mono-num text-zinc-400 mt-1.5">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  className={`p-3 rounded-xl cursor-pointer ${shuffle ? 'text-red-500 bg-red-500/10' : 'text-zinc-400 hover:text-white'}`}
                >
                  <Shuffle className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={onPrev}
                  className="p-3 rounded-xl text-white hover:bg-zinc-900 cursor-pointer"
                >
                  <SkipBack className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isPlaying && audioRef.current?.error) {
                      fallbackAttemptedSongRef.current = null;
                    }
                    onTogglePlay();
                  }}
                  className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg shadow-red-900/40 cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 ml-1" />}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  className="p-3 rounded-xl text-white hover:bg-zinc-900 cursor-pointer"
                >
                  <SkipForward className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={onCycleRepeat}
                  className={`p-3 rounded-xl cursor-pointer ${repeat !== 'off' ? 'text-red-500 bg-red-500/10' : 'text-zinc-400 hover:text-white'}`}
                >
                  {repeat === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
                </button>
              </div>

              {/* Action Row */}
              <div className="flex items-center justify-between pt-2 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => onShareSong(currentSong)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-red-500" />
                  Compartir
                </button>
                {allowDownloads && currentSong.allow_offline === 1 && (
                  <button
                    type="button"
                    onClick={() => onDownloadOffline(currentSong)}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-red-500" />
                    Guardar sin Internet
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowQueue(true)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer"
                >
                  <ListMusic className="w-4 h-4 text-red-500" />
                  Cola ({queue.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </>
  );
};
