import React, { useState } from 'react';
import { Flame, Shield, Sparkles } from 'lucide-react';
import { apiRequest, setStoredToken } from '../api';
import type { CharacterState, InventoryItem } from '../../../shared/src/types';

import { LookPicker, PathPicker, type CreatorConfigs } from './CharacterCreator';

interface AuthScreenProps {
  configs: CreatorConfigs | null; // null until the server has answered
  onSuccess: (data: { token: string; character: CharacterState; inventory: InventoryItem[] }) => void;
}

interface FieldProps {
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

const Field: React.FC<FieldProps> = ({ label, type = 'text', value, onChange, placeholder }) => (
  <label className="block">
    <span className="block text-xs text-stone-400 mb-1">{label}</span>
    <input
      type={type}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full px-3.5 py-2.5 rounded-lg bg-black/50 border border-stone-700 focus:border-amber-500 outline-none text-sm"
    />
  </label>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({ configs, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [skin, setSkin] = useState('default');
  const [path, setPath] = useState('hunter');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { username, password } : { username, password, characterName, skin, path };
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

  const registering = mode === 'register';

  return (
    <div className="h-screen w-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,_#2c241b_0%,_#120f0c_70%)]">
      <div className="min-h-full flex items-center justify-center p-4">
        <div className={`w-full dst-panel rounded-2xl p-5 sm:p-7 relative ${registering ? 'max-w-4xl' : 'max-w-md'}`}>
          <div className={`text-center ${registering ? 'mb-4' : 'mb-6'}`}>
            {!registering && (
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-900/40 border-2 border-amber-500/60 mb-3">
                <Flame className="w-7 h-7 text-amber-400" />
              </div>
            )}
            <h1 className="font-display text-3xl font-extrabold tracking-wide text-amber-100">
              PRIMALIA
            </h1>
            <p className="text-xs uppercase tracking-[0.25em] text-amber-400/80 mt-0.5">
              Primal Survival • v1.0 Online
            </p>
            {!registering && (
              <p className="text-sm text-stone-400 mt-2">
                เกมเอาชีวิตรอด 2.5D ออนไลน์ • ฟาร์ม Auto • คราฟต์สืบทอด Trait • ตลาดเทรด
              </p>
            )}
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
            {registering && configs && (
              <div className="grid gap-5 md:grid-cols-2">
                <LookPicker starters={configs.starters} value={skin} onChange={setSkin} />
                <PathPicker configs={configs} value={path} onChange={setPath} />
              </div>
            )}

            <div className={registering ? 'grid gap-3 md:grid-cols-3' : 'space-y-4'}>
              {registering && (
                <Field label="ชื่อตัวละครในเกม" value={characterName} onChange={setCharacterName} placeholder="เช่น นักล่าเงา" />
              )}
              <Field label="ชื่อผู้ใช้ (Username)" value={username} onChange={setUsername} placeholder="เช่น hunter01" />
              <Field label="รหัสผ่าน" type="password" value={password} onChange={setPassword} placeholder="••••••" />
            </div>

            {error && (
              <div role="alert" className="p-2.5 rounded-lg bg-red-950/70 border border-red-700/70 text-red-200 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (registering && !configs)}
              className="w-full py-3 rounded-lg bg-gradient-to-b from-amber-600 to-amber-800 hover:from-amber-500 hover:to-amber-700 border border-amber-400/50 font-bold text-white shadow-lg transition disabled:opacity-50"
            >
              {loading || (registering && !configs) ? 'กำลังเชื่อมต่อเซิร์ฟเวอร์...' : registering ? 'เริ่มผจญภัยเลย!' : 'เข้าสู่เกาะ'}
            </button>
          </form>

          {!registering && (
            <div className="mt-5 pt-4 border-t border-stone-800/80 flex items-center justify-center gap-4 text-[11px] text-stone-400">
              <span className="flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Auto-Farm ออนไลน์
              </span>
              <span className="flex items-center gap-1">
                <Shield className="w-3.5 h-3.5 text-emerald-400" /> Server-Authoritative
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
