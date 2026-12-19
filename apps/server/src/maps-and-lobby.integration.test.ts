import { randomUUID } from "node:crypto";
import { MapSnapshotV25Schema } from "@diplomacy-chess/game-core";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

async function createGuestUser(app: FastifyInstance, displayName: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/guest",
    payload: { displayName },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as {
    accessToken: string;
    user: { id: string; username: string; isGuest: boolean };
  };
}

describe("Maps & Lobby REST integration", () => {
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

  it("returns 3 map sizes and 4 presets on GET /api/v1/maps/presets", async () => {
    const app = createApp();
    const res = await app.inject({ method: "GET", url: "/api/v1/maps/presets" });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mapSizes.map((m: { mapSize: number }) => m.mapSize)).toEqual([5, 7, 12]);
    expect(body.presets.map((p: { id: string }) => p.id)).toEqual([
      "STANDARD",
      "BLITZ",
      "GRAND_12",
      "CLASSIC",
    ]);
  });

  it("returns validated MapSnapshotV25 with immutable cache header on GET /api/v1/maps/preview", async () => {
    const app = createApp();

    const ok = await app.inject({
      method: "GET",
      url: "/api/v1/maps/preview?mapSize=5&seed=101",
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(String(ok.headers.vary ?? "")).toContain("Origin");
    expect(() => MapSnapshotV25Schema.parse(ok.json())).not.toThrow();

    const bad = await app.inject({
      method: "GET",
      url: "/api/v1/maps/preview?mapSize=9&seed=101",
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("ERR_VALIDATION");
  });

  it("supports Idempotency-Key and warningLowPlayers on POST /api/v1/rooms", async () => {
    const app = createApp();
    const host = await createGuestUser(app, "HostOne");
    const idempotencyKey = randomUUID();

    const create1 = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": idempotencyKey,
      },
      payload: {
        preset: "STANDARD",
        seed: 1473,
        isPublic: true,
      },
    });
    expect(create1.statusCode).toBe(201);
    const body1 = create1.json();
    expect(body1.warningLowPlayers).toBe(true);
    expect(body1.members).toHaveLength(1);
    expect(body1.mapSeed).toBe(1473);

    const create2 = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": idempotencyKey,
      },
      payload: {
        preset: "STANDARD",
        seed: 1473,
        isPublic: true,
      },
    });
    expect(create2.statusCode).toBe(201);
    expect(create2.json().roomCode).toBe(body1.roomCode);

    // Invalid UUID header -> 400
    const badKey = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": "not-a-uuid",
      },
      payload: {},
    });
    expect(badKey.statusCode).toBe(400);
    expect(badKey.json().code).toBe("ERR_VALIDATION");
  });

  it("paginates public rooms with cursor pagination and hides private rooms", async () => {
    let clockMs = Date.parse("2026-12-18T10:00:00.000Z");
    const app = createApp({
      now: () => {
        clockMs += 1000;
        return clockMs;
      },
    });
    const host = await createGuestUser(app, "Paginator");

    const publicCodes: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/rooms",
        headers: { authorization: `Bearer ${host.accessToken}` },
        payload: { preset: "BLITZ", isPublic: true },
      });
      expect(res.statusCode).toBe(201);
      publicCodes.push(res.json().roomCode as string);
    }

    // Create 1 private room that must NOT appear in list
    const priv = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "BLITZ", isPublic: false },
    });
    const privateCode = priv.json().roomCode as string;

    const seen: string[] = [];
    let pageToken: string | null = null;
    let pages = 0;

    do {
      const url = pageToken
        ? `/api/v1/rooms?maxPageSize=2&pageToken=${encodeURIComponent(pageToken)}`
        : "/api/v1/rooms?maxPageSize=2";
      const page = await app.inject({
        method: "GET",
        url,
        headers: { authorization: `Bearer ${host.accessToken}` },
      });
      expect(page.statusCode).toBe(200);
      const body = page.json() as {
        items: Array<{ roomCode: string }>;
        nextPageToken: string | null;
      };
      for (const item of body.items) {
        seen.push(item.roomCode);
      }
      pageToken = body.nextPageToken;
      pages += 1;
    } while (pageToken !== null);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect(seen).not.toContain(privateCode);
    expect(seen.sort()).toEqual(publicCodes.sort());
  });

  it("supports partial PATCH /config, enforces host-only, and rejects invalid cross-field config", async () => {
    const app = createApp();
    const host = await createGuestUser(app, "RoomHost");
    const guest = await createGuestUser(app, "RoomGuest");

    const create = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "STANDARD" },
    });
    const initial = create.json();
    const roomCode = initial.roomCode as string;

    // Partial patch updating ONLY anonymous
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/v1/rooms/${roomCode}/config`,
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { config: { anonymous: false } },
    });
    expect(patch.statusCode).toBe(200);
    const patched = patch.json();
    expect(patched.config.anonymous).toBe(false);
    expect(patched.config).toEqual({
      ...initial.config,
      anonymous: false,
    });

    // Non-host patch -> 403 ERR_NOT_HOST
    const forbidden = await app.inject({
      method: "PATCH",
      url: `/api/v1/rooms/${roomCode}/config`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
      payload: { config: { publicChatEnabled: false } },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().code).toBe("ERR_NOT_HOST");

    // Invalid cross-field config (CUSTOM without customWinThreshold) -> 400 ERR_INVALID_CONFIG
    const invalid = await app.inject({
      method: "PATCH",
      url: `/api/v1/rooms/${roomCode}/config`,
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { config: { winCondition: "CUSTOM", customWinThreshold: null } },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe("ERR_INVALID_CONFIG");
  });

  it("handles room capacity, host transfer on leave, and closing when last member leaves", async () => {
    const app = createApp();
    const users = [];
    for (let i = 0; i < 6; i += 1) {
      users.push(await createGuestUser(app, `Player_${i}`));
    }

    const host = users[0]!;
    const create = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "BLITZ" }, // mapSize = 5
    });
    const roomCode = create.json().roomCode as string;

    // 4 more players join -> room full (5/5)
    for (let i = 1; i <= 4; i += 1) {
      const join = await app.inject({
        method: "POST",
        url: `/api/v1/rooms/${roomCode}/join`,
        headers: { authorization: `Bearer ${users[i]!.accessToken}` },
      });
      expect(join.statusCode).toBe(200);
    }

    // 6th player -> 409 ERR_ROOM_FULL
    const overflow = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${users[5]!.accessToken}` },
    });
    expect(overflow.statusCode).toBe(409);
    expect(overflow.json().code).toBe("ERR_ROOM_FULL");

    // Host leaves -> transfers host to user 1
    const hostLeave = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/leave`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(hostLeave.statusCode).toBe(200);
    expect(hostLeave.json()).toEqual({ left: true, roomClosed: false });

    const afterHostLeave = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${roomCode}`,
      headers: { authorization: `Bearer ${users[1]!.accessToken}` },
    });
    expect(afterHostLeave.json().hostUserId).toBe(users[1]!.user.id);

    // Remaining players leave -> last one closes the room
    for (let i = 1; i <= 3; i += 1) {
      const l = await app.inject({
        method: "POST",
        url: `/api/v1/rooms/${roomCode}/leave`,
        headers: { authorization: `Bearer ${users[i]!.accessToken}` },
      });
      expect(l.json()).toEqual({ left: true, roomClosed: false });
    }
    const lastLeave = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/leave`,
      headers: { authorization: `Bearer ${users[4]!.accessToken}` },
    });
    expect(lastLeave.json()).toEqual({ left: true, roomClosed: true });

    const closedRoom = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${roomCode}`,
      headers: { authorization: `Bearer ${users[4]!.accessToken}` },
    });
    expect(closedRoom.json().status).toBe("CLOSED");
  });

  it("validates minimum 2 players to start, supports Idempotency-Key, and locks room after start", async () => {
    const app = createApp();
    const host = await createGuestUser(app, "StartHost");
    const guest = await createGuestUser(app, "StartGuest");

    const create = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "BLITZ", seed: 101 },
    });
    const roomCode = create.json().roomCode as string;

    // Only 1 member -> 400
    const tooFew = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/start`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(tooFew.statusCode).toBe(400);
    expect(tooFew.json().code).toBe("ERR_VALIDATION");

    // Second player joins
    await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });

    const startKey = randomUUID();
    const start1 = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/start`,
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": startKey,
      },
    });
    expect(start1.statusCode).toBe(201);
    const startBody = start1.json();
    expect(startBody.roomCode).toBe(roomCode);
    expect(startBody.matchId).toBeTruthy();

    // Idempotent retry returns same matchId
    const start2 = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/start`,
      headers: {
        authorization: `Bearer ${host.accessToken}`,
        "idempotency-key": startKey,
      },
    });
    expect(start2.statusCode).toBe(201);
    expect(start2.json().matchId).toBe(startBody.matchId);

    // Room is now IN_GAME: block PATCH /config and POST /join
    const patchAfter = await app.inject({
      method: "PATCH",
      url: `/api/v1/rooms/${roomCode}/config`,
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { config: { anonymous: false } },
    });
    expect(patchAfter.statusCode).toBe(409);
    expect(patchAfter.json().code).toBe("ERR_ROOM_NOT_OPEN");

    const third = await createGuestUser(app, "LatePlayer");
    const joinAfter = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${third.accessToken}` },
    });
    expect(joinAfter.statusCode).toBe(409);
    expect(joinAfter.json().code).toBe("ERR_ROOM_NOT_OPEN");
  });
});
