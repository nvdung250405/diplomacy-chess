import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";

describe("Auth integration", () => {
  const apps: FastifyInstance[] = [];

  function createApp(options?: Parameters<typeof buildApp>[0]): FastifyInstance {
    const app = buildApp(options);
    apps.push(app);
    return app;
  }

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) await app.close();
    }
  });

  it("registers, blocks duplicate email, logs in, and checks /users/me", async () => {
    const app = createApp();

    // Missing token on /users/me -> 401
    const unauth = await app.inject({ method: "GET", url: "/api/v1/users/me" });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().code).toBe("ERR_UNAUTHORIZED");

    // Register -> 201
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "DinhBoLinh@Example.com",
        username: "DinhBoLinh",
        password: "strong-password-123",
      },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json();
    expect(regBody.accessToken).toBeTruthy();
    expect(regBody.refreshToken).toBeTruthy();
    expect(regBody.expiresInSeconds).toBeGreaterThan(0);
    expect(regBody.user).toMatchObject({
      email: "dinhbolinh@example.com",
      username: "DinhBoLinh",
      isGuest: false,
    });

    // Duplicate email (case-insensitive) -> 409 ERR_CONFLICT
    const dup = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "dinhbolinh@example.com",
        username: "OtherName",
        password: "strong-password-456",
      },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe("ERR_CONFLICT");

    // Login wrong password -> 401
    const badLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        email: "dinhbolinh@example.com",
        password: "wrong-password",
      },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(badLogin.json().code).toBe("ERR_UNAUTHORIZED");

    // Login correct password -> 200
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: {
        email: "dinhbolinh@example.com",
        password: "strong-password-123",
      },
    });
    expect(login.statusCode).toBe(200);
    const loginBody = login.json();
    expect(loginBody.user.id).toBe(regBody.user.id);

    // /users/me with valid access token -> 200
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/users/me",
      headers: {
        authorization: `Bearer ${loginBody.accessToken}`,
      },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      id: regBody.user.id,
      email: "dinhbolinh@example.com",
      username: "DinhBoLinh",
      isGuest: false,
    });
  });

  it("creates guest session, upgrades keeping user.id, and rejects double upgrade", async () => {
    const app = createApp();

    const guest = await app.inject({
      method: "POST",
      url: "/api/v1/auth/guest",
    });
    expect(guest.statusCode).toBe(201);
    const guestBody = guest.json();
    expect(guestBody.user.isGuest).toBe(true);
    expect(guestBody.user.email).toBeNull();
    expect(guestBody.user.username).toMatch(/^Guest_[0-9A-F]{4}$/);

    // Upgrade guest -> 200 keeping user.id
    const upgrade = await app.inject({
      method: "POST",
      url: "/api/v1/auth/upgrade-guest",
      headers: {
        authorization: `Bearer ${guestBody.accessToken}`,
      },
      payload: {
        email: "hero@daiviet.vn",
        username: "HeroDaiViet",
        password: "secure-password-999",
      },
    });
    expect(upgrade.statusCode).toBe(200);
    const upgradeBody = upgrade.json();
    expect(upgradeBody.user.id).toBe(guestBody.user.id);
    expect(upgradeBody.user.isGuest).toBe(false);
    expect(upgradeBody.user.email).toBe("hero@daiviet.vn");
    expect(upgradeBody.user.username).toBe("HeroDaiViet");

    // Old guest refresh token should be revoked after upgrade
    const oldRefresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: {
        refreshToken: guestBody.refreshToken,
      },
    });
    expect(oldRefresh.statusCode).toBe(401);

    // Double upgrade -> 409 ERR_CONFLICT
    const doubleUpgrade = await app.inject({
      method: "POST",
      url: "/api/v1/auth/upgrade-guest",
      headers: {
        authorization: `Bearer ${upgradeBody.accessToken}`,
      },
      payload: {
        email: "hero2@daiviet.vn",
        username: "HeroDaiViet2",
        password: "secure-password-999",
      },
    });
    expect(doubleUpgrade.statusCode).toBe(409);
    expect(doubleUpgrade.json().code).toBe("ERR_CONFLICT");
  });

  it("rotates refresh tokens and revokes token on logout", async () => {
    const app = createApp();

    const guest = await app.inject({
      method: "POST",
      url: "/api/v1/auth/guest",
      payload: { displayName: "PlayerRot" },
    });
    expect(guest.statusCode).toBe(201);
    const initial = guest.json();

    // Refresh -> 200 new pair
    const refreshed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken: initial.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const rotated = refreshed.json();
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    // Reusing old refresh token -> 401
    const reuse = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken: initial.refreshToken },
    });
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json().code).toBe("ERR_UNAUTHORIZED");

    // Logout -> 204
    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: {
        authorization: `Bearer ${rotated.accessToken}`,
      },
      payload: { refreshToken: rotated.refreshToken },
    });
    expect(logout.statusCode).toBe(204);

    // Refresh after logout -> 401
    const afterLogout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken: rotated.refreshToken },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it("enforces rate limiting with 429 and Retry-After / X-RateLimit-* headers", async () => {
    const app = createApp({
      authRateLimit: { max: 2, windowMs: 60_000 },
    });

    const first = await app.inject({ method: "POST", url: "/api/v1/auth/guest" });
    expect(first.statusCode).toBe(201);
    expect(first.headers["x-ratelimit-limit"]).toBe("2");
    expect(first.headers["x-ratelimit-remaining"]).toBe("1");
    expect(first.headers["x-ratelimit-reset"]).toBeTruthy();

    const second = await app.inject({ method: "POST", url: "/api/v1/auth/guest" });
    expect(second.statusCode).toBe(201);
    expect(second.headers["x-ratelimit-remaining"]).toBe("0");

    const third = await app.inject({ method: "POST", url: "/api/v1/auth/guest" });
    expect(third.statusCode).toBe(429);
    expect(third.json().code).toBe("ERR_RATE_LIMITED");
    expect(Number(third.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(third.headers["x-ratelimit-remaining"]).toBe("0");
  });
});
