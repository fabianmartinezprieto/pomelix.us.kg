import React, { useEffect, useState } from 'react';
import { CheckCircle2, Search, Send, X } from 'lucide-react';
import type { UserProfile } from '../types';
import { apiRequest } from '../lib/api';

interface ShareModalProps {
  itemType: 'song' | 'album' | 'profile' | 'playlist';
  itemId: number;
  label: string;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ itemType, itemId, label, onClose }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserProfile[]>([]);
  const [selectedUsername, setSelectedUsername] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const res = await apiRequest<{ users: UserProfile[] }>(`/api/users/search?q=${encodeURIComponent(query)}`);
        setResults(res.users);
      } catch {
        setResults([]);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUsername) {
      setError('Selecciona un usuario destinatario.');
      return;
    }
    setError('');
    try {
      await apiRequest('/api/shares', {
        method: 'POST',
        body: JSON.stringify({
          recipientUsername: selectedUsername,
          itemType,
          itemId,
          message,
        }),
      });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo compartir.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111116] border border-zinc-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-display font-bold text-white">Compartir en POMELIX</h3>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-zinc-400">
          Compartiendo: <strong className="text-white">{label}</strong>
        </p>

        {sent ? (
          <div className="py-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <p className="text-sm text-white font-semibold">Enviado a @{selectedUsername}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSend} className="space-y-3">
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar destinatario por @usuario o nombre..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white"
              />
            </div>

            <div className="max-h-40 overflow-y-auto divide-y divide-zinc-800/60 border border-zinc-800 rounded-xl">
              {results.length === 0 ? (
                <p className="p-3 text-xs text-zinc-500">Sin resultados.</p>
              ) : (
                results.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUsername(u.username)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between text-xs cursor-pointer ${
                      selectedUsername === u.username ? 'bg-red-950/50 text-white' : 'text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <span>
                      <strong>{u.artistName}</strong> · @{u.username}
                    </span>
                    {selectedUsername === u.username && <CheckCircle2 className="w-4 h-4 text-red-500" />}
                  </button>
                ))
              )}
            </div>

            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Agrega un mensaje (opcional)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white"
            />

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" /> Enviar dentro de POMELIX
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
