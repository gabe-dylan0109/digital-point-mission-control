'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createBrowserClient } from '@supabase/ssr';

interface GlobalPresence {
  user_id?: string;
  userId?: string;
}

interface PresenceContextValue {
  onlineUserIds: Set<string>;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function usePresence(): PresenceContextValue {
  const ctx = useContext(PresenceContext);
  if (!ctx) {
    throw new Error('usePresence must be used within PresenceProvider');
  }
  return ctx;
}

/**
 * Singleton owner of the `global-presence` Realtime channel.
 *
 * Sidebar and MessagesView previously each called supabase.channel('global-presence')
 * on the shared browser client. The second caller received the already-subscribed
 * topic and then attached `.on('presence')`, which throws:
 *   cannot add 'presence' callbacks ... after 'subscribe()'
 *
 * All `.on(...)` handlers are bound before `.subscribe()`. Track runs only after
 * SUBSCRIBED. Login / unauthenticated routes skip the channel entirely.
 */
export default function PresenceProvider({ children }: { children: ReactNode }) {
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [userId, setUserId] = useState<string | null>(null);

  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getUser().then(({ data }) => {
      if (!cancelled) setUserId(data.user?.id ?? null);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!userId) {
      setOnlineUserIds(new Set());
      return;
    }

    for (const existing of supabase.getChannels()) {
      if (existing.topic === 'realtime:global-presence') {
        supabase.removeChannel(existing);
      }
    }

    const channel = supabase.channel('global-presence', {
      config: { presence: { key: userId } },
    });

    const applyOnline = () => {
      const state = channel.presenceState<GlobalPresence>();
      const ids = Object.values(state)
        .flat()
        .map(m => m.user_id ?? m.userId)
        .filter((id): id is string => Boolean(id) && id !== userId);
      setOnlineUserIds(new Set(ids));
    };

    channel
      .on('presence', { event: 'sync' }, applyOnline)
      .on('presence', { event: 'join' }, applyOnline)
      .on('presence', { event: 'leave' }, applyOnline)
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          void channel.track({ user_id: userId });
        }
      });

    return () => {
      void channel.untrack();
      supabase.removeChannel(channel);
      setOnlineUserIds(new Set());
    };
  }, [supabase, userId]);

  const value = useMemo(() => ({ onlineUserIds }), [onlineUserIds]);

  return (
    <PresenceContext.Provider value={value}>
      {children}
    </PresenceContext.Provider>
  );
}
