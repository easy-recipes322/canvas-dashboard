import { create } from 'zustand';
import { authApi, type AuthUser } from '@/api/auth';
import { setAuthToken, setUnauthorizedHandler } from '@/api/client';
import { useTemplateStore } from './useTemplateStore';
import { useAssetStore } from './useAssetStore';
import { useEditorStore } from './useEditorStore';
import { useHistoryStore } from './useHistoryStore';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  initialized: boolean;
  loading: boolean;
  hasUsers: boolean | null;

  initAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<{ templates: number; assets: number; folders: number } | undefined>;
  logout: () => Promise<void>;
  regenerateApiKey: () => Promise<string>;
  clearSession: () => void;
}

function resetWorkspaceStores() {
  useTemplateStore.getState().reset();
  useAssetStore.getState().reset();
  useEditorStore.getState().reset();
  useHistoryStore.getState().clear();
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  initialized: false,
  loading: false,
  hasUsers: null,

  clearSession: () => {
    setAuthToken(null);
    resetWorkspaceStores();
    set({ user: null, token: null, initialized: true, loading: false });
  },

  initAuth: async () => {
    set({ loading: true });
    try {
      const [statusRes, meRes] = await Promise.allSettled([
        authApi.status(),
        authApi.me(),
      ]);

      const hasUsers =
        statusRes.status === 'fulfilled' && statusRes.value.data
          ? statusRes.value.data.hasUsers
          : null;

      if (meRes.status === 'fulfilled' && meRes.value.data?.user) {
        const { user, token } = meRes.value.data;
        setAuthToken(token);
        set({
          user,
          token,
          hasUsers: true,
          initialized: true,
          loading: false,
        });
      } else {
        setAuthToken(null);
        set({
          user: null,
          token: null,
          hasUsers,
          initialized: true,
          loading: false,
        });
      }
    } catch {
      setAuthToken(null);
      set({ user: null, token: null, initialized: true, loading: false });
    }
  },

  login: async (email: string, password: string) => {
    set({ loading: true });
    try {
      const res = await authApi.login(email, password);
      const { user, token } = res.data!;
      resetWorkspaceStores();
      setAuthToken(token);
      set({ user, token, hasUsers: true, initialized: true, loading: false });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  register: async (email: string, password: string) => {
    set({ loading: true });
    try {
      const res = await authApi.register(email, password);
      const { user, token, claimed } = res.data!;
      resetWorkspaceStores();
      setAuthToken(token);
      set({ user, token, hasUsers: true, initialized: true, loading: false });
      return claimed;
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  logout: async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear client state even if server logout fails
    } finally {
      setAuthToken(null);
      resetWorkspaceStores();
      set({ user: null, token: null, initialized: true, loading: false });
    }
  },

  regenerateApiKey: async () => {
    const res = await authApi.regenerateApiKey();
    const newKey = res.data!.apiKey;
    set(state => ({
      user: state.user ? { ...state.user, apiKey: newKey } : null,
    }));
    return newKey;
  },
}));

// Register global 401 handler so expired/revoked sessions clear client state immediately
setUnauthorizedHandler(() => {
  useAuthStore.getState().clearSession();
});
