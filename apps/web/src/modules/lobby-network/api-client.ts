import {
  MapSnapshotV25Schema,
  PlayerScopedMatchStateSchema,
  RoundResolutionSchema,
  type ErrorCode,
  type MapSize,
  type MapSnapshotV25,
  type PlayerScopedMatchState,
  type RoomStatus,
  type RoundResolution,
} from "@diplomacy-chess/game-core";
import type {
  ApiErrorBody,
  AuthResponse,
  CreateRoomBody,
  FullMatchReplay,
  LeaveRoomResponse,
  MapPresetsResponse,
  ModerationReportRequest,
  ModerationReportResponse,
  RoomDetail,
  RoomListResponse,
  RoundSummaryListResponse,
  StartMatchResponse,
  UpdateRoomConfigBody,
  UserMatchHistoryResponse,
  UserProfile,
} from "./types.js";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode | string;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    status: number,
    code: ErrorCode | string,
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface TokenProvider {
  getAccessToken(): string | null;
  getRefreshToken(): string | null;
  onTokensRefreshed(auth: AuthResponse): void;
  onAuthExpired(): void;
}

const DEFAULT_API_BASE_URL = "http://localhost:3000";
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

function readApiBaseUrl(): string {
  const raw =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;
  return (raw?.trim() || DEFAULT_API_BASE_URL).replace(/\/+$/, "");
}

export interface ApiClientOptions {
  readonly timeoutMs?: number;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private tokenProvider: TokenProvider | null = null;
  private refreshPromise: Promise<string | null> | null = null;
  private readonly matchMapCache = new Map<string, MapSnapshotV25>();

  constructor(baseUrl: string = readApiBaseUrl(), options: ApiClientOptions = {}) {
    this.baseUrl = baseUrl;
    this.defaultTimeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  public setTokenProvider(provider: TokenProvider): void {
    this.tokenProvider = provider;
  }

  public clearMatchMapCache(matchId?: string): void {
    if (matchId) {
      this.matchMapCache.delete(matchId);
    } else {
      this.matchMapCache.clear();
    }
  }

  public refreshAccessToken(): Promise<string | null> {
    return this.runRefreshOnce();
  }

  private async runRefreshOnce(): Promise<string | null> {
    if (!this.tokenProvider) return null;
    const refreshToken = this.tokenProvider.getRefreshToken();
    if (!refreshToken) return null;

    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const controller = new AbortController();
      const timeoutId = globalThis.setTimeout(() => controller.abort(), this.defaultTimeoutMs);
      try {
        const res = await fetch(`${this.baseUrl}/api/v1/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
          signal: controller.signal,
        });
        if (!res.ok) {
          this.tokenProvider?.onAuthExpired();
          return null;
        }
        const data = (await res.json()) as AuthResponse;
        this.tokenProvider?.onTokensRefreshed(data);
        return data.accessToken;
      } catch {
        return null;
      } finally {
        globalThis.clearTimeout(timeoutId);
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  private async request<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      auth?: boolean;
      headers?: Readonly<Record<string, string>>;
      retried?: boolean;
      signal?: AbortSignal;
      timeoutMs?: number;
    } = {},
  ): Promise<T> {
    const method = options.method ?? "GET";
    const headers: Record<string, string> = {
      ...(options.headers ?? {}),
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (options.auth !== false) {
      const token = this.tokenProvider?.getAccessToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = (): void => {
      controller.abort(options.signal?.reason);
    };

    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort(options.signal.reason);
      } else {
        options.signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const timeoutId = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw new ApiError(
          408,
          "ERR_TIMEOUT",
          "Yêu cầu quá thời gian phản hồi. Vui lòng thử lại.",
        );
      }
      if (error instanceof TypeError) {
        throw new ApiError(
          0,
          "ERR_NETWORK",
          "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
        );
      }
      throw error;
    } finally {
      globalThis.clearTimeout(timeoutId);
      options.signal?.removeEventListener("abort", onExternalAbort);
    }

    if (res.status === 401 && options.auth !== false && !options.retried) {
      const newToken = await this.runRefreshOnce();
      if (newToken) {
        return this.request<T>(path, { ...options, retried: true });
      }
    }

    if (res.status === 204) {
      return undefined as T;
    }

    if (!res.ok) {
      let errBody: Partial<ApiErrorBody> | null = null;
      try {
        errBody = (await res.json()) as Partial<ApiErrorBody>;
      } catch {
        errBody = null;
      }
      throw new ApiError(
        res.status,
        errBody?.code ?? "ERR_INTERNAL",
        errBody?.message ?? `Request failed with status ${res.status}.`,
        errBody?.details,
      );
    }

    return (await res.json()) as T;
  }

  // --- Auth ---
  public register(input: {
    email: string;
    username: string;
    password: string;
  }): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      body: input,
      auth: false,
    });
  }

  public login(input: { email: string; password: string }): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      body: input,
      auth: false,
    });
  }

  public createGuest(displayName?: string): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/v1/auth/guest", {
      method: "POST",
      body: displayName?.trim() ? { displayName: displayName.trim() } : {},
      auth: false,
    });
  }

  public upgradeGuest(input: {
    email: string;
    username: string;
    password: string;
  }): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/v1/auth/upgrade-guest", {
      method: "POST",
      body: input,
    });
  }

  public refresh(refreshToken: string): Promise<AuthResponse> {
    return this.request<AuthResponse>("/api/v1/auth/refresh", {
      method: "POST",
      body: { refreshToken },
      auth: false,
    });
  }

  public logout(refreshToken?: string): Promise<void> {
    return this.request<void>("/api/v1/auth/logout", {
      method: "POST",
      body: refreshToken ? { refreshToken } : {},
    });
  }

  public getMe(): Promise<UserProfile> {
    return this.request<UserProfile>("/api/v1/users/me");
  }

  // --- Maps ---
  public getMapPresets(): Promise<MapPresetsResponse> {
    return this.request<MapPresetsResponse>("/api/v1/maps/presets", { auth: false });
  }

  public async previewMap(mapSize: MapSize, seed: number): Promise<MapSnapshotV25> {
    const raw = await this.request<unknown>(
      `/api/v1/maps/preview?mapSize=${encodeURIComponent(String(mapSize))}&seed=${encodeURIComponent(String(seed))}`,
      { auth: false },
    );
    return MapSnapshotV25Schema.parse(raw);
  }

  // --- Rooms ---
  public listRooms(params?: {
    status?: RoomStatus;
    mapSize?: MapSize;
    pageToken?: string;
    maxPageSize?: number;
  }): Promise<RoomListResponse> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.mapSize) qs.set("mapSize", String(params.mapSize));
    if (params?.pageToken) qs.set("pageToken", params.pageToken);
    if (params?.maxPageSize) qs.set("maxPageSize", String(params.maxPageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.request<RoomListResponse>(`/api/v1/rooms${suffix}`);
  }

  public createRoom(body: CreateRoomBody, idempotencyKey?: string): Promise<RoomDetail> {
    return this.request<RoomDetail>("/api/v1/rooms", {
      method: "POST",
      body,
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
    });
  }

  public getRoom(roomCode: string, signal?: AbortSignal): Promise<RoomDetail> {
    return this.request<RoomDetail>(`/api/v1/rooms/${encodeURIComponent(roomCode)}`, { signal });
  }

  public updateRoomConfig(roomCode: string, body: UpdateRoomConfigBody): Promise<RoomDetail> {
    return this.request<RoomDetail>(`/api/v1/rooms/${encodeURIComponent(roomCode)}/config`, {
      method: "PATCH",
      body,
    });
  }

  public joinRoom(roomCode: string): Promise<RoomDetail> {
    return this.request<RoomDetail>(`/api/v1/rooms/${encodeURIComponent(roomCode)}/join`, {
      method: "POST",
    });
  }

  public leaveRoom(roomCode: string): Promise<LeaveRoomResponse> {
    return this.request<LeaveRoomResponse>(`/api/v1/rooms/${encodeURIComponent(roomCode)}/leave`, {
      method: "POST",
    });
  }

  public startMatch(roomCode: string, idempotencyKey?: string): Promise<StartMatchResponse> {
    return this.request<StartMatchResponse>(`/api/v1/rooms/${encodeURIComponent(roomCode)}/start`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
    });
  }

  // --- Matches ---
  public async getMatchState(matchId: string): Promise<PlayerScopedMatchState> {
    const raw = await this.request<unknown>(`/api/v1/matches/${encodeURIComponent(matchId)}`);
    return PlayerScopedMatchStateSchema.parse(raw);
  }

  public async getMatchMap(matchId: string): Promise<MapSnapshotV25> {
    const cached = this.matchMapCache.get(matchId);
    if (cached) return cached;

    const raw = await this.request<unknown>(`/api/v1/matches/${encodeURIComponent(matchId)}/map`);
    const parsed = MapSnapshotV25Schema.parse(raw);
    this.matchMapCache.set(matchId, parsed);
    return parsed;
  }

  // --- Replay & Match History ---
  public listMatchRounds(
    matchId: string,
    signal?: AbortSignal,
  ): Promise<RoundSummaryListResponse> {
    return this.request<RoundSummaryListResponse>(
      `/api/v1/matches/${encodeURIComponent(matchId)}/rounds`,
      { signal },
    );
  }

  public async getMatchRoundDetail(
    matchId: string,
    roundNumber: number,
    signal?: AbortSignal,
  ): Promise<RoundResolution> {
    const raw = await this.request<unknown>(
      `/api/v1/matches/${encodeURIComponent(matchId)}/rounds/${encodeURIComponent(String(roundNumber))}`,
      { signal },
    );
    return RoundResolutionSchema.parse(raw);
  }

  public getMatchReplay(matchId: string, signal?: AbortSignal): Promise<FullMatchReplay> {
    return this.request<FullMatchReplay>(
      `/api/v1/matches/${encodeURIComponent(matchId)}/replay`,
      { signal },
    );
  }

  public listMyMatches(page = 1, limit = 10): Promise<UserMatchHistoryResponse> {
    const qs = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return this.request<UserMatchHistoryResponse>(`/api/v1/users/me/matches?${qs.toString()}`);
  }

  // --- Moderation ---
  public submitModerationReport(
    matchId: string,
    body: ModerationReportRequest,
    idempotencyKey?: string,
  ): Promise<ModerationReportResponse> {
    return this.request<ModerationReportResponse>(
      `/api/v1/matches/${encodeURIComponent(matchId)}/reports`,
      {
        method: "POST",
        body,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      },
    );
  }
}

export const apiClient = new ApiClient();
