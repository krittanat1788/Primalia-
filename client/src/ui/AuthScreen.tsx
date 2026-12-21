import React, { useState } from 'react';
import { Flame, Shield, Sparkles } from 'lucide-react';
import { apiRequest, setStoredToken } from '../api';
import type { CharacterState, InventoryItem } from '../../../shared/src/types';

interface AuthScreenProps {
  onSuccess: (data: { token: string; character: CharacterState; inventory: InventoryItem[] }) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { username, password } : { username, password, characterName };
      const res = await apiRequest<{ token: string; character: CharacterState; inventory: InventoryItem[] }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setStoredToken(res.token);
      onSuccess(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[radial-gradient(ellipse_at_top,_#2c241b_0%,_#120f0c_70%)] p-4">
      <div className="w-full max-w-md dst-panel rounded-2xl p-7 relative overflow-hidden">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-900/40 border-2 border-amber-500/60 mb-3">
            <Flame className="w-7 h-7 text-amber-400" />
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-wide text-amber-100">
            PRIMALIA
          </h1>
          <p className="text-xs uppercase tracking-[0.25em] text-amber-400/80 mt-0.5">
            Primal Survival • v1.0 Online
          </p>
          <p className="text-sm text-stone-400 mt-2">
            เกมเอาชีวิตรอด 2.5D ออนไลน์ • ฟาร์ม Auto • คราฟต์สืบทอด Trait • ตลาดเทรด
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-black/40 rounded-lg mb-5 border border-stone-800">
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`py-2 text-sm font-semibold rounded-md transition ${
              mode === 'register' ? 'bg-amber-700/80 text-white' : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            สร้างตัวละครใหม่
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 text-sm font-semibold rounded-md transition ${
              mode === 'login' ? 'bg-amber-700/80 text-white' : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            เข้าสู่ระบบ
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-stone-400 mb-1">ชื่อผู้ใช้ (Username)</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="เช่น hunter01"
              className="w-full px-3.5 py-2.5 rounded-lg bg-black/50 border border-stone-700 focus:border-amber-500 outline-none text-sm"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs text-stone-400 mb-1">ชื่อตัวละครในเกม</label>
              <input
                type="text"
                required
                value={characterName}
                onChange={(e) => setCharacterName(e.target.value)}
                placeholder="เช่น นักล่าเงา"
                className="w-full px-3.5 py-2.5 rounded-lg bg-black/50 border border-stone-700 focus:border-amber-500 outline-none text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-stone-400 mb-1">รหัสผ่าน</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="w-full px-3.5 py-2.5 rounded-lg bg-black/50 border border-stone-700 focus:border-amber-500 outline-none text-sm"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-950/70 border border-red-700/70 text-red-200 text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-lg bg-gradient-to-b from-amber-600 to-amber-800 hover:from-amber-500 hover:to-amber-700 border border-amber-400/50 font-bold text-white shadow-lg transition disabled:opacity-50"
          >
            {loading ? 'กำลังเชื่อมต่อเซิร์ฟเวอร์...' : mode === 'register' ? 'เริ่มผจญภัยเลย!' : 'เข้าสู่เกาะ'}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-stone-800/80 flex items-center justify-center gap-4 text-[11px] text-stone-400">
          <span className="flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Auto-Farm ออนไลน์
          </span>
          <span className="flex items-center gap-1">
            <Shield className="w-3.5 h-3.5 text-emerald-400" /> Server-Authoritative
          </span>
        </div>
      </div>
    </div>
  );
};
