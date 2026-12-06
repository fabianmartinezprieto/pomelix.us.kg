import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  Lock,
  MessageSquareWarning,
  Music2,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sliders,
  Trash2,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { FeatureFlags, Song } from '../types';
import { apiRequest } from '../lib/api';

interface AdminUserRow {
  id: number;
  firstName: string;
  lastName: string;
  artistName: string;
  username: string;
  email: string;
  age: number;
  phone: string;
  country: string;
  role: string;
  status: 'active' | 'suspended' | 'blocked';
  statusReason: string;
  emailVerified: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  featureOverrides: Partial<FeatureFlags>;
  followersCount: number;
  songsCount: number;
  createdAt: string;
}

interface RecoveryRequestRow {
  id: number;
  user_id: number | null;
  submitted_first_name: string;
  submitted_last_name: string;
  submitted_username: string;
  submitted_email: string;
  submitted_phone: string;
  submitted_reason: string;
  status: 'pending' | 'resolved' | 'rejected';
  admin_notes: string;
  created_at: string;
  current_first_name?: string;
  current_last_name?: string;
  current_username?: string;
  current_email?: string;
  current_phone?: string;
  current_country?: string;
  current_status?: string;
}

interface ReportRow {
  id: number;
  reporter_username: string;
  target_type: string;
  target_id: number;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
}

interface AdminCommentRow {
  id: number;
  username: string;
  song_title: string;
  content: string;
  created_at: string;
}

interface ActivityRow {
  id: number;
  actor_username: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: string;
  created_at: string;
}

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const FEATURE_LABELS: Array<{ key: keyof FeatureFlags; label: string }> = [
  { key: 'search', label: 'Icono y uso de Buscador' },
  { key: 'library', label: 'Icono y uso de Biblioteca' },
  { key: 'downloads', label: 'Icono y función Descargar' },
  { key: 'upload_music', label: 'Sección Subir Mi Música (general)' },
  { key: 'upload_single', label: 'Subir una canción individual' },
  { key: 'upload_multiple', label: 'Subir varias canciones' },
  { key: 'upload_folder', label: 'Subir por carpeta completa' },
];

export const AdminPanelView: React.FC<{ onPlatformUpdated: () => void }> = ({ onPlatformUpdated }) => {
  const [tab, setTab] = useState<'overview' | 'users' | 'recovery' | 'songs' | 'controls' | 'reports' | 'activity'>(
    'overview'
  );
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [overview, setOverview] = useState<{
    stats: {
      usersCount: number;
      activeUsersCount: number;
      songsCount: number;
      likesCount: number;
      viewsCount: number;
      openReports: number;
      pendingRecoveries: number;
      storageBytes: number;
      audioBytes: number;
      imageBytes: number;
    };
    settings: {
      maintenanceMode: boolean;
      maintenanceMessage: string;
      globalFeatureFlags: FeatureFlags;
      creatorBonusFollowers: number;
      creatorBonusLikes: number;
    };
    charts: {
      dailyUploads: Array<{ day: string; count: number }>;
      dailyViews: Array<{ day: string; count: number }>;
    };
  } | null>(null);

  const [userQuery, setUserQuery] = useState('');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [editUserPassword, setEditUserPassword] = useState('');
  const [generatedRecoveryLink, setGeneratedRecoveryLink] = useState('');

  const [recoveryRequests, setRecoveryRequests] = useState<RecoveryRequestRow[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [songQuery, setSongQuery] = useState('');
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [comments, setComments] = useState<AdminCommentRow[]>([]);
  const [logs, setLogs] = useState<ActivityRow[]>([]);

  // Global settings & Creator stats form
  const [bonusFollowers, setBonusFollowers] = useState('0');
  const [bonusLikes, setBonusLikes] = useState('0');
  const [globalMaintMode, setGlobalMaintMode] = useState(false);
  const [globalMaintMsg, setGlobalMaintMsg] = useState('');
  const [globalFlags, setGlobalFlags] = useState<FeatureFlags>({
    search: true,
    library: true,
    downloads: true,
    upload_music: true,
    upload_single: true,
    upload_multiple: true,
    upload_folder: true,
  });

  // Notifications sender
  const [notifTarget, setNotifTarget] = useState<string>('all');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  const loadAll = async () => {
    try {
      const [ov, us, recs, sgs, reps, cmts, act] = await Promise.all([
        apiRequest<NonNullable<typeof overview>>('/api/admin/overview'),
        apiRequest<{ users: AdminUserRow[] }>(`/api/admin/users?q=${encodeURIComponent(userQuery)}`),
        apiRequest<{ requests: RecoveryRequestRow[] }>('/api/admin/recovery-requests'),
        apiRequest<{ songs: Song[] }>(`/api/admin/songs?q=${encodeURIComponent(songQuery)}`),
        apiRequest<{ reports: ReportRow[] }>('/api/admin/reports'),
        apiRequest<{ comments: AdminCommentRow[] }>('/api/admin/comments'),
        apiRequest<{ logs: ActivityRow[] }>('/api/admin/activity'),
      ]);
      setOverview(ov);
      setBonusFollowers(String(ov.settings.creatorBonusFollowers));
      setBonusLikes(String(ov.settings.creatorBonusLikes));
      setGlobalMaintMode(ov.settings.maintenanceMode);
      setGlobalMaintMsg(ov.settings.maintenanceMessage);
      setGlobalFlags(ov.settings.globalFeatureFlags);
      setUsers(us.users);
      setRecoveryRequests(recs.requests);
      setSongs(sgs.songs);
      setReports(reps.reports);
      setComments(cmts.comments);
      setLogs(act.logs);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando panel de administración.');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const searchUsers = async () => {
    const res = await apiRequest<{ users: AdminUserRow[] }>(`/api/admin/users?q=${encodeURIComponent(userQuery)}`);
    setUsers(res.users);
  };

  const searchSongs = async () => {
    const res = await apiRequest<{ songs: Song[] }>(`/api/admin/songs?q=${encodeURIComponent(songQuery)}`);
    setSongs(res.songs);
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setErr('');
    setMsg('');
    try {
      await apiRequest(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: editingUser.firstName,
          lastName: editingUser.lastName,
          artistName: editingUser.artistName,
          username: editingUser.username,
          email: editingUser.email,
          phone: editingUser.phone,
          age: editingUser.age,
          country: editingUser.country,
          emailVerified: editingUser.emailVerified,
          status: editingUser.status,
          statusReason: editingUser.statusReason,
          maintenanceMode: editingUser.maintenanceMode,
          maintenanceMessage: editingUser.maintenanceMessage,
          featureOverrides: editingUser.featureOverrides,
          ...(editUserPassword.length >= 8 ? { newPassword: editUserPassword } : {}),
        }),
      });
      setMsg(`Cuenta @${editingUser.username} actualizada correctamente.`);
      setEditUserPassword('');
      setEditingUser(null);
      await loadAll();
      onPlatformUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error actualizando usuario.');
    }
  };

  const handleGenerateRecoveryLink = async (userId: number) => {
    try {
      const res = await apiRequest<{ link: string }>(`/api/admin/users/${userId}/recovery-link`, {
        method: 'POST',
      });
      setGeneratedRecoveryLink(res.link);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo generar el enlace.');
    }
  };

  const handleResolveRecoveryRequest = async (id: number, status: 'resolved' | 'rejected') => {
    await apiRequest(`/api/admin/recovery-requests/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadAll();
  };

  const handleSaveCreatorStats = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      await apiRequest('/api/admin/creator-stats', {
        method: 'POST',
        body: JSON.stringify({
          creatorBonusFollowers: Number(bonusFollowers),
          creatorBonusLikes: Number(bonusLikes),
        }),
      });
      setMsg('Seguidores y Me gusta del Creador actualizados.');
      await loadAll();
      onPlatformUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando contadores.');
    }
  };

  const handleSaveGlobalControls = async () => {
    setMsg('');
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          maintenanceMode: globalMaintMode,
          maintenanceMessage: globalMaintMsg,
          globalFeatureFlags: globalFlags,
        }),
      });
      setMsg('Configuración global y visibilidad de funciones guardadas.');
      await loadAll();
      onPlatformUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando configuración.');
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      const res = await apiRequest<{ sentCount: number }>('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: notifTarget === 'all' ? 'all' : Number(notifTarget),
          title: notifTitle,
          body: notifBody,
        }),
      });
      setNotifTitle('');
      setNotifBody('');
      setMsg(`Notificación enviada a ${res.sentCount} usuario(s).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error enviando notificación.');
    }
  };

  const handleModerateSong = async (
    song: Song,
    patch: { status?: 'published' | 'hidden' | 'blocked'; moderationReason?: string; allowOffline?: boolean }
  ) => {
    try {
      await apiRequest(`/api/admin/songs/${song.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadAll();
      onPlatformUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error moderando canción.');
    }
  };

  const handleDeleteSong = async (songId: number) => {
    await apiRequest(`/api/admin/songs/${songId}`, { method: 'DELETE' });
    await loadAll();
    onPlatformUpdated();
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold text-white">Panel de Administración</h1>
          <p className="text-sm text-zinc-400">Control total del Creador Principal · Datos reales de POMELIX</p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 hover:border-red-600 cursor-pointer self-start"
        >
          <RefreshCw className="w-3.5 h-3.5 text-red-500" /> Actualizar datos
        </button>
      </div>

      {err && <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs text-red-200">{err}</div>}
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{msg}</span>
        </div>
      )}

      {/* Admin Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-zinc-800">
        {[
          { id: 'overview', label: 'Estadísticas', icon: Activity },
          { id: 'users', label: `Usuarios (${users.length})`, icon: Users },
          {
            id: 'recovery',
            label: `Recuperaciones (${recoveryRequests.filter((r) => r.status === 'pending').length})`,
            icon: KeyRound,
          },
          { id: 'controls', label: 'Creador, Mantenimiento y Avisos', icon: Sliders },
          { id: 'songs', label: `Canciones (${songs.length})`, icon: Music2 },
          { id: 'reports', label: `Reportes y Comentarios`, icon: Flag },
          { id: 'activity', label: 'Registro de Actividad', icon: ShieldAlert },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === item.id ? 'bg-red-600 text-white' : 'bg-zinc-900/70 text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800">
              <p className="text-xs text-zinc-400">Usuarios registrados</p>
              <p className="text-2xl font-display font-bold font-mono-num text-white mt-1">
                {overview.stats.usersCount}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">{overview.stats.activeUsersCount} activos</p>
            </div>
            <div className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800">
              <p className="text-xs text-zinc-400">Canciones en plataforma</p>
              <p className="text-2xl font-display font-bold font-mono-num text-white mt-1">
                {overview.stats.songsCount}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">{overview.stats.likesCount} me gusta totales</p>
            </div>
            <div className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800">
              <p className="text-xs text-zinc-400">Visualizaciones reales</p>
              <p className="text-2xl font-display font-bold font-mono-num text-white mt-1">
                {overview.stats.viewsCount}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">{overview.stats.openReports} reportes abiertos</p>
            </div>
            <div className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800">
              <p className="text-xs text-zinc-400">Almacenamiento en disco</p>
              <p className="text-2xl font-display font-bold font-mono-num text-white mt-1">
                {formatBytes(overview.stats.storageBytes)}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">
                Audio: {formatBytes(overview.stats.audioBytes)} · Imágenes: {formatBytes(overview.stats.imageBytes)}
              </p>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-4">
            <h3 className="font-display font-semibold text-white">Actividad diaria (Reproducciones y Subidas)</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <p className="text-xs text-zinc-400 mb-2">Vistas contabilizadas por día</p>
                {overview.charts.dailyViews.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-8">Aún no hay reproducciones registradas.</p>
                ) : (
                  <div className="flex items-end gap-2 h-36 pt-4">
                    {overview.charts.dailyViews.map((d) => {
                      const max = Math.max(1, ...overview.charts.dailyViews.map((x) => x.count));
                      const h = Math.max(8, Math.round((d.count / max) * 100));
                      return (
                        <div key={d.day} className="flex-1 flex flex-col items-center gap-1">
                          <span className="text-[10px] font-mono-num text-zinc-300">{d.count}</span>
                          <div className="w-full bg-red-600/80 rounded-t" style={{ height: `${h}%` }} />
                          <span className="text-[10px] text-zinc-500">{d.day.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs text-zinc-400 mb-2">Canciones subidas por día</p>
                {overview.charts.dailyUploads.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-8">Aún no hay subidas registradas.</p>
                ) : (
                  <div className="flex items-end gap-2 h-36 pt-4">
                    {overview.charts.dailyUploads.map((d) => {
                      const max = Math.max(1, ...overview.charts.dailyUploads.map((x) => x.count));
                      const h = Math.max(8, Math.round((d.count / max) * 100));
                      return (
                        <div key={d.day} className="flex-1 flex flex-col items-center gap-1">
                          <span className="text-[10px] font-mono-num text-zinc-300">{d.count}</span>
                          <div className="w-full bg-white/80 rounded-t" style={{ height: `${h}%` }} />
                          <span className="text-[10px] text-zinc-500">{d.day.slice(5)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: USERS */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && searchUsers()}
                placeholder="Buscar usuario por @usuario, correo, teléfono o nombre..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0e0e13] border border-zinc-800 text-sm text-white"
              />
            </div>
            <button
              type="button"
              onClick={searchUsers}
              className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold cursor-pointer"
            >
              Buscar
            </button>
          </div>

          <div className="rounded-2xl bg-[#0e0e13] border border-zinc-800 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-zinc-400 border-b border-zinc-800">
                <tr>
                  <th className="py-3 px-4">Usuario</th>
                  <th className="py-3 px-3">Correo / Teléfono</th>
                  <th className="py-3 px-3">País / Edad</th>
                  <th className="py-3 px-3">Estado</th>
                  <th className="py-3 px-3 text-right">Canciones</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-zinc-900/50">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">
                        {u.firstName} {u.lastName}{' '}
                        {u.role === 'creator_admin' && <span className="text-xs text-red-400">(Creador)</span>}
                      </p>
                      <p className="text-xs text-zinc-400">@{u.username}</p>
                    </td>
                    <td className="py-3 px-3 text-xs text-zinc-300">
                      <p>{u.email}</p>
                      <p className="text-zinc-500">{u.phone}</p>
                    </td>
                    <td className="py-3 px-3 text-xs text-zinc-300">
                      {u.country} · <span className="font-mono-num">{u.age}</span> años
                    </td>
                    <td className="py-3 px-3 text-xs">
                      <span
                        className={
                          u.status === 'active'
                            ? 'text-emerald-400'
                            : u.status === 'suspended'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }
                      >
                        {u.status === 'active' ? 'Activo' : u.status === 'suspended' ? 'Suspendido' : 'Bloqueado'}
                      </span>
                      {u.maintenanceMode && <p className="text-[11px] text-amber-300">En mantenimiento</p>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-zinc-300">{u.songsCount}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUser(u);
                          setGeneratedRecoveryLink('');
                          setEditUserPassword('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-red-600 text-xs text-white cursor-pointer"
                      >
                        <UserCog className="w-3.5 h-3.5" /> Gestionar / Recuperar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: ACCOUNT RECOVERY REQUESTS */}
      {tab === 'recovery' && (
        <div className="space-y-4">
          <p className="text-sm text-zinc-400">
            Solicitudes enviadas por usuarios para recuperar cuentas. Compara los datos enviados con el registro actual y
            edita o recupera su cuenta al instante.
          </p>
          {recoveryRequests.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#0e0e13] border border-zinc-800 text-center text-sm text-zinc-400">
              No hay solicitudes de recuperación registradas.
            </div>
          ) : (
            <div className="space-y-3">
              {recoveryRequests.map((r) => (
                <div key={r.id} className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-red-400">
                      Solicitud #{r.id} · Estado: {r.status}
                    </span>
                    <span className="text-xs text-zinc-500 font-mono-num">{r.created_at}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800/80 space-y-1">
                      <p className="font-semibold text-zinc-300">Datos enviados por el usuario:</p>
                      <p>
                        Nombre: {r.submitted_first_name} {r.submitted_last_name}
                      </p>
                      <p>Usuario: {r.submitted_username ? `@${r.submitted_username}` : 'No indicado'}</p>
                      <p>Correo: {r.submitted_email}</p>
                      <p>Teléfono: {r.submitted_phone}</p>
                      {r.submitted_reason && <p className="text-zinc-400">Motivo: {r.submitted_reason}</p>}
                    </div>
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800/80 space-y-1">
                      <p className="font-semibold text-zinc-300">Registro actual en base de datos:</p>
                      {r.user_id ? (
                        <>
                          <p>
                            Nombre: {r.current_first_name} {r.current_last_name}
                          </p>
                          <p>Usuario: @{r.current_username}</p>
                          <p>Correo: {r.current_email}</p>
                          <p>Teléfono: {r.current_phone}</p>
                          <p>País: {r.current_country} · Estado: {r.current_status}</p>
                        </>
                      ) : (
                        <p className="text-amber-400">No se encontró coincidencia automática exacta; búscalo en Usuarios.</p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {r.user_id && (
                      <button
                        type="button"
                        onClick={() => {
                          const found = users.find((u) => u.id === r.user_id);
                          if (found) {
                            setEditingUser(found);
                            setTab('users');
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-red-600 text-xs font-semibold text-white cursor-pointer"
                      >
                        Editar / Recuperar cuenta ahora
                      </button>
                    )}
                    {r.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleResolveRecoveryRequest(r.id, 'resolved')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-xs text-white cursor-pointer"
                        >
                          Marcar resuelta
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResolveRecoveryRequest(r.id, 'rejected')}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
                        >
                          Rechazar
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: CREATOR STATS, MAINTENANCE, FEATURE VISIBILITY & NOTIFICATIONS */}
      {tab === 'controls' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Creator Stats Override */}
          <form onSubmit={handleSaveCreatorStats} className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-4">
            <h3 className="font-display font-bold text-white">Seguidores y Me Gusta del Creador</h3>
            <p className="text-xs text-zinc-400">
              Ajusta manualmente los contadores base visibles en tu perfil de Creador Principal (se suman a los reales).
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400">Seguidores manuales (ej: 100)</label>
                <input
                  type="number"
                  min={0}
                  value={bonusFollowers}
                  onChange={(e) => setBonusFollowers(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white font-mono-num"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Me gusta manuales (ej: 300)</label>
                <input
                  type="number"
                  min={0}
                  value={bonusLikes}
                  onChange={(e) => setBonusLikes(e.target.value)}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white font-mono-num"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold cursor-pointer"
            >
              Guardar contadores del Creador
            </button>
          </form>

          {/* Send Global or User Notification */}
          <form onSubmit={handleSendNotification} className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-4">
            <h3 className="font-display font-bold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-red-500" /> Enviar Notificación Oficial
            </h3>
            <select
              value={notifTarget}
              onChange={(e) => setNotifTarget(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
            >
              <option value="all">Para TODOS los usuarios</option>
              {users
                .filter((u) => u.role !== 'creator_admin')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    @{u.username} ({u.firstName} {u.lastName})
                  </option>
                ))}
            </select>
            <input
              type="text"
              required
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="Título de la notificación"
              className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
            />
            <textarea
              rows={2}
              required
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              placeholder="Mensaje para los usuarios..."
              className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold cursor-pointer"
            >
              <Send className="w-4 h-4" /> Enviar notificación
            </button>
          </form>

          {/* Global Maintenance & Feature Visibility */}
          <div className="lg:col-span-2 p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-white flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-red-500" /> Modo Mantenimiento Global y Visibilidad de Funciones
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Activa mantenimiento para todos o oculta/muestra iconos y opciones de subida globalmente (también puedes
                  hacerlo por usuario individual en la pestaña Usuarios).
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveGlobalControls}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold cursor-pointer shrink-0"
              >
                Aplicar cambios globales
              </button>
            </div>

            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
              <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={globalMaintMode}
                  onChange={(e) => setGlobalMaintMode(e.target.checked)}
                  className="accent-red-600 w-4 h-4"
                />
                Activar Modo Mantenimiento para TODOS los usuarios normales
              </label>
              <input
                type="text"
                value={globalMaintMsg}
                onChange={(e) => setGlobalMaintMsg(e.target.value)}
                placeholder="Mensaje que verán los usuarios en pantalla..."
                className="w-full px-3 py-2 rounded-lg bg-[#0e0e13] border border-zinc-800 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {FEATURE_LABELS.map((f) => (
                <label
                  key={f.key}
                  className="flex items-center justify-between p-3 rounded-xl bg-zinc-950 border border-zinc-800 cursor-pointer"
                >
                  <span className="text-xs font-medium text-zinc-200">{f.label}</span>
                  <input
                    type="checkbox"
                    checked={globalFlags[f.key]}
                    onChange={(e) => setGlobalFlags({ ...globalFlags, [f.key]: e.target.checked })}
                    className="accent-red-600 w-4 h-4"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: SONGS MODERATION */}
      {tab === 'songs' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={songQuery}
              onChange={(e) => setSongQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && searchSongs()}
              placeholder="Buscar canción o artista..."
              className="flex-1 px-4 py-2.5 rounded-xl bg-[#0e0e13] border border-zinc-800 text-sm text-white"
            />
            <button
              type="button"
              onClick={searchSongs}
              className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-semibold cursor-pointer"
            >
              Buscar
            </button>
          </div>

          <div className="space-y-2">
            {songs.map((s) => (
              <div
                key={s.id}
                className="p-4 rounded-xl bg-[#0e0e13] border border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {s.title} <span className="text-zinc-400">· {s.artist_display} (@{s.owner_username})</span>
                  </p>
                  <p className="text-xs text-zinc-400 font-mono-num">
                    Estado: <strong className="text-white">{s.status}</strong> · Vistas: {s.views_count} · Me gusta:{' '}
                    {s.likes_count || 0}
                    {s.moderation_reason ? ` · Motivo: ${s.moderation_reason}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {s.status !== 'published' && (
                    <button
                      type="button"
                      onClick={() => handleModerateSong(s, { status: 'published', moderationReason: '' })}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> Mostrar
                    </button>
                  )}
                  {s.status !== 'hidden' && (
                    <button
                      type="button"
                      onClick={() => handleModerateSong(s, { status: 'hidden' })}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" /> Ocultar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const reason = window.prompt(
                        'Motivo del bloqueo (ej: Esa música ya está registrada):',
                        s.moderation_reason || 'Esa música ya está publicada'
                      );
                      if (reason !== null) {
                        handleModerateSong(s, { status: 'blocked', moderationReason: reason });
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-600 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" /> Bloquear
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSong(s.id)}
                    className="px-3 py-1.5 rounded-lg bg-red-800 hover:bg-red-600 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Eliminar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: REPORTS & COMMENTS */}
      {tab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-3">
            <h3 className="font-display font-bold text-white flex items-center gap-2">
              <Flag className="w-4 h-4 text-red-500" /> Reportes ({reports.length})
            </h3>
            {reports.length === 0 ? (
              <p className="text-xs text-zinc-500">No hay reportes registrados.</p>
            ) : (
              reports.map((rep) => (
                <div key={rep.id} className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="font-semibold text-white">
                      {rep.target_type} #{rep.target_id} · por @{rep.reporter_username}
                    </span>
                    <span className="text-amber-400">{rep.status}</span>
                  </div>
                  <p className="text-zinc-300">{rep.reason}</p>
                  {rep.status === 'open' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          apiRequest(`/api/admin/reports/${rep.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'resolved' }),
                          }).then(loadAll)
                        }
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white cursor-pointer"
                      >
                        Resolver
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          apiRequest(`/api/admin/reports/${rep.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'dismissed' }),
                          }).then(loadAll)
                        }
                        className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-300 cursor-pointer"
                      >
                        Descartar
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-2xl bg-[#0e0e13] border border-zinc-800 space-y-3">
            <h3 className="font-display font-bold text-white flex items-center gap-2">
              <MessageSquareWarning className="w-4 h-4 text-red-500" /> Moderación de Comentarios
            </h3>
            {comments.length === 0 ? (
              <p className="text-xs text-zinc-500">Sin comentarios aún.</p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs flex justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-white">
                      @{c.username} en "{c.song_title}"
                    </p>
                    <p className="text-zinc-300 mt-0.5">{c.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => apiRequest(`/api/admin/comments/${c.id}`, { method: 'DELETE' }).then(loadAll)}
                    className="text-red-400 hover:text-red-300 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: ACTIVITY LOGS */}
      {tab === 'activity' && (
        <div className="rounded-2xl bg-[#0e0e13] border border-zinc-800 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-zinc-400 border-b border-zinc-800">
              <tr>
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-3">Actor</th>
                <th className="py-3 px-3">Acción</th>
                <th className="py-3 px-3">Objetivo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 font-mono-num text-zinc-400">{l.created_at}</td>
                  <td className="py-2.5 px-3 text-white">{l.actor_username ? `@${l.actor_username}` : 'Sistema'}</td>
                  <td className="py-2.5 px-3 text-red-400">{l.action}</td>
                  <td className="py-2.5 px-3 text-zinc-300">
                    {l.target_type} {l.target_id}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL: MANAGE / RECOVER INDIVIDUAL USER */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveUserEdit}
            className="w-full max-w-2xl rounded-2xl bg-[#111116] border border-zinc-800 p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-white">
                Gestionar y Recuperar Cuenta: @{editingUser.username}
              </h3>
              <button type="button" onClick={() => setEditingUser(null)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-zinc-400">Nombre</label>
                <input
                  type="text"
                  value={editingUser.firstName}
                  onChange={(e) => setEditingUser({ ...editingUser, firstName: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Apellido</label>
                <input
                  type="text"
                  value={editingUser.lastName}
                  onChange={(e) => setEditingUser({ ...editingUser, lastName: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">@usuario</label>
                <input
                  type="text"
                  value={editingUser.username}
                  onChange={(e) => setEditingUser({ ...editingUser, username: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Correo electrónico</label>
                <input
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Teléfono</label>
                <input
                  type="text"
                  value={editingUser.phone}
                  onChange={(e) => setEditingUser({ ...editingUser, phone: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">País</label>
                <input
                  type="text"
                  value={editingUser.country}
                  onChange={(e) => setEditingUser({ ...editingUser, country: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Nueva contraseña directa (opcional, mín. 8)</label>
                <input
                  type="text"
                  value={editUserPassword}
                  onChange={(e) => setEditUserPassword(e.target.value)}
                  placeholder="Dejar vacío para mantener actual"
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400">Estado de cuenta</label>
                <select
                  value={editingUser.status}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, status: e.target.value as AdminUserRow['status'] })
                  }
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                >
                  <option value="active">Activo</option>
                  <option value="suspended">Suspendido</option>
                  <option value="blocked">Bloqueado</option>
                </select>
              </div>
            </div>

            {editingUser.status !== 'active' && (
              <div>
                <label className="text-xs text-zinc-400">Motivo de suspensión/bloqueo</label>
                <input
                  type="text"
                  value={editingUser.statusReason}
                  onChange={(e) => setEditingUser({ ...editingUser, statusReason: e.target.value })}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </div>
            )}

            {/* Per-user Maintenance Mode */}
            <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingUser.maintenanceMode}
                  onChange={(e) => setEditingUser({ ...editingUser, maintenanceMode: e.target.checked })}
                  className="accent-red-600"
                />
                Modo Mantenimiento individual para este usuario
              </label>
              <input
                type="text"
                value={editingUser.maintenanceMessage}
                onChange={(e) => setEditingUser({ ...editingUser, maintenanceMessage: e.target.value })}
                placeholder="Mensaje personalizado (ej: En mantenimiento para recuperar tu cuenta)"
                className="w-full px-3 py-2 rounded-lg bg-[#0e0e13] border border-zinc-800 text-xs text-white"
              />
            </div>

            {/* Per-user Feature Visibility Overrides */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-300">Ocultar / Mostrar funciones solo para este usuario:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {FEATURE_LABELS.map((f) => {
                  const val = editingUser.featureOverrides?.[f.key];
                  const checked = val !== false;
                  return (
                    <label
                      key={f.key}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs cursor-pointer"
                    >
                      <span className="text-zinc-300">{f.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            featureOverrides: {
                              ...editingUser.featureOverrides,
                              [f.key]: e.target.checked,
                            },
                          })
                        }
                        className="accent-red-600"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Direct Recovery Link Generator */}
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-400">Enlace de recuperación de un solo uso (1 hora):</span>
                <button
                  type="button"
                  onClick={() => handleGenerateRecoveryLink(editingUser.id)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-white cursor-pointer"
                >
                  Generar enlace seguro
                </button>
              </div>
              {generatedRecoveryLink && (
                <input
                  type="text"
                  readOnly
                  value={generatedRecoveryLink}
                  onClick={(e) => e.currentTarget.select()}
                  className="w-full px-2.5 py-1.5 rounded bg-black border border-red-700/50 text-xs font-mono-num text-red-300"
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl bg-zinc-900 text-sm text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold text-white cursor-pointer"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
