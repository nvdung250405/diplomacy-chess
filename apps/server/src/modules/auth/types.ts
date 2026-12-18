export interface UserRecord {
  readonly id: string;
  readonly email: string | null;
  readonly username: string;
  readonly passwordHash: string | null;
  readonly isGuest: boolean;
  readonly createdAt: Date;
}

export interface RefreshTokenRecord {
  readonly id: string;
  readonly userId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface CreateUserInput {
  readonly email: string | null;
  readonly username: string;
  readonly passwordHash: string | null;
  readonly isGuest: boolean;
}

export interface UpgradeGuestUserInput {
  readonly userId: string;
  readonly email: string;
  readonly username: string;
  readonly passwordHash: string;
}

export interface CreateRefreshTokenInput {
  readonly userId: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export interface AuthRepository {
  findUserById(id: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  createUser(input: CreateUserInput): Promise<UserRecord>;
  upgradeGuestUser(input: UpgradeGuestUserInput): Promise<UserRecord | null>;
  createRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeRefreshTokenByHash(tokenHash: string, revokedAt: Date): Promise<boolean>;
  revokeAllUserRefreshTokens(userId: string, revokedAt: Date): Promise<void>;
}

export interface PublicUserProfile {
  readonly id: string;
  readonly email: string | null;
  readonly username: string;
  readonly isGuest: boolean;
  readonly createdAt: string;
}

export interface AuthResponsePayload {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresInSeconds: number;
  readonly user: PublicUserProfile;
}

export interface AuthenticatedUser {
  readonly userId: string;
  readonly isGuest: boolean;
}
