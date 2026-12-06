import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  User,
  Wrench,
} from 'lucide-react';
import { apiRequest, setMemoryAuthToken, setMemoryMediaToken } from '../lib/api';
import type { UserProfile } from '../types';
import { PomelixLogo } from './PomelixLogo';
import { PWAInstallButton } from './PWAInstallButton';

const COUNTRIES = [
  'Paraguay',
  'Argentina',
  'Brasil',
  'Uruguay',
  'Chile',
  'Bolivia',
  'Perú',
  'Colombia',
  'Ecuador',
  'Venezuela',
  'México',
  'España',
  'Estados Unidos',
  'Canadá',
  'Reino Unido',
  'Francia',
  'Alemania',
  'Italia',
  'Portugal',
  'Otro',
];

type AuthViewMode =
  | 'login'
  | 'register'
  | 'forgot'
  | 'reset'
  | 'recovery-request'
  | 'verified'
  | 'claim-creator';

interface AuthViewsProps {
  detectedCountry: string;
  creatorExists: boolean;
  smtpConfigured: boolean;
  initialResetToken?: string | null;
  initialVerifyToken?: string | null;
  onAuthenticated: (user: UserProfile, token: string) => void;
}

export const AuthViews: React.FC<AuthViewsProps> = ({
  detectedCountry,
  creatorExists,
  smtpConfigured,
  initialResetToken,
  initialVerifyToken,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthViewMode>(initialResetToken ? 'reset' : 'login');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Register / Claim Creator state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{ checking: boolean; available: boolean | null; msg: string }>({
    checking: false,
    available: null,
    msg: '',
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState(detectedCountry || 'Paraguay');

  // Forgot & Reset state
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [resetValid, setResetValid] = useState<boolean | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);

  // Assisted recovery request state
  const [recReason, setRecReason] = useState('');

  useEffect(() => {
    if (detectedCountry && !country) setCountry(detectedCountry);
  }, [detectedCountry]);

  useEffect(() => {
    if (initialVerifyToken) {
      (async () => {
        try {
          const res = await apiRequest<{ verified: boolean; user: UserProfile }>('/api/auth/verify-email', {
            method: 'POST',
            body: JSON.stringify({ token: initialVerifyToken }),
          });
          if (res.verified) {
            setMode('verified');
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'No se pudo verificar el correo.');
        }
      })();
    }
  }, [initialVerifyToken]);

  useEffect(() => {
    if (mode === 'reset' && resetToken) {
      setResetValid(null);
      apiRequest<{ valid: boolean; username?: string }>(`/api/auth/verify-reset-token?token=${encodeURIComponent(resetToken)}`)
        .then((r) => {
          setResetValid(r.valid);
        })
        .catch(() => setResetValid(false));
    }
  }, [mode, resetToken]);

  useEffect(() => {
    if (mode !== 'register' && mode !== 'claim-creator') return;
    const clean = username.trim().replace(/^@+/, '');
    if (clean.length < 3) {
      setUsernameStatus({ checking: false, available: null, msg: '' });
      return;
    }
    const timer = setTimeout(async () => {
      setUsernameStatus({ checking: true, available: null, msg: 'Comprobando...' });
      try {
        const res = await apiRequest<{ available: boolean; username: string; reason: string | null }>(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`
        );
        setUsernameStatus({
          checking: false,
          available: res.available,
          msg: res.available ? `@${res.username} disponible` : res.reason || 'No disponible',
        });
      } catch {
        setUsernameStatus({ checking: false, available: null, msg: '' });
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [username, mode]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; mediaToken?: string | null; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password: loginPass, rememberMe }),
      });
      setMemoryAuthToken(res.token);
      setMemoryMediaToken(res.mediaToken ?? null);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const endpoint = mode === 'claim-creator' ? '/api/auth/claim-creator' : '/api/auth/register';
      const res = await apiRequest<{ token: string; mediaToken?: string | null; user: UserProfile; emailSent?: boolean }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          firstName,
          lastName,
          username,
          email,
          password,
          confirmPassword,
          age: Number(age),
          phone,
          country,
        }),
      });
      setMemoryAuthToken(res.token);
      setMemoryMediaToken(res.mediaToken ?? null);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar la cuenta.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string; emailSent: boolean }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail }),
      });
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error enviando solicitud.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, newPassword, confirmPassword: confirmNewPassword }),
      });
      setInfo('Tu contraseña se actualizó correctamente. Ya puedes iniciar sesión.');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/recovery-request', {
        method: 'POST',
        body: JSON.stringify({
          firstName,
          lastName,
          username,
          email,
          phone,
          reason: recReason,
        }),
      });
      setInfo(res.message);
      setRecReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070709] text-white flex flex-col lg:flex-row">
      {/* Left Brand Atmosphere Showcase on Desktop */}
      <div className="hidden lg:flex lg:w-1/2 relative overflow-hidden border-r border-zinc-900 flex-col justify-between p-12 bg-gradient-to-br from-[#160508] via-[#09090d] to-black">
        <img
          src="/src/assets/images/pomelix_hero_banner_1796499613266.jpg"
          alt="Estudio POMELIX"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
          referrerPolicy="no-referrer"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/65 to-transparent" />

        <div className="relative z-10 flex items-center justify-between">
          <PomelixLogo size="lg" showTagline />
          <PWAInstallButton />
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <h1 className="text-4xl font-display font-bold leading-tight text-white">
            Tu música original, tus artistas y tus amigos en un mismo lugar.
          </h1>
          <p className="text-base text-zinc-300 leading-relaxed">
            Publica tus canciones con metadatos reales, crea conexiones mutuas con otros creadores, comparte pistas
            internamente y escucha tus descargas autorizadas sin conexión en Android, iPhone, tablets y PC.
          </p>
          <div className="grid grid-cols-2 gap-4 pt-2 text-sm text-zinc-300">
            <div className="border-t border-red-800/60 pt-3">
              <p className="font-semibold text-white">Multiplataforma real</p>
              <p className="text-xs text-zinc-400 mt-1">Cuenta sincronizada en móvil, tablet y escritorio.</p>
            </div>
            <div className="border-t border-red-800/60 pt-3">
              <p className="font-semibold text-white">Audio sin conexión</p>
              <p className="text-xs text-zinc-400 mt-1">Descargas autorizadas en tu biblioteca local.</p>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-zinc-500">
          POMELIX · Escucha · Comparte · Disfruta
        </p>
      </div>

      {/* Right Auth Interactive Panel */}
      <div className="flex-1 flex flex-col justify-center items-center px-5 py-8 md:px-12 relative">
        <div className="w-full max-w-md space-y-6">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center justify-between mb-2">
            <PomelixLogo size="md" showTagline />
            <PWAInstallButton compact />
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-700/70 text-sm text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-700/60 text-sm text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h2 className="text-2xl font-display font-bold text-white">Iniciar Sesión</h2>
                <p className="text-sm text-zinc-400 mt-1">Accede a tu cuenta de POMELIX</p>
              </div>

              <div className="space-y-3">
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Correo electrónico, @usuario o nombre"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white placeholder-zinc-500"
                  />
                </div>

                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showLoginPass ? 'text' : 'password'}
                    required
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="Contraseña"
                    className="w-full pl-10 pr-11 py-3 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white placeholder-zinc-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPass(!showLoginPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white cursor-pointer"
                    aria-label="Mostrar u ocultar contraseña"
                  >
                    {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="accent-red-600 w-4 h-4 rounded"
                  />
                  Recordar mi cuenta
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setMode('forgot');
                  }}
                  className="text-red-400 hover:text-red-300 font-medium cursor-pointer"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {loading ? 'Verificando...' : 'Iniciar Sesión'}
              </button>

              <div className="pt-4 border-t border-zinc-800/80 text-center space-y-2">
                <p className="text-sm text-zinc-400">
                  ¿No tienes cuenta?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfo('');
                      setMode('register');
                    }}
                    className="text-red-500 hover:text-red-400 font-semibold cursor-pointer"
                  >
                    Registrarse
                  </button>
                </p>
                {!creatorExists && (
                  <p className="text-xs text-zinc-500">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setInfo('');
                        setMode('claim-creator');
                      }}
                      className="underline hover:text-zinc-300 cursor-pointer"
                    >
                      Configuración inicial del creador principal
                    </button>
                  </p>
                )}
              </div>
            </form>
          )}

          {(mode === 'register' || mode === 'claim-creator') && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <h2 className="text-xl font-display font-bold text-white">
                    {mode === 'claim-creator' ? 'Configurar Creador Principal' : 'Crear Cuenta en POMELIX'}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    {mode === 'claim-creator'
                      ? 'Registro único de primer arranque para administración.'
                      : 'Regístrate para escuchar, subir y compartir música.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Nombre"
                  className="px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Apellido"
                  className="px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <div>
                <div className="relative">
                  <span className="text-zinc-500 text-sm absolute left-3.5 top-1/2 -translate-y-1/2">@</span>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/^@+/, ''))}
                    placeholder="Nombre de usuario (ej: pomelix12)"
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                  />
                </div>
                {usernameStatus.msg && (
                  <p
                    className={`text-xs mt-1 ${
                      usernameStatus.available === true
                        ? 'text-emerald-400'
                        : usernameStatus.available === false
                        ? 'text-red-400'
                        : 'text-zinc-400'
                    }`}
                  >
                    {usernameStatus.msg}
                  </p>
                )}
              </div>

              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Correo electrónico"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <input
                    type={showRegPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Contraseña (mín. 8)"
                    className="w-full px-3.5 pr-9 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPass(!showRegPass)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <input
                  type={showRegPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirmar contraseña"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  required
                  min={13}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="Edad (Ej: 18)"
                  className="px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Número de teléfono"
                  className="px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">País (detectado automáticamente, editable)</label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {loading ? 'Creando cuenta...' : mode === 'claim-creator' ? 'Activar Creador Principal' : 'Crear Cuenta'}
              </button>

              <p className="text-center text-xs text-zinc-400 pt-1">
                ¿Ya tienes cuenta?{' '}
                <button type="button" onClick={() => setMode('login')} className="text-red-500 font-semibold cursor-pointer">
                  Iniciar Sesión
                </button>
              </p>
            </form>
          )}

          {mode === 'forgot' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <h2 className="text-xl font-display font-bold text-white">Recuperar Contraseña</h2>
                  <p className="text-xs text-zinc-400">Ingresa tu correo para enviarte un enlace seguro de un solo uso.</p>
                </div>
              </div>

              <form onSubmit={handleForgot} className="space-y-3">
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="Correo electrónico"
                  className="w-full px-4 py-3 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
                >
                  {loading ? 'Enviando...' : 'Enviar Enlace'}
                </button>
              </form>

              <div className="pt-4 border-t border-zinc-800 space-y-2">
                <p className="text-xs text-zinc-400">
                  {smtpConfigured
                    ? '¿No tienes acceso a tu correo?'
                    : '¿No recibiste el enlace o necesitas ayuda directa del creador?'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setMode('recovery-request');
                  }}
                  className="w-full py-2.5 rounded-xl border border-zinc-700 hover:border-red-500 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  Solicitar recuperación asistida de cuenta
                </button>
              </div>
            </div>
          )}

          {mode === 'recovery-request' && (
            <form onSubmit={handleRecoveryRequest} className="space-y-3.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMode('forgot')}
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div>
                  <h2 className="text-xl font-display font-bold text-white">Recuperar Cuenta</h2>
                  <p className="text-xs text-zinc-400">
                    Completa tus datos de registro para que el creador principal verifique y recupere tu cuenta.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Nombre"
                  className="px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Apellido"
                  className="px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <div className="relative">
                <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="@usuario (opcional)"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Correo electrónico registrado"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <div className="relative">
                <Phone className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Número de teléfono registrado"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                />
              </div>

              <textarea
                rows={2}
                value={recReason}
                onChange={(e) => setRecReason(e.target.value)}
                placeholder="Explica brevemente qué ocurrió o qué dato deseas actualizar"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
              />

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
              >
                {loading ? 'Enviando...' : 'Enviar solicitud de recuperación'}
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <h2 className="text-2xl font-display font-bold text-white">Crear Nueva Contraseña</h2>
              {resetValid === false ? (
                <div className="p-4 rounded-xl bg-red-950/50 border border-red-700/60 text-sm text-red-200 space-y-3">
                  <p>Este enlace de recuperación expiró o ya fue utilizado.</p>
                  <button
                    type="button"
                    onClick={() => setMode('forgot')}
                    className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Solicitar nuevo enlace
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-zinc-400">Ingresa tu nueva contraseña y confirma para continuar.</p>
                  <div className="relative">
                    <input
                      type={showResetPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nueva Contraseña"
                      className="w-full px-4 pr-11 py-3 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPass(!showResetPass)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      {showResetPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <input
                    type={showResetPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Confirmar Contraseña"
                    className="w-full px-4 py-3 rounded-xl bg-[#111116] border border-zinc-800 focus:border-red-600 focus:outline-none text-sm text-white"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
                  >
                    Confirmar Cambio
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Volver al inicio de sesión
              </button>
            </form>
          )}

          {mode === 'verified' && (
            <div className="text-center space-y-5 py-6">
              <div className="w-20 h-20 rounded-full bg-emerald-500/15 border-2 border-emerald-500 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-400" />
              </div>
              <div>
                <h2 className="text-2xl font-display font-bold text-white">¡Correo Verificado!</h2>
                <p className="text-sm text-zinc-400 mt-1">Tu cuenta ha sido verificada correctamente.</p>
              </div>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
              >
                Continuar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface MaintenanceScreenProps {
  message: string;
  isAccountMaintenance: boolean;
  user?: UserProfile | null;
  onLogout: () => void;
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  message,
  isAccountMaintenance,
  user,
  onLogout,
}) => {
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState('');
  const [err, setErr] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/recovery-request', {
        method: 'POST',
        body: JSON.stringify({
          firstName,
          lastName,
          username: user?.username || '',
          email,
          phone,
          reason: reason || 'Mantenimiento de cuenta / Actualización de registro',
        }),
      });
      setSent(res.message);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Error al enviar.');
    }
  };

  return (
    <div className="min-h-screen bg-[#070709] text-white flex items-center justify-center p-5">
      <div className="w-full max-w-lg rounded-2xl bg-[#111116] border border-red-900/50 p-7 space-y-5">
        <div className="flex items-center justify-between">
          <PomelixLogo size="sm" />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
            <Wrench className="w-4 h-4" /> Modo Mantenimiento
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-display font-bold text-white">
            {isAccountMaintenance ? 'Tu cuenta está en modo mantenimiento' : 'Aplicación en mantenimiento'}
          </h1>
          <p className="text-sm text-zinc-300 leading-relaxed">{message}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 pt-4 border-t border-zinc-800">
          <p className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-500" />
            Enviar datos al Creador Principal para actualizar o recuperar tu cuenta
          </p>
          {err && <p className="text-xs text-red-400">{err}</p>}
          {sent && <p className="text-xs text-emerald-400">{sent}</p>}
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Nombre"
              className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
            />
            <input
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Apellido"
              className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
            />
          </div>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Correo electrónico"
            className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
          />
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Número de teléfono"
            className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
          />
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Mensaje o motivo (opcional)"
            className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
          />
          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold cursor-pointer"
            >
              Enviar datos de recuperación
            </button>
            {user && (
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2.5 rounded-lg border border-zinc-700 text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                Salir
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
