import React, { useEffect, useState } from 'react';
import {
  Download,
  Edit2,
  Eye,
  Flag,
  Heart,
  ListPlus,
  MessageCircle,
  Music2,
  Play,
  Reply,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { CommentItem, Playlist, Song, UserProfile } from '../types';
import { apiRequest } from '../lib/api';

interface SongDetailModalProps {
  song: Song;
  currentUser: UserProfile;
  playlists: Playlist[];
  allowDownloads: boolean;
  onClose: () => void;
  onPlay: (song: Song) => void;
  onToggleLike: (song: Song) => void;
  onDownloadOffline: (song: Song) => void;
  onShare: (song: Song) => void;
  onOpenProfile: (username: string) => void;
}

export const SongDetailModal: React.FC<SongDetailModalProps> = ({
  song,
  currentUser,
  playlists,
  allowDownloads,
  onClose,
  onPlay,
  onToggleLike,
  onDownloadOffline,
  onShare,
  onOpenProfile,
}) => {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [likers, setLikers] = useState<Array<{ id: number; username: string; artist_name: string }>>([]);
  const [newComment, setNewComment] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | ''>('');
  const [msg, setMsg] = useState('');
  const [showLikers, setShowLikers] = useState(false);

  const loadComments = async () => {
    try {
      const res = await apiRequest<{ comments: CommentItem[] }>(`/api/songs/${song.id}/comments`);
      setComments(res.comments);
    } catch {
      // ignore
    }
  };

  const loadLikers = async () => {
    try {
      const res = await apiRequest<{ users: Array<{ id: number; username: string; artist_name: string }> }>(
        `/api/songs/${song.id}/likes`
      );
      setLikers(res.users);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadComments();
    loadLikers();
  }, [song.id]);

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    setMsg('');
    try {
      const res = await apiRequest<{ comment: CommentItem }>(`/api/songs/${song.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: newComment, parentId: replyTo?.id ?? null }),
      });
      setComments((prev) => [...prev, res.comment]);
      setNewComment('');
      setReplyTo(null);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'No se pudo publicar el comentario.');
    }
  };

  const handleEditComment = async (id: number) => {
    try {
      await apiRequest(`/api/comments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editText }),
      });
      setComments((prev) => prev.map((c) => (c.id === id ? { ...c, content: editText } : c)));
      setEditingId(null);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'No se pudo editar.');
    }
  };

  const handleDeleteComment = async (id: number) => {
    try {
      await apiRequest(`/api/comments/${id}`, { method: 'DELETE' });
      setComments((prev) => prev.filter((c) => c.id !== id && c.parent_id !== id));
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  };

  const handleLikeComment = async (id: number) => {
    try {
      const res = await apiRequest<{ liked: boolean; likesCount: number }>(`/api/comments/${id}/like`, {
        method: 'POST',
      });
      setComments((prev) =>
        prev.map((c) => (c.id === id ? { ...c, liked_by_me: res.liked ? 1 : 0, likes_count: res.likesCount } : c))
      );
    } catch {
      // ignore
    }
  };

  const handleReportComment = async (id: number) => {
    const reason = window.prompt('Motivo del reporte del comentario:');
    if (!reason) return;
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'comment', targetId: id, reason }),
      });
      setMsg('Comentario reportado para revisión.');
    } catch {
      // ignore
    }
  };

  const handleAddToPlaylist = async () => {
    if (!selectedPlaylistId) return;
    try {
      await apiRequest(`/api/playlists/${selectedPlaylistId}/songs`, {
        method: 'POST',
        body: JSON.stringify({ songId: song.id }),
      });
      setMsg('Canción agregada a la playlist.');
      setSelectedPlaylistId('');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Error al agregar a playlist.');
    }
  };

  const topLevel = comments.filter((c) => !c.parent_id);
  const repliesByParent = comments.reduce<Record<number, CommentItem[]>>((acc, c) => {
    if (c.parent_id) {
      acc[c.parent_id] = acc[c.parent_id] || [];
      acc[c.parent_id].push(c);
    }
    return acc;
  }, {});

  const ownPlaylists = playlists.filter((p) => p.owner_id === currentUser.id);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#101015] border border-zinc-800 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <h3 className="font-display font-bold text-white truncate pr-4">{song.title}</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-6">
          {/* Song Hero + Metrics */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="w-32 h-32 rounded-2xl bg-zinc-900 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
              {song.cover_url ? (
                <img src={song.cover_url} alt={song.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <Music2 className="w-10 h-10 text-red-500" />
              )}
            </div>
            <div className="flex-1 space-y-2">
              <p className="text-lg font-display font-bold text-white">{song.title}</p>
              <button
                type="button"
                onClick={() => {
                  if (song.owner_username) {
                    onClose();
                    onOpenProfile(song.owner_username);
                  }
                }}
                className="text-sm text-red-400 hover:underline cursor-pointer"
              >
                {song.artist_display} {song.owner_username ? `(@${song.owner_username})` : ''}
              </button>
              <p className="text-xs text-zinc-400">
                {song.album_title ? `${song.album_title} · ` : ''}
                {song.genre ? `${song.genre} · ` : ''}
                Publicado el {new Date(song.created_at).toLocaleDateString('es-PY')}
              </p>

              {/* Real Stats */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-mono-num text-zinc-300">
                <span className="inline-flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5 text-red-500" /> {song.views_count} vistas
                </span>
                <button
                  type="button"
                  onClick={() => setShowLikers(!showLikers)}
                  className="inline-flex items-center gap-1 hover:text-red-400 cursor-pointer"
                >
                  <Heart className="w-3.5 h-3.5 text-red-500" /> {song.likes_count || 0} me gusta
                </button>
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="w-3.5 h-3.5 text-red-500" /> {comments.length} comentarios
                </span>
                <span className="inline-flex items-center gap-1">
                  <Share2 className="w-3.5 h-3.5 text-red-500" /> {song.shares_count} compartidos
                </span>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onPlay(song)}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> Reproducir
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLike(song)}
                  className={`px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    song.liked_by_me ? 'border-red-600 bg-red-950/50 text-red-300' : 'border-zinc-700 text-zinc-200'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" fill={song.liked_by_me ? 'currentColor' : 'none'} />
                  Me gusta
                </button>
                <button
                  type="button"
                  onClick={() => onShare(song)}
                  className="px-3 py-2 rounded-xl border border-zinc-700 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" /> Compartir
                </button>
                {allowDownloads && song.allow_offline === 1 && (
                  <button
                    type="button"
                    onClick={() => onDownloadOffline(song)}
                    className="px-3 py-2 rounded-xl border border-zinc-700 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Sin Internet
                  </button>
                )}
              </div>
            </div>
          </div>

          {showLikers && (
            <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-2">
              <p className="text-xs font-semibold text-zinc-300">Personas que dieron me gusta (perfiles públicos):</p>
              {likers.length === 0 ? (
                <p className="text-xs text-zinc-500">Sin me gusta públicos visibles.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {likers.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenProfile(u.username);
                      }}
                      className="text-xs text-red-400 hover:underline cursor-pointer"
                    >
                      @{u.username}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Add to Playlist */}
          {ownPlaylists.length > 0 && (
            <div className="flex items-center gap-2">
              <ListPlus className="w-4 h-4 text-zinc-400 shrink-0" />
              <select
                value={selectedPlaylistId}
                onChange={(e) => setSelectedPlaylistId(e.target.value ? Number(e.target.value) : '')}
                className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white"
              >
                <option value="">Agregar a una playlist...</option>
                {ownPlaylists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedPlaylistId}
                onClick={handleAddToPlaylist}
                className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs text-white cursor-pointer"
              >
                Agregar
              </button>
            </div>
          )}

          {msg && <p className="text-xs text-amber-400">{msg}</p>}

          {/* Comments Section */}
          <div className="space-y-4 pt-3 border-t border-zinc-800">
            <h4 className="font-display font-semibold text-white">Comentarios ({comments.length})</h4>

            <form onSubmit={handlePostComment} className="space-y-2">
              {replyTo && (
                <div className="flex items-center justify-between text-xs text-red-400 bg-red-950/30 px-3 py-1.5 rounded-lg">
                  <span>Respondiendo a @{replyTo.username}</span>
                  <button type="button" onClick={() => setReplyTo(null)} className="cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder={replyTo ? 'Escribe tu respuesta...' : 'Escribe un comentario...'}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Publicar
                </button>
              </div>
            </form>

            <div className="space-y-3">
              {topLevel.length === 0 ? (
                <p className="text-xs text-zinc-500">Sé el primero en comentar esta canción.</p>
              ) : (
                topLevel.map((c) => {
                  const replies = repliesByParent[c.id] || [];
                  const canDelete =
                    c.user_id === currentUser.id ||
                    song.owner_id === currentUser.id ||
                    currentUser.role === 'creator_admin';
                  return (
                    <div key={c.id} className="space-y-2 pb-3 border-b border-zinc-800/60">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenProfile(c.username);
                            }}
                            className="text-xs font-semibold text-white hover:text-red-400 cursor-pointer"
                          >
                            {c.artist_name} (@{c.username})
                          </button>
                          {editingId === c.id ? (
                            <div className="flex gap-2 mt-1">
                              <input
                                type="text"
                                value={editText}
                                onChange={(e) => setEditText(e.target.value)}
                                className="flex-1 px-2.5 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={() => handleEditComment(c.id)}
                                className="px-2.5 py-1 rounded bg-red-600 text-xs text-white cursor-pointer"
                              >
                                Guardar
                              </button>
                            </div>
                          ) : (
                            <p className="text-sm text-zinc-300 mt-0.5">{c.content}</p>
                          )}

                          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-zinc-400">
                            <button
                              type="button"
                              onClick={() => handleLikeComment(c.id)}
                              className={`inline-flex items-center gap-1 cursor-pointer ${
                                c.liked_by_me ? 'text-red-400' : 'hover:text-white'
                              }`}
                            >
                              <Heart className="w-3 h-3" fill={c.liked_by_me ? 'currentColor' : 'none'} />
                              {c.likes_count}
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyTo(c)}
                              className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                            >
                              <Reply className="w-3 h-3" /> Responder
                            </button>
                            {c.user_id === currentUser.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(c.id);
                                  setEditText(c.content);
                                }}
                                className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" /> Editar
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteComment(c.id)}
                                className="inline-flex items-center gap-1 hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" /> Eliminar
                              </button>
                            )}
                            {c.user_id !== currentUser.id && (
                              <button
                                type="button"
                                onClick={() => handleReportComment(c.id)}
                                className="inline-flex items-center gap-1 hover:text-amber-400 cursor-pointer"
                              >
                                <Flag className="w-3 h-3" /> Reportar
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Nested Replies */}
                      {replies.length > 0 && (
                        <div className="ml-6 space-y-2 pt-1 border-l border-zinc-800 pl-3">
                          {replies.map((r) => (
                            <div key={r.id} className="text-xs">
                              <span className="font-semibold text-white">@{r.username}</span>{' '}
                              <span className="text-zinc-300">{r.content}</span>
                              <div className="flex items-center gap-3 mt-1 text-[11px] text-zinc-500">
                                <button
                                  type="button"
                                  onClick={() => handleLikeComment(r.id)}
                                  className={`inline-flex items-center gap-1 cursor-pointer ${
                                    r.liked_by_me ? 'text-red-400' : 'hover:text-white'
                                  }`}
                                >
                                  <Heart className="w-3 h-3" /> {r.likes_count}
                                </button>
                                {(r.user_id === currentUser.id ||
                                  song.owner_id === currentUser.id ||
                                  currentUser.role === 'creator_admin') && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteComment(r.id)}
                                    className="hover:text-red-400 cursor-pointer"
                                  >
                                    Eliminar
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
