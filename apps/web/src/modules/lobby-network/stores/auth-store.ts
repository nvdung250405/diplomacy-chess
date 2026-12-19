import { create } from "zustand";
import { apiClient, ApiError } from "../api-client.js";
import { gameSocket, type ConnectionStatus } from "../socket-client.js";
import type { AuthResponse, UserProfile } from "../types.js";

const STORAGE_KEY = "daiviet_diplomacy_auth_v1";

interface PersistedAuthState {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly user: UserProfile;
}

function readStorage(): PersistedAuthState | null {
  if (typeof globalThis.localStorage === "undefined") return null;
  try {
    const raw = globalThis.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedAuthState>;
    if (
      typeof parsed.accessToken === "string" &&
      typeof parsed.refreshToken === "string" &&
      parsed.user &&
      typeof parsed.user.id === "string"
    ) {
      return parsed as PersistedAuthState;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStorage(state: PersistedAuthState | null): void {
  if (typeof globalThis.localStorage === "undefined") return;
  try {
    if (!state) {
      globalThis.localStorage.removeItem(STORAGE_KEY);
    } else {
      globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface AuthStoreState {
  user: UserProfile | null;
  accessToken: string | null;
  refreshToken: string | null;
  connectionStatus: ConnectionStatus;
  hydrated: boolean;
  loading: boolean;
  error: string | null;
  hydrateFromStorage(): Promise<void>;
  login(email: string, password: string): Promise<boolean>;
  register(email: string, username: string, password: string): Promise<boolean>;
  playAsGuest(displayName?: string): Promise<boolean>;
  upgradeGuest(email: string, username: string, password: string): Promise<boolean>;
  logout(): Promise<void>;
  clearError(): void;
}

function applyAuthResponse(
  set: (partial: Partial<AuthStoreState>) => void,
  res: AuthResponse,
): void {
  writeStorage({
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    user: res.user,
  });
  set({
    user: res.user,
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    loading: false,
    error: null,
  });
  gameSocket.connect(res.accessToken);
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Đã xảy ra lỗi không xác định.";
}

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  connectionStatus: gameSocket.getConnectionStatus(),
  hydrated: false,
  loading: false,
  error: null,

  clearError() {
    set({ error: null });
  },

  async hydrateFromStorage() {
    const saved = readStorage();
    if (!saved) {
      set({ hydrated: true });
      return;
    }

    set({
      user: saved.user,
      accessToken: saved.accessToken,
      refreshToken: saved.refreshToken,
    });

    try {
      const me = await apiClient.getMe();
      const latestToken = get().accessToken;
      if (latestToken) {
        writeStorage({
          accessToken: latestToken,
          refreshToken: get().refreshToken ?? saved.refreshToken,
          user: me,
        });
        gameSocket.connect(latestToken);
      }
      set({ user: me, hydrated: true, error: null });
    } catch {
      writeStorage(null);
      gameSocket.disconnect();
      set({
        user: null,
        accessToken: null,
        refreshToken: null,
        hydrated: true,
      });
    }
  },

  async login(email, password) {
    set({ loading: true, error: null });
    try {
      const res = await apiClient.login({ email, password });
      applyAuthResponse(set, res);
      return true;
    } catch (err) {
      set({ loading: false, error: formatErrorMessage(err) });
      return false;
    }
  },

  async register(email, username, password) {
    set({ loading: true, error: null });
    try {
      const res = await apiClient.register({ email, username, password });
      applyAuthResponse(set, res);
      return true;
    } catch (err) {
      set({ loading: false, error: formatErrorMessage(err) });
      return false;
    }
  },

  async playAsGuest(displayName) {
    set({ loading: true, error: null });
    try {
      const res = await apiClient.createGuest(displayName);
      applyAuthResponse(set, res);
      return true;
    } catch (err) {
      set({ loading: false, error: formatErrorMessage(err) });
      return false;
    }
  },

  async upgradeGuest(email, username, password) {
    set({ loading: true, error: null });
    try {
      const res = await apiClient.upgradeGuest({ email, username, password });
      applyAuthResponse(set, res);
      return true;
    } catch (err) {
      set({ loading: false, error: formatErrorMessage(err) });
      return false;
    }
  },

  async logout() {
    const refreshToken = get().refreshToken;
    try {
      if (get().accessToken) {
        await apiClient.logout(refreshToken ?? undefined);
      }
    } catch {
      // Clear local session regardless of network failure
    }
    writeStorage(null);
    gameSocket.disconnect();
    apiClient.clearMatchMapCache();
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      error: null,
    });
  },
}));

apiClient.setTokenProvider({
  getAccessToken: () => useAuthStore.getState().accessToken,
  getRefreshToken: () => useAuthStore.getState().refreshToken,
  onTokensRefreshed: (auth) => {
    writeStorage({
      accessToken: auth.accessToken,
      refreshToken: auth.refreshToken,
      user: auth.user,
    });
    useAuthStore.setState({
      accessToken: auth.accessToken,
      refreshToken: auth.refreshToken,
      user: auth.user,
    });
    if (!gameSocket.isRefreshingAuth()) {
      gameSocket.connect(auth.accessToken);
    }
  },
  onAuthExpired: () => {
    writeStorage(null);
    gameSocket.disconnect();
    useAuthStore.setState({
      user: null,
      accessToken: null,
      refreshToken: null,
    });
  },
});

gameSocket.setAuthHandlers({
  onRefreshToken: () => apiClient.refreshAccessToken(),
  onAuthExpired: () => {
    writeStorage(null);
    useAuthStore.setState({
      user: null,
      accessToken: null,
      refreshToken: null,
    });
  },
});

gameSocket.onStatusChange((connectionStatus) => {
  useAuthStore.setState({ connectionStatus });
});
