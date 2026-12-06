import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  BarChart3,
  Camera,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Flag,
  Heart,
  Lock,
  Music2,
  Play,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Album, Playlist, Song, UserProfile } from '../types';
import { apiRequest } from '../lib/api';

interface ProfileViewProps {
  username: string;
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onPlaySong: (song: Song, list: Song[]) => void;
  onOpenSongDetail: (song: Song) => void;
  onOpenProfile: (username: string) => void;
  onShareItem: (itemType: 'profile' | 'song' | 'album' | 'playlist', itemId: number, label: string) => void;
  onSongDeleted: (songId: number) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  username,
  currentUser,
  onUserUpdated,
  onPlaySong,
  onOpenSongDetail,
  onOpenProfile,
  onShareItem,
  onSongDeleted,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [canViewContent, setCanViewContent] = useState(true);
  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'songs' | 'playlists' | 'albums' | 'stats'>('songs');

  const [showEdit, setShowEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    artistName: '',
    username: '',
    bio: '',
    country: '',
    showCountry: true,
    externalLinks: [] as Array<{ label: string; url: string }>,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [followModal, setFollowModal] = useState<'followers' | 'following' | null>(null);
  const [followList, setFollowList] = useState<UserProfile[]>([]);
  const [pendingRequests, setPendingRequests] = useState<UserProfile[]>([]);
  const [copied, setCopied] = useState(false);
  const [actionMsg, setActionMsg] = useState('');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const loadProfile = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{
        profile: UserProfile;
        canViewContent: boolean;
        songs: Song[];
        albums: Album[];
        playlists: Playlist[];
      }>(`/api/users/${encodeURIComponent(username)}`);
      setProfile(res.profile);
      setCanViewContent(res.canViewContent);
      setSongs(res.songs || []);
      setAlbums(res.albums || []);
      setPlaylists(res.playlists || []);
      setEditForm({
        firstName: res.profile.firstName,
        lastName: res.profile.lastName,
        artistName: res.profile.artistName,
        username: res.profile.username,
        bio: res.profile.bio || '',
        country: res.profile.country || 'Paraguay',
        showCountry: res.profile.showCountry,
        externalLinks: res.profile.externalLinks || [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el perfil.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [username]);

  const isOwnProfile = profile?.id === currentUser.id;

  const handleFollowToggle = async () => {
    if (!profile) return;
    setActionMsg('');
    try {
      if (profile.relation.followingStatus === 'accepted' || profile.relation.followingStatus === 'pending') {
        await apiRequest(`/api/users/${profile.id}/follow`, { method: 'DELETE' });
      } else {
        await apiRequest(`/api/users/${profile.id}/follow`, { method: 'POST' });
      }
      await loadProfile();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo actualizar el seguimiento.');
    }
  };

  const openFollowModal = async (kind: 'followers' | 'following') => {
    if (!profile) return;
    setFollowModal(kind);
    try {
      if (kind === 'followers') {
        const res = await apiRequest<{ followers: UserProfile[]; pendingRequests: UserProfile[] }>(
          `/api/users/${profile.id}/followers`
        );
        setFollowList(res.followers);
        setPendingRequests(res.pendingRequests || []);
      } else {
        const res = await apiRequest<{ following: UserProfile[] }>(`/api/users/${profile.id}/following`);
        setFollowList(res.following);
        setPendingRequests([]);
      }
    } catch {
      setFollowList([]);
    }
  };

  const respondFollowRequest = async (followerId: number, action: 'accept' | 'reject') => {
    await apiRequest(`/api/follow-requests/${followerId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    await openFollowModal('followers');
    await loadProfile();
  };

  const handleUploadMedia = async (file: File, kind: 'avatar' | 'cover') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', kind);
    try {
      const res = await apiRequest<{ url: string; user: UserProfile }>('/api/profile/media', {
        method: 'POST',
        body: fd,
      });
      onUserUpdated(res.user);
      await loadProfile();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error subiendo imagen.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    setActionMsg('');
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      onUserUpdated(res.user);
      setShowEdit(false);
      if (res.user.username !== username) {
        onOpenProfile(res.user.username);
      } else {
        await loadProfile();
      }
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error guardando cambios.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopyProfileLink = () => {
    if (!profile) return;
    const url = `${window.location.origin}/?u=${encodeURIComponent(profile.username)}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleBlockUser = async () => {
    if (!profile) return;
    try {
      await apiRequest(`/api/users/${profile.id}/block`, { method: 'POST' });
      setActionMsg(`Bloqueaste a @${profile.username}.`);
      onOpenProfile(currentUser.username);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo bloquear.');
    }
  };

  const handleReportUser = async () => {
    if (!profile) return;
    const reason = window.prompt('Motivo del reporte (ej. suplantación, contenido inapropiado):');
    if (!reason) return;
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'user', targetId: profile.id, reason }),
      });
      setActionMsg('Reporte enviado al equipo de moderación.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error enviando reporte.');
    }
  };

  const handleDeleteSong = async (songId: number) => {
    try {
      await apiRequest(`/api/songs/${songId}`, { method: 'DELETE' });
      setSongs((prev) => prev.filter((s) => s.id !== songId));
      onSongDeleted(songId);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-6 space-y-4">
        <div className="h-44 rounded-2xl bg-zinc-900 animate-pulse" />
        <div className="h-24 rounded-2xl bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="max-w-xl mx-auto p-8 text-center rounded-2xl bg-[#111116] border border-zinc-800">
        <p className="text-zinc-300">{error || 'Perfil no encontrado.'}</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadMedia(f, 'avatar');
        }}
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadMedia(f, 'cover');
        }}
      />

      {/* Profile Header Card */}
      <div className="rounded-2xl bg-[#0e0e13] border border-zinc-800/90 overflow-hidden">
        {/* Cover */}
        <div className="h-36 md:h-52 relative bg-gradient-to-r from-[#28060a] via-[#130b10] to-[#0a0a0f]">
          {profile.coverUrl && (
            <img
              src={profile.coverUrl}
              alt="Portada"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0e0e13] via-transparent to-black/20" />
          {isOwnProfile && (
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-black/70 hover:bg-black text-xs text-white border border-zinc-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-red-500" />
              Cambiar portada
            </button>
          )}
        </div>

        {/* Avatar + Identity */}
        <div className="px-5 md:px-8 pb-6 -mt-12 relative z-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative w-24 h-24 md:w-28 md:h-28 rounded-full border-4 border-[#0e0e13] bg-zinc-900 overflow-hidden shrink-0 flex items-center justify-center">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.artistName}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-3xl font-display font-bold text-red-500">
                    {profile.firstName.charAt(0).toUpperCase()}
                  </span>
                )}
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="absolute inset-0 bg-black/55 opacity-0 hover:opacity-100 flex items-center justify-center text-white transition-opacity cursor-pointer"
                    title="Cambiar foto de perfil"
                  >
                    <Camera className="w-5 h-5" />
                  </button>
                )}
              </div>

              <div className="pb-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl font-display font-bold text-white">{profile.artistName}</h1>
                  {profile.emailVerified && (
                    <ShieldCheck className="w-5 h-5 text-red-500" aria-label="Cuenta verificada" />
                  )}
                </div>
                <p className="text-sm text-zinc-400">
                  @{profile.username}
                  {profile.country ? ` · ${profile.country}` : ''}
                  {profile.relation.isMutual ? ' · AMIGOS (Conexión Mutua)' : ''}
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              {isOwnProfile ? (
                <button
                  type="button"
                  onClick={() => setShowEdit(true)}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  Editar Perfil
                </button>
              ) : (
                <>
                  {profile.role === 'creator_admin' && profile.relation.followingStatus === 'accepted' ? (
                    <button
                      type="button"
                      disabled
                      className="px-4 py-2 rounded-xl bg-zinc-900 border border-red-700/60 text-red-400 text-sm font-semibold inline-flex items-center gap-2"
                    >
                      <Lock className="w-4 h-4" />
                      Siguiendo al Creador
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleFollowToggle}
                      className={`px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
                        profile.relation.followingStatus === 'accepted'
                          ? 'bg-zinc-900 border border-zinc-700 text-zinc-200 hover:border-red-500'
                          : profile.relation.followingStatus === 'pending'
                          ? 'bg-zinc-900 border border-amber-700/60 text-amber-300'
                          : 'bg-red-600 hover:bg-red-500 text-white'
                      }`}
                    >
                      {profile.relation.followingStatus === 'accepted' ? (
                        <>
                          <UserCheck className="w-4 h-4" /> Siguiendo
                        </>
                      ) : profile.relation.followingStatus === 'pending' ? (
                        'Solicitud enviada'
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4" /> Seguir
                        </>
                      )}
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={handleCopyProfileLink}
                className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copiado' : 'Copiar enlace'}
              </button>

              <button
                type="button"
                onClick={() => onShareItem('profile', profile.id, `@${profile.username}`)}
                className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 cursor-pointer"
                title="Compartir perfil en POMELIX"
              >
                <Share2 className="w-4 h-4" />
              </button>

              {!isOwnProfile && profile.role !== 'creator_admin' && (
                <>
                  <button
                    type="button"
                    onClick={handleReportUser}
                    className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-amber-400 cursor-pointer"
                    title="Reportar usuario"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleBlockUser}
                    className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-red-400 cursor-pointer"
                    title="Bloquear usuario"
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {actionMsg && <p className="mt-3 text-xs text-amber-400">{actionMsg}</p>}

          {/* Bio & External Links */}
          {profile.bio && <p className="mt-4 text-sm text-zinc-300 max-w-2xl leading-relaxed">{profile.bio}</p>}

          {profile.externalLinks?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-4">
              {profile.externalLinks.map((lnk, idx) => (
                <a
                  key={idx}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {lnk.label}
                </a>
              ))}
            </div>
          )}

          {/* Tabular Metrics Strip */}
          <div className="mt-6 pt-5 border-t border-zinc-800/80 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => openFollowModal('followers')}
              className="text-left group cursor-pointer"
            >
              <p className="text-xl font-display font-bold font-mono-num text-white group-hover:text-red-400">
                {profile.followersCount.toLocaleString('es-PY')}
              </p>
              <p className="text-xs text-zinc-400">Seguidores</p>
            </button>
            <button
              type="button"
              onClick={() => openFollowModal('following')}
              className="text-left group cursor-pointer"
            >
              <p className="text-xl font-display font-bold font-mono-num text-white group-hover:text-red-400">
                {profile.followingCount.toLocaleString('es-PY')}
              </p>
              <p className="text-xs text-zinc-400">Siguiendo</p>
            </button>
            <div>
              <p className="text-xl font-display font-bold font-mono-num text-white">
                {profile.likesReceivedCount.toLocaleString('es-PY')}
              </p>
              <p className="text-xs text-zinc-400">Me gusta recibidos</p>
            </div>
            <div>
              <p className="text-xl font-display font-bold font-mono-num text-white">
                {profile.totalViewsCount.toLocaleString('es-PY')}
              </p>
              <p className="text-xs text-zinc-400">Visualizaciones</p>
            </div>
          </div>
        </div>
      </div>

      {/* Content Gate for Private Profiles */}
      {!canViewContent ? (
        <div className="p-10 rounded-2xl bg-[#0e0e13] border border-zinc-800 text-center space-y-2">
          <Lock className="w-8 h-8 text-red-500 mx-auto" />
          <h3 className="text-lg font-display font-semibold text-white">Esta cuenta es privada</h3>
          <p className="text-sm text-zinc-400">Sigue a @{profile.username} y espera su aprobación para escuchar su música.</p>
        </div>
      ) : (
        <>
          {/* Section Tabs */}
          <div className="flex items-center gap-2 border-b border-zinc-800 pb-2 overflow-x-auto">
            {[
              { id: 'songs', label: `Mis Canciones (${songs.length})` },
              { id: 'playlists', label: `Playlists (${playlists.length})` },
              { id: 'albums', label: `Álbumes (${albums.length})` },
              ...(isOwnProfile ? [{ id: 'stats', label: 'Estadísticas' }] : []),
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  tab === t.id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'songs' && (
            <div className="space-y-2">
              {songs.length === 0 ? (
                <p className="text-sm text-zinc-400 py-8 text-center">No hay canciones publicadas todavía.</p>
              ) : (
                songs.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl bg-[#0e0e13] border border-zinc-800/80 hover:border-zinc-700 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onPlaySong(s, songs)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="w-12 h-12 rounded-lg bg-zinc-900 overflow-hidden shrink-0 flex items-center justify-center relative group">
                        {s.cover_url ? (
                          <img src={s.cover_url} alt={s.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          <Music2 className="w-5 h-5 text-red-500" />
                        )}
                        <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 text-white" />
                        </span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {s.title} {s.status !== 'published' ? `(${s.status})` : ''}
                        </p>
                        <p className="text-xs text-zinc-400 truncate font-mono-num">
                          {s.artist_display} · {s.views_count} vistas · {s.likes_count || 0} me gusta
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenSongDetail(s)}
                        className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-200 cursor-pointer"
                      >
                        Detalles
                      </button>
                      {(isOwnProfile || currentUser.role === 'creator_admin') && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSong(s.id)}
                          className="p-2 rounded-lg text-zinc-500 hover:text-red-400 cursor-pointer"
                          title="Eliminar canción"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'playlists' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {playlists.length === 0 ? (
                <p className="text-sm text-zinc-400 col-span-full text-center py-8">Sin playlists públicas.</p>
              ) : (
                playlists.map((pl) => (
                  <div key={pl.id} className="p-4 rounded-xl bg-[#0e0e13] border border-zinc-800 space-y-1">
                    <h4 className="font-display font-semibold text-white">{pl.title}</h4>
                    <p className="text-xs text-zinc-400">{pl.tracks_count || 0} canciones</p>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'albums' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {albums.length === 0 ? (
                <p className="text-sm text-zinc-400 col-span-full text-center py-8">Sin álbumes publicados.</p>
              ) : (
                albums.map((alb) => (
                  <div key={alb.id} className="p-4 rounded-xl bg-[#0e0e13] border border-zinc-800 flex items-center gap-3">
                    <div className="w-14 h-14 rounded-lg bg-zinc-900 overflow-hidden shrink-0 flex items-center justify-center">
                      {alb.cover_url ? (
                        <img src={alb.cover_url} alt={alb.title} className="w-full h-full object-cover" />
                      ) : (
                        <Music2 className="w-6 h-6 text-red-500" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-display font-semibold text-white truncate">{alb.title}</h4>
                      <p className="text-xs text-zinc-400">{alb.tracks_count || 0} pistas</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'stats' && isOwnProfile && (
            <div className="rounded-2xl bg-[#0e0e13] border border-zinc-800 p-5 space-y-4">
              <div className="flex items-center gap-2 text-white font-display font-semibold">
                <BarChart3 className="w-5 h-5 text-red-500" />
                Rendimiento real de tu música
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="py-2 pr-4">Canción</th>
                      <th className="py-2 px-3 text-right">Visualizaciones</th>
                      <th className="py-2 px-3 text-right">Me gusta</th>
                      <th className="py-2 px-3 text-right">Comentarios</th>
                      <th className="py-2 pl-3 text-right">Compartidos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {songs.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-4 font-medium text-white">{s.title}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-zinc-300">{s.views_count}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-zinc-300">{s.likes_count || 0}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-zinc-300">{s.comments_count || 0}</td>
                        <td className="py-2.5 pl-3 text-right font-mono-num text-zinc-300">{s.shares_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Followers / Following Modal */}
      {followModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#111116] border border-zinc-800 overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
              <h3 className="font-display font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-red-500" />
                {followModal === 'followers' ? `Seguidores (${profile.followersCount})` : `Siguiendo (${profile.followingCount})`}
              </h3>
              <button type="button" onClick={() => setFollowModal(null)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 space-y-4">
              {isOwnProfile && followModal === 'followers' && pendingRequests.length > 0 && (
                <div className="space-y-2 pb-3 border-b border-zinc-800">
                  <p className="text-xs font-semibold text-amber-400">Solicitudes pendientes</p>
                  {pendingRequests.map((reqUser) => (
                    <div key={reqUser.id} className="flex items-center justify-between gap-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setFollowModal(null);
                          onOpenProfile(reqUser.username);
                        }}
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <p className="text-sm font-medium text-white truncate">{reqUser.artistName}</p>
                        <p className="text-xs text-zinc-400 truncate">@{reqUser.username}</p>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => respondFollowRequest(reqUser.id, 'accept')}
                          className="px-2.5 py-1 rounded-lg bg-red-600 text-xs text-white font-semibold cursor-pointer"
                        >
                          Aceptar
                        </button>
                        <button
                          type="button"
                          onClick={() => respondFollowRequest(reqUser.id, 'reject')}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
                        >
                          Rechazar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {followList.length === 0 ? (
                <p className="text-sm text-zinc-400 text-center py-6">Lista vacía.</p>
              ) : (
                followList.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setFollowModal(null);
                      onOpenProfile(u.username);
                    }}
                    className="w-full flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-zinc-900 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                        {u.avatarUrl ? (
                          <img src={u.avatarUrl} alt={u.artistName} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-sm font-bold text-red-500">{u.firstName.charAt(0)}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{u.artistName}</p>
                        <p className="text-xs text-zinc-400 truncate">
                          @{u.username}
                          {u.relation.isMutual ? ' · AMIGOS' : ''}
                        </p>
                      </div>
                    </div>
                    <Heart className="w-4 h-4 text-zinc-600" />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {showEdit && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-2xl bg-[#111116] border border-zinc-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-white">Editar Perfil</h3>
              <button type="button" onClick={() => setShowEdit(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400">Nombre</label>
                <input
                  type="text"
                  required
                  value={editForm.firstName}
                  onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Apellido</label>
                <input
                  type="text"
                  required
                  value={editForm.lastName}
                  onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400">Nombre artístico</label>
                <input
                  type="text"
                  required
                  value={editForm.artistName}
                  onChange={(e) => setEditForm({ ...editForm, artistName: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Nombre de usuario</label>
                <input
                  type="text"
                  required
                  value={editForm.username}
                  onChange={(e) => setEditForm({ ...editForm, username: e.target.value.replace(/^@+/, '') })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-zinc-400">Biografía</label>
              <textarea
                rows={3}
                value={editForm.bio}
                onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="text-xs text-zinc-400">País</label>
                <input
                  type="text"
                  value={editForm.country}
                  onChange={(e) => setEditForm({ ...editForm, country: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 mt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForm.showCountry}
                  disabled={currentUser.isMinor}
                  onChange={(e) => setEditForm({ ...editForm, showCountry: e.target.checked })}
                  className="accent-red-600"
                />
                Mostrar país en mi perfil
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs text-zinc-400">Enlaces externos (http/https)</label>
                <button
                  type="button"
                  onClick={() =>
                    setEditForm({
                      ...editForm,
                      externalLinks: [...editForm.externalLinks, { label: '', url: '' }].slice(0, 5),
                    })
                  }
                  className="text-xs text-red-400 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar
                </button>
              </div>
              {editForm.externalLinks.map((l, idx) => (
                <div key={idx} className="grid grid-cols-5 gap-2">
                  <input
                    type="text"
                    placeholder="Etiqueta"
                    value={l.label}
                    onChange={(e) => {
                      const next = [...editForm.externalLinks];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setEditForm({ ...editForm, externalLinks: next });
                    }}
                    className="col-span-2 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white"
                  />
                  <input
                    type="url"
                    placeholder="https://..."
                    value={l.url}
                    onChange={(e) => {
                      const next = [...editForm.externalLinks];
                      next[idx] = { ...next[idx], url: e.target.value };
                      setEditForm({ ...editForm, externalLinks: next });
                    }}
                    className="col-span-3 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEdit(false)}
                className="px-4 py-2 rounded-xl bg-zinc-900 text-sm text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold text-white cursor-pointer"
              >
                {savingEdit ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
