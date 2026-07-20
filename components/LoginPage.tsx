'use client';

import { Sun } from 'lucide-react';
import Logo from './Logo';

interface LoginPageProps {
  dark: boolean;
  onToggleTheme: () => void;
  onLogin: (email: string) => void;
}

export default function LoginPage({ dark, onToggleTheme, onLogin }: LoginPageProps) {
  const bg = dark ? 'bg-black' : 'bg-zinc-50';
  const card = dark ? 'bg-bgLoginCard border-zinc-800' : 'bg-white border-zinc-200 shadow-xl';
  const input = dark ? 'bg-bgLoginInput border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-400' : 'text-zinc-500';
  const sub = dark ? 'text-zinc-500' : 'text-zinc-400';

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = (fd.get('email') as string).trim().toLowerCase();
    if (email) onLogin(email);
  };

  return (
    <div className={`min-h-screen ${bg} flex flex-col items-center justify-center relative px-4`}>
      <button
        onClick={onToggleTheme}
        className={`absolute top-6 right-6 p-2 rounded-lg ${dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'} transition-colors`}
        aria-label="Toggle theme"
      >
        <Sun size={18} />
      </button>

      <div className="flex flex-col items-center mb-8">
        <div className="flex items-center justify-center mb-2">
          <Logo dark={dark} />
        </div>
        <p className={`text-[11px] tracking-[0.25em] uppercase ${sub}`}>Mission Control</p>
      </div>

      <div className={`w-full max-w-md rounded-2xl border p-8 ${card}`}>
        <h1 className={`text-2xl font-bold mb-1 ${dark ? 'text-white' : 'text-zinc-900'}`}>Sign in</h1>
        <p className={`text-sm mb-8 ${sub}`}>Access the Digital Point operations platform.</p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${label}`}>Email</label>
            <input
              name="email"
              type="email"
              defaultValue="rodney@digitalpoint.com"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 transition-colors ${input}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${label}`}>Password</label>
            <input
              name="password"
              type="password"
              defaultValue="••••"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 transition-colors ${input}`}
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 text-sm transition-colors mt-2"
          >
            Sign in
          </button>
        </form>
      </div>

      <p className={`text-[11px] mt-8 ${sub}`}>Restricted system · Authorized personnel only</p>
    </div>
  );
}
