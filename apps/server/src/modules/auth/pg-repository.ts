import { and, eq, isNull } from "drizzle-orm";
import { AppError, isPgUniqueViolation } from "../../shared/errors.js";
import type { AppDatabase } from "../persistence-replay/db.js";
import { refreshTokens, users } from "../persistence-replay/schema.js";
import type {
  AuthRepository,
  CreateRefreshTokenInput,
  CreateUserInput,
  RefreshTokenRecord,
  UpgradeGuestUserInput,
  UserRecord,
} from "./types.js";

export class PgAuthRepository implements AuthRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  public async findUserById(id: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ?? null;
  }

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    return row ?? null;
  }

  public async createUser(input: CreateUserInput): Promise<UserRecord> {
    try {
      const [row] = await this.db
        .insert(users)
        .values({
          email: input.email ? input.email.toLowerCase() : null,
          username: input.username,
          passwordHash: input.passwordHash,
          isGuest: input.isGuest,
        })
        .returning();
      if (!row) {
        throw new Error("Failed to insert user record.");
      }
      return row;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new AppError(409, "ERR_CONFLICT", "An account with this email already exists.");
      }
      throw error;
    }
  }

  public async upgradeGuestUser(input: UpgradeGuestUserInput): Promise<UserRecord | null> {
    try {
      const [row] = await this.db
        .update(users)
        .set({
          email: input.email.toLowerCase(),
          username: input.username,
          passwordHash: input.passwordHash,
          isGuest: false,
        })
        .where(eq(users.id, input.userId))
        .returning();
      return row ?? null;
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new AppError(409, "ERR_CONFLICT", "An account with this email already exists.");
      }
      throw error;
    }
  }

  public async createRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord> {
    const [row] = await this.db
      .insert(refreshTokens)
      .values({
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      })
      .returning();
    if (!row) {
      throw new Error("Failed to insert refresh token record.");
    }
    return row;
  }

  public async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  public async revokeRefreshTokenByHash(tokenHash: string, revokedAt: Date): Promise<boolean> {
    const updated = await this.db
      .update(refreshTokens)
      .set({ revokedAt })
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });
    return updated.length > 0;
  }

  public async revokeAllUserRefreshTokens(userId: string, revokedAt: Date): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }
}
