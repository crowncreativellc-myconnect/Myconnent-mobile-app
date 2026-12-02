import { useEffect, useCallback } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import { useCircleStore } from '../store/circleStore';
import { resetPurchaser } from '../lib/purchases';
import { unregisterPushToken } from '../lib/pushTokens';
import { useCircleRequestStore } from './useCircleRequests';
import type { UserProfile, ApiResult } from '../types';

export function useAuth() {
  const {
    session,
    profile,
    isLoading,
    isInitialized,
    setSession,
    setProfile,
    setLoading,
    setInitialized,
    signOut: clearAuth,
  } = useAuthStore();

  // ─── Fetch Profile ──────────────────────────────────────────────────────────
  const fetchProfile = useCallback(
    async (userId: string): Promise<ApiResult<UserProfile>> => {
      try {
        // Own full row (incl. email and private settings). Other people's
        // profiles are readable only via PUBLIC_PROFILE_COLUMNS.
        const { data, error } = await supabase.rpc('get_my_profile').single();

        if (error) throw error;
        if ((data as UserProfile | null)?.id !== userId) throw new Error('Profile not found');
        setProfile(data as UserProfile);
        return { data: data as UserProfile, error: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load profile';
        return { data: null, error: { message } };
      }
    },
    [setProfile],
  );

  // ─── Initialize Session ─────────────────────────────────────────────────────
  useEffect(() => {
    let mounted = true;

    const init = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;

      const currentSession = data.session;
      setSession(currentSession);

      if (currentSession?.user?.id) {
        await fetchProfile(currentSession.user.id);
      }

      setInitialized(true);
    };

    void init();

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (_event, newSession: Session | null) => {
        if (!mounted) return;
        setSession(newSession);

        if (newSession?.user?.id) {
          await fetchProfile(newSession.user.id);
        } else {
          setProfile(null);
        }
      },
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [fetchProfile, setInitialized, setProfile, setSession]);

  // ─── Sign In ────────────────────────────────────────────────────────────────
  const signIn = useCallback(
    async (email: string, password: string): Promise<ApiResult<Session>> => {
      setLoading(true);
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

        if (error) throw error;
        return { data: data.session!, error: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sign in failed';
        return { data: null, error: { message } };
      } finally {
        setLoading(false);
      }
    },
    [setLoading],
  );

  // ─── Sign Up ────────────────────────────────────────────────────────────────
  // Optional `inviteCode` is forwarded to the DB trigger as `invited_by_code`
  // in raw_user_meta_data. The trigger looks it up, auto-connects inviter and
  // invitee, and credits the inviter with +30 referral points.
  const signUp = useCallback(
    async (
      email: string,
      password: string,
      fullName: string,
      inviteCode?: string,
    ): Promise<ApiResult<Session>> => {
      setLoading(true);
      try {
        const metadata: Record<string, string> = { full_name: fullName };
        const normalizedCode = inviteCode?.trim().toUpperCase();
        if (normalizedCode) {
          metadata.invited_by_code = normalizedCode;
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: metadata,
          },
        });

        if (error) throw error;
        return { data: data.session!, error: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Registration failed';
        return { data: null, error: { message } };
      } finally {
        setLoading(false);
      }
    },
    [setLoading],
  );

  // ─── Email code (passwordless) ──────────────────────────────────────────────
  // Sends a 6-digit code. For new accounts, `fullName` and the invite (token
  // from a circle invite link, or an 8-char personal code) ride along in
  // raw_user_meta_data for handle_new_user() to resolve.
  // Requires the Supabase "Magic Link" / "Confirm signup" email templates to
  // include {{ .Token }} — see README.
  const sendEmailCode = useCallback(
    async (
      email: string,
      opts: {
        createUser: boolean;
        fullName?: string;
        invite?: { kind: 'token' | 'code'; value: string } | null;
      },
    ): Promise<ApiResult<null>> => {
      setLoading(true);
      try {
        const data: Record<string, string> = {};
        if (opts.fullName) data.full_name = opts.fullName.trim();
        if (opts.invite?.kind === 'token') data.invite_token = opts.invite.value;
        if (opts.invite?.kind === 'code') data.invited_by_code = opts.invite.value;

        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim().toLowerCase(),
          options: { shouldCreateUser: opts.createUser, data },
        });
        if (error) throw error;
        return { data: null, error: null };
      } catch (err) {
        let message = err instanceof Error ? err.message : 'Could not send the code';
        if (/signups? not allowed/i.test(message)) {
          message = 'No account found for that email. Tap "Get started" to create one.';
        }
        return { data: null, error: { message } };
      } finally {
        setLoading(false);
      }
    },
    [setLoading],
  );

  const verifyEmailCode = useCallback(
    async (email: string, code: string): Promise<ApiResult<Session>> => {
      setLoading(true);
      try {
        const { data, error } = await supabase.auth.verifyOtp({
          email: email.trim().toLowerCase(),
          token: code.trim(),
          type: 'email',
        });
        if (error) throw error;
        if (!data.session) throw new Error('That code didn\'t work. Try again.');
        return { data: data.session, error: null };
      } catch (err) {
        let message = err instanceof Error ? err.message : 'Verification failed';
        if (/expired|invalid/i.test(message)) message = 'That code is wrong or has expired. Check it or send a new one.';
        return { data: null, error: { message } };
      } finally {
        setLoading(false);
      }
    },
    [setLoading],
  );

  // ─── Sign Out ───────────────────────────────────────────────────────────────
  const signOut = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      // While still signed in: stop this phone getting this account's pushes.
      await unregisterPushToken();
      await supabase.auth.signOut();
      await resetPurchaser();
      clearAuth();
      useCircleStore.getState().reset();
      useCircleRequestStore.getState().reset();
    } finally {
      setLoading(false);
    }
  }, [clearAuth, setLoading]);

  // ─── Delete Account ─────────────────────────────────────────────────────────
  // Server deletes the auth user (cascading to all profile data), then we
  // clear the local session. signOut's server call may 401 once the user is
  // gone; supabase-js still clears the local session in that case.
  const deleteAccount = useCallback(async (): Promise<ApiResult<null>> => {
    setLoading(true);
    try {
      const { error } = await supabase.functions.invoke('delete-account', { body: {} });
      if (error) return { data: null, error: { message: 'Could not delete your account. Please try again or contact support.' } };
      await supabase.auth.signOut({ scope: 'local' });
      await resetPurchaser();
      clearAuth();
      useCircleStore.getState().reset();
      useCircleRequestStore.getState().reset();
      return { data: null, error: null };
    } finally {
      setLoading(false);
    }
  }, [clearAuth, setLoading]);

  // ─── Reset Password (code-based) ────────────────────────────────────────────
  // Supabase's "Reset Password" email template must include {{ .Token }} so
  // the email carries a code instead of (only) a link. Code-based reset needs
  // no deep link or redirect-URL allowlist, and also lets passwordless
  // (code sign-up) accounts set a password for the first time.
  const sendPasswordResetCode = useCallback(
    async (email: string): Promise<ApiResult<null>> => {
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase());
        if (error) throw error;
        return { data: null, error: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not send the reset code';
        return { data: null, error: { message } };
      }
    },
    [],
  );

  // Verifies the recovery code (which signs the user in) and immediately sets
  // the new password. Both happen in one call because the (auth) layout
  // redirects into the app as soon as a session lands.
  const resetPasswordWithCode = useCallback(
    async (email: string, code: string, newPassword: string): Promise<ApiResult<null>> => {
      setLoading(true);
      try {
        const { error: verifyError } = await supabase.auth.verifyOtp({
          email: email.trim().toLowerCase(),
          token: code.trim(),
          type: 'recovery',
        });
        if (verifyError) {
          const message = /expired|invalid/i.test(verifyError.message)
            ? 'That code is wrong or has expired. Check it or send a new one.'
            : verifyError.message;
          return { data: null, error: { message } };
        }
        const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
        if (updateError) {
          return {
            data: null,
            error: { message: `You're signed in, but the new password wasn't saved: ${updateError.message}. You can set it in Settings.` },
          };
        }
        return { data: null, error: null };
      } finally {
        setLoading(false);
      }
    },
    [setLoading],
  );

  return {
    session,
    profile,
    isLoading,
    isInitialized,
    isAuthenticated: session !== null,
    signIn,
    signUp,
    sendEmailCode,
    verifyEmailCode,
    signOut,
    deleteAccount,
    sendPasswordResetCode,
    resetPasswordWithCode,
    refreshProfile: () => session?.user?.id ? fetchProfile(session.user.id) : Promise.resolve({ data: null, error: { message: 'No session' } }),
  };
}
