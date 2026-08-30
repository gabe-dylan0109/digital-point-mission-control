'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createBrowserClient } from '@supabase/ssr';
import type { RealtimeChannel } from '@supabase/supabase-js';

interface GlobalPresence {
  user_id?: string;
  userId?: string;
  typingInThreadId?: string | null;
}

interface PresenceContextValue {
  onlineUserIds: Set<string>;
  /** Other users currently typing, keyed by user id → thread id. */
  typingByUser: Map<string, string>;
  /** Broadcast this client's typing thread. Pass null to clear. Always additive to online track. */
  setTyping: (threadId: string | null) => void;
}

const PresenceContext = createContext<PresenceContextValue | null>(null);

export function usePresence(): PresenceContextValue {
  const ctx = useContext(PresenceContext);
  if (!ctx) {
    throw new Error('usePresence must be used within PresenceProvider');
  }
  return ctx;
}

function presenceUserId(meta: GlobalPresence): string | undefined {
  return meta.user_id ?? meta.userId;
}

/**
 * Singleton owner of the `global-presence` Realtime channel.
 *
 * Online status and per-thread typing share one track payload so a typing
 * update cannot drop the user from the online set. All `.on(...)` handlers
 * are bound before `.subscribe()`.
 */
export default function PresenceProvider({ children }: { children: ReactNode }) {
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [typingByUser, setTypingByUser] = useState<Map<string, string>>(new Map());
  const [userId, setUserId] = useState<string | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = userId;

  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  const setTyping = useCallback((threadId: string | null) => {
    const channel = channelRef.current;
    const id = userIdRef.current;
    if (!channel || !id) return;
    void channel.track({
      user_id: id,
      typingInThreadId: threadId,
    });
  }, []);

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
      channelRef.current = null;
      setOnlineUserIds(new Set());
      setTypingByUser(new Map());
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
    channelRef.current = channel;

    const applyPresence = () => {
      const state = channel.presenceState<GlobalPresence>();
      const online = new Set<string>();
      const typing = new Map<string, string>();
      for (const metas of Object.values(state)) {
        for (const meta of metas) {
          const id = presenceUserId(meta);
          if (!id || id === userId) continue;
          online.add(id);
          if (meta.typingInThreadId) typing.set(id, meta.typingInThreadId);
        }
      }
      setOnlineUserIds(online);
      setTypingByUser(typing);
    };

    channel
      .on('presence', { event: 'sync' }, applyPresence)
      .on('presence', { event: 'join' }, applyPresence)
      .on('presence', { event: 'leave' }, applyPresence)
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          void channel.track({ user_id: userId, typingInThreadId: null });
        }
      });

    return () => {
      channelRef.current = null;
      void channel.untrack();
      supabase.removeChannel(channel);
      setOnlineUserIds(new Set());
      setTypingByUser(new Map());
    };
  }, [supabase, userId]);

  const value = useMemo(
    () => ({ onlineUserIds, typingByUser, setTyping }),
    [onlineUserIds, typingByUser, setTyping]
  );

  return (
    <PresenceContext.Provider value={value}>
      {children}
    </PresenceContext.Provider>
  );
}
