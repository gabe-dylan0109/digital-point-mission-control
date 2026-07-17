'use client';

import { useState } from 'react';
import type { User } from '../lib/types';
import { USERS, DEPARTMENTS } from '../lib/data';
import { X } from 'lucide-react';

interface ProfileModalProps {
  user: User;
  activeTasks: number;
  deployedTasks: number;
  dark: boolean;
  onClose: () => void;
  onUpdate: (user: User) => void;
}

const TIER_OPTIONS = ['Tier 1 — Executive', 'Tier 2 — Engineering', 'Tier 3 — Staff'];

export default function ProfileModal({ user, activeTasks, deployedTasks, dark, onClose, onUpdate }: ProfileModalProps) {
  const [activeTab, setActiveTab] = useState<'profile' | 'directory'>('profile');
  const [passwordFields, setPasswordFields] = useState({ current: '', next: '' });
  const [directoryUsers, setDirectoryUsers] = useState(USERS);
  const canViewDirectory = user.tier.includes('Tier 1');
  const modal = dark ? 'bg-[#121212] border-zinc-700' : 'bg-white border-zinc-200';
  const input = dark ? 'bg-[#1a1a1a] border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-500' : 'text-zinc-400';
  const stat = dark ? 'bg-[#1a1a1a] border-zinc-800' : 'bg-zinc-50 border-zinc-200';

  const updateDirectoryUser = (id: string, field: 'department' | 'tier', value: string) => {
    setDirectoryUsers(prev => prev.map(item => item.id === id ? { ...item, [field]: value } : item));
  };

  const handlePasswordChange = () => {
    setPasswordFields({ current: '', next: '' });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className={`w-full max-w-lg rounded-2xl border shadow-2xl max-h-[90vh] overflow-y-auto ${modal}`}>
        <div className={`flex items-center justify-between p-6 border-b ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
          <h2 className={`text-sm font-bold tracking-[0.2em] uppercase ${dark ? 'text-white' : 'text-zinc-900'}`}>My Profile</h2>
          <button onClick={onClose} className={`${label} hover:text-white transition-colors`}>
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className={`text-sm font-semibold uppercase tracking-[0.2em] py-2 border-b-2 transition-colors ${activeTab === 'profile' ? 'border-white text-white' : 'border-transparent text-zinc-500 hover:text-white'}`}
              >
                My Profile
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('directory')}
                className={`text-sm font-semibold uppercase tracking-[0.2em] py-2 border-b-2 transition-colors ${activeTab === 'directory' ? 'border-white text-white' : 'border-transparent text-zinc-500 hover:text-white'}`}
                disabled={!canViewDirectory}
              >
                Company Directory
              </button>
            </div>
            <div className={`text-xs uppercase tracking-[0.2em] ${label}`}>{user.tier}</div>
          </div>

          {activeTab === 'profile' && (
            <>
              <div className="flex items-center gap-6">
                <div className="relative">
                  <img
                    src={`/headshots/${user.name}.png`}
                    alt={user.name}
                    className="w-20 h-20 rounded-full object-cover"
                    onError={(e) => {
                      const target = e.currentTarget as HTMLImageElement;
                      target.src = `/headshots/${user.name}.jpeg`;
                    }}
                  />
                  <div className={`absolute -top-1 -right-1 w-6 h-6 rounded-full ${dark ? 'bg-zinc-700' : 'bg-zinc-200'} flex items-center justify-center text-xs cursor-pointer`}>+</div>
                </div>
                <div className="flex gap-3">
                  <div className={`flex-1 rounded-xl border p-4 text-center ${stat}`}>
                    <div className={`text-3xl font-bold ${dark ? 'text-white' : 'text-zinc-900'}`}>{activeTasks}</div>
                    <div className={`text-[10px] font-bold tracking-wider uppercase mt-1 ${label}`}>Active</div>
                  </div>
                  <div className={`flex-1 rounded-xl border p-4 text-center ${stat}`}>
                    <div className={`text-3xl font-bold ${dark ? 'text-white' : 'text-zinc-900'}`}>{deployedTasks}</div>
                    <div className={`text-[10px] font-bold tracking-wider uppercase mt-1 ${label}`}>Deployed</div>
                  </div>
                </div>
              </div>

              <div>
                <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Full Name</label>
                <input
                  value={user.name}
                  onChange={e => onUpdate({ ...user, name: e.target.value })}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Department</label>
                  <select
                    value={user.department}
                    onChange={e => onUpdate({ ...user, department: e.target.value })}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                  >
                    {DEPARTMENTS.map(dept => (
                      <option key={dept} value={dept}>{dept}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Job Title</label>
                  <input
                    value={user.role}
                    onChange={e => onUpdate({ ...user, role: e.target.value })}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>System Email</label>
                  <div className={`text-sm border-b pb-2 ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}>{user.email}</div>
                </div>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Emergency Contact</label>
                  <input
                    value={user.emergencyContact || ''}
                    onChange={e => onUpdate({ ...user, emergencyContact: e.target.value })}
                    className={`w-full border-b pb-2 text-sm outline-none bg-transparent ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Current Password</label>
                  <input
                    type="password"
                    value={passwordFields.current}
                    onChange={e => setPasswordFields(prev => ({ ...prev, current: e.target.value }))}
                    disabled
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-not-allowed ${input}`}
                  />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>New Password</label>
                  <input
                    type="password"
                    value={passwordFields.next}
                    onChange={e => setPasswordFields(prev => ({ ...prev, next: e.target.value }))}
                    disabled
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-not-allowed ${input}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={handlePasswordChange}
                  className="w-full rounded-2xl bg-white text-black py-3 text-sm font-semibold uppercase tracking-wide hover:bg-zinc-200 transition-colors"
                >
                  Update Password
                </button>
              </div>
            </>
          )}

          {activeTab === 'directory' && canViewDirectory && (
            <div className="space-y-4">
              {directoryUsers.map(directoryUser => (
                <div key={directoryUser.id} className={`rounded-2xl border p-4 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                  <div className="flex items-center gap-4 mb-3">
                    <div className="h-12 w-12 rounded-full overflow-hidden bg-zinc-900">
                      <img
                        src={`/headshots/${directoryUser.name}.png`}
                        alt={directoryUser.name}
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          const target = e.currentTarget as HTMLImageElement;
                          target.src = `/headshots/${directoryUser.name}.jpeg`;
                        }}
                      />
                    </div>
                    <div>
                      <div className={`text-sm font-semibold ${dark ? 'text-white' : 'text-zinc-900'}`}>{directoryUser.name}</div>
                      <div className={`text-xs uppercase tracking-[0.2em] ${dark ? 'text-zinc-500' : 'text-zinc-500'}`}>{directoryUser.role}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1.2fr_1fr] gap-4">
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Department</label>
                      <select
                        value={directoryUser.department}
                        onChange={e => updateDirectoryUser(directoryUser.id, 'department', e.target.value)}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      >
                        {DEPARTMENTS.map(dept => (
                          <option key={dept} value={dept}>{dept}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Tier Level</label>
                      <select
                        value={directoryUser.tier}
                        onChange={e => updateDirectoryUser(directoryUser.id, 'tier', e.target.value)}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      >
                        {TIER_OPTIONS.map(tier => (
                          <option key={tier} value={tier}>{tier}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'directory' && !canViewDirectory && (
            <div className="rounded-2xl border p-6 text-center text-sm ${dark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-500'}">
              Only Executive Directors may view the company directory.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
