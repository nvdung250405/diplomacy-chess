import { randomBytes } from "node:crypto";
import { AppError } from "../../shared/errors.js";
import { hashPassword, hashToken, verifyPassword } from "./password.js";
import type { TokenService } from "./tokens.js";
import type {
  AuthRepository,
  AuthResponsePayload,
  AuthenticatedUser,
  PublicUserProfile,
  UserRecord,
} from "./types.js";

function toPublicUserProfile(user: UserRecord): PublicUserProfile {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    isGuest: user.isGuest,
    createdAt: user.createdAt.toISOString(),
  };
}

export class AuthService {
  private readonly repo: AuthRepository;
  private readonly tokens: TokenService;
  private readonly now: () => number;

  constructor(repo: AuthRepository, tokens: TokenService, now: () => number = () => Date.now()) {
    this.repo = repo;
    this.tokens = tokens;
    this.now = now;
  }

  private async issueAndPersistTokens(user: UserRecord): Promise<AuthResponsePayload> {
    const pair = await this.tokens.issueTokenPair({
      userId: user.id,
      isGuest: user.isGuest,
    });

    await this.repo.createRefreshToken({
      userId: user.id,
      tokenHash: hashToken(pair.refreshToken),
      expiresAt: pair.refreshExpiresAt,
    });

    return {
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      expiresInSeconds: pair.expiresInSeconds,
      user: toPublicUserProfile(user),
    };
  }

  public async register(input: {
    readonly email: string;
    readonly username: string;
    readonly password: string;
  }): Promise<AuthResponsePayload> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await this.repo.findUserByEmail(normalizedEmail);
    if (existing) {
      throw new AppError(409, "ERR_CONFLICT", "An account with this email already exists.");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repo.createUser({
      email: normalizedEmail,
      username: input.username.trim(),
      passwordHash,
      isGuest: false,
    });

    return this.issueAndPersistTokens(user);
  }

  public async login(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<AuthResponsePayload> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await this.repo.findUserByEmail(normalizedEmail);
    if (!user || user.isGuest) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "Invalid email or password.");
    }

    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "Invalid email or password.");
    }

    return this.issueAndPersistTokens(user);
  }

  public async createGuest(input?: { readonly displayName?: string }): Promise<AuthResponsePayload> {
    const displayName =
      input?.displayName?.trim() || `Guest_${randomBytes(2).toString("hex").toUpperCase()}`;

    const user = await this.repo.createUser({
      email: null,
      username: displayName,
      passwordHash: null,
      isGuest: true,
    });

    return this.issueAndPersistTokens(user);
  }

  public async upgradeGuest(
    userId: string,
    input: {
      readonly email: string;
      readonly username: string;
      readonly password: string;
    },
  ): Promise<AuthResponsePayload> {
    const user = await this.repo.findUserById(userId);
    if (!user) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "User session not found.");
    }

    if (!user.isGuest) {
      throw new AppError(409, "ERR_CONFLICT", "Account is already a registered user.");
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const existingWithEmail = await this.repo.findUserByEmail(normalizedEmail);
    if (existingWithEmail && existingWithEmail.id !== user.id) {
      throw new AppError(409, "ERR_CONFLICT", "An account with this email already exists.");
    }

    const passwordHash = await hashPassword(input.password);
    const updated = await this.repo.upgradeGuestUser({
      userId: user.id,
      email: normalizedEmail,
      username: input.username.trim(),
      passwordHash,
    });
    if (!updated) {
      throw new AppError(404, "ERR_NOT_FOUND", "User not found.");
    }

    await this.repo.revokeAllUserRefreshTokens(user.id, new Date(this.now()));
    return this.issueAndPersistTokens(updated);
  }

  public async refresh(refreshToken: string): Promise<AuthResponsePayload> {
    const payload = await this.tokens.verifyRefreshToken(refreshToken);
    const tokenHash = hashToken(refreshToken);
    const stored = await this.repo.findRefreshTokenByHash(tokenHash);

    const nowDate = new Date(this.now());
    if (!stored || stored.revokedAt !== null || stored.expiresAt.getTime() <= nowDate.getTime()) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "Refresh token has been revoked or expired.");
    }

    if (stored.userId !== payload.userId) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "Refresh token subject mismatch.");
    }

    const revoked = await this.repo.revokeRefreshTokenByHash(tokenHash, nowDate);
    if (!revoked) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "Refresh token has already been used.");
    }

    const user = await this.repo.findUserById(stored.userId);
    if (!user) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "User no longer exists.");
    }

    return this.issueAndPersistTokens(user);
  }

  public async logout(userId: string, refreshToken?: string): Promise<void> {
    const nowDate = new Date(this.now());
    if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      const stored = await this.repo.findRefreshTokenByHash(tokenHash);
      if (stored && stored.userId === userId) {
        await this.repo.revokeRefreshTokenByHash(tokenHash, nowDate);
      }
      return;
    }

    await this.repo.revokeAllUserRefreshTokens(userId, nowDate);
  }

  public async getCurrentUser(userId: string): Promise<PublicUserProfile> {
    const user = await this.repo.findUserById(userId);
    if (!user) {
      throw new AppError(401, "ERR_UNAUTHORIZED", "User not found.");
    }
    return toPublicUserProfile(user);
  }

  public async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
    return this.tokens.verifyAccessToken(token);
  }
}
