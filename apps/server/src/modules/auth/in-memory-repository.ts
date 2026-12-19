import { randomUUID } from "node:crypto";
import { AppError } from "../../shared/errors.js";
import type {
  AuthRepository,
  CreateRefreshTokenInput,
  CreateUserInput,
  RefreshTokenRecord,
  UpgradeGuestUserInput,
  UserRecord,
} from "./types.js";

export class InMemoryAuthRepository implements AuthRepository {
  private readonly users = new Map<string, UserRecord>();
  private readonly refreshTokens = new Map<string, RefreshTokenRecord>();

  public async findUserById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email !== null && user.email.toLowerCase() === normalized) {
        return user;
      }
    }
    return null;
  }

  public async createUser(input: CreateUserInput): Promise<UserRecord> {
    const normalizedEmail = input.email ? input.email.toLowerCase() : null;
    if (normalizedEmail !== null) {
      for (const existing of this.users.values()) {
        if (existing.email !== null && existing.email.toLowerCase() === normalizedEmail) {
          throw new AppError(409, "ERR_CONFLICT", "An account with this email already exists.");
        }
      }
    }

    const record: UserRecord = {
      id: randomUUID(),
      email: normalizedEmail,
      username: input.username,
      passwordHash: input.passwordHash,
      isGuest: input.isGuest,
      createdAt: new Date(),
    };
    this.users.set(record.id, record);
    return record;
  }

  public async upgradeGuestUser(input: UpgradeGuestUserInput): Promise<UserRecord | null> {
    const existing = this.users.get(input.userId);
    if (!existing) return null;

    const normalizedEmail = input.email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.id !== input.userId && user.email !== null && user.email.toLowerCase() === normalizedEmail) {
        throw new AppError(409, "ERR_CONFLICT", "An account with this email already exists.");
      }
    }

    const updated: UserRecord = {
      ...existing,
      email: normalizedEmail,
      username: input.username,
      passwordHash: input.passwordHash,
      isGuest: false,
    };
    this.users.set(updated.id, updated);
    return updated;
  }

  public async createRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord> {
    const record: RefreshTokenRecord = {
      id: randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.refreshTokens.set(record.tokenHash, record);
    return record;
  }

  public async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.refreshTokens.get(tokenHash) ?? null;
  }

  public async revokeRefreshTokenByHash(tokenHash: string, revokedAt: Date): Promise<boolean> {
    const existing = this.refreshTokens.get(tokenHash);
    if (!existing || existing.revokedAt !== null) return false;

    this.refreshTokens.set(tokenHash, {
      ...existing,
      revokedAt,
    });
    return true;
  }

  public async revokeAllUserRefreshTokens(userId: string, revokedAt: Date): Promise<void> {
    for (const [hash, record] of this.refreshTokens.entries()) {
      if (record.userId === userId && record.revokedAt === null) {
        this.refreshTokens.set(hash, {
          ...record,
          revokedAt,
        });
      }
    }
  }
}
