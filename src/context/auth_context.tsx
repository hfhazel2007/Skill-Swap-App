import { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type AuthContextType = {
  userId: number | null; // Integer id (e.g., 1001) for your tables
  authId: string | null; // Supabase Auth UUID
  session: Session | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  userId: null,
  authId: null,
  session: null,
  loading: true,
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [userId, setUserId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  async function fetchDbUserId(currentSession: Session | null) {
    const authUuid = currentSession?.user?.id;
    const email = currentSession?.user?.email;

    if (!authUuid) {
      setUserId(null);
      setLoading(false);
      return;
    }

    try {
      // 1. Primary lookup by auth_id
      const { data: byAuthId } = await supabase
        .from('users')
        .select('id')
        .eq('auth_id', authUuid)
        .maybeSingle();

      if (byAuthId?.id) {
        setUserId(byAuthId.id);
        return;
      }

      // 2. Fallback lookup by email (for migrated or newly created rows missing auth_id)
      if (email) {
        const { data: byEmail } = await supabase
          .from('users')
          .select('id')
          .ilike('email', email)
          .maybeSingle();

        if (byEmail?.id) {
          setUserId(byEmail.id);
          // Backfill auth_id silently so future lookups hit step 1 immediately
          await supabase.from('users').update({ auth_id: authUuid }).eq('id', byEmail.id);
          return;
        }
      }

      setUserId(null);
    } catch (err) {
      console.error('Failed to resolve public.users id:', err);
      setUserId(null);
    } finally {
      setLoading(false);
    }
  }

  // 1. Listen to auth state changes without running DB queries inside the callback
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setUserId(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // 2. Fetch integer userId whenever session user changes
  useEffect(() => {
    if (session?.user?.id) {
      setLoading(true);
      fetchDbUserId(session);
    }
  }, [session?.user?.id]);

  return (
    <AuthContext.Provider
      value={{
        userId,
        authId: session?.user.id ?? null,
        session,
        loading,
        refreshUser: () => fetchDbUserId(session),
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);