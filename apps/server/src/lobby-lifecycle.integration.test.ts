import type { FastifyInstance } from "fastify";
import { io as createSocketClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForConnect(socket: Socket, timeoutMs = 4000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for connect")), timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for socket event '${event}'`)),
      timeoutMs,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function createGuest(app: FastifyInstance, displayName: string): Promise<{
  userId: string;
  accessToken: string;
}> {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/guest",
    payload: { displayName },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json() as { accessToken: string; user: { id: string } };
  return { userId: body.user.id, accessToken: body.accessToken };
}

describe("Lobby OPEN room lifecycle & auto-cleanup", () => {
  const apps: FastifyInstance[] = [];
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const sock of sockets) sock.disconnect();
    sockets.length = 0;
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) await app.close();
    }
  });

  it("auto-closes previous OPEN room when the same user creates a new room", async () => {
    const app = buildApp({ attachSocket: false });
    apps.push(app);

    const userA = await createGuest(app, "HostA");

    const r1Res = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    expect(r1Res.statusCode).toBe(201);
    const room1Code = r1Res.json().roomCode as string;

    const r2Res = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { preset: "STANDARD", isPublic: true },
    });
    expect(r2Res.statusCode).toBe(201);
    const room2Code = r2Res.json().roomCode as string;

    const room1Detail = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${room1Code}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(room1Detail.statusCode).toBe(200);
    expect(room1Detail.json().status).toBe("CLOSED");

    const openList = await app.inject({
      method: "GET",
      url: "/api/v1/rooms?status=OPEN",
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(openList.statusCode).toBe(200);
    const codes = (openList.json().items as Array<{ roomCode: string }>).map((r) => r.roomCode);
    expect(codes).toEqual([room2Code]);
  });

  it("closes solo OPEN room after disconnect grace period expires", async () => {
    const app = buildApp({ lobbyDisconnectGraceMs: 80 });
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const host = await createGuest(app, "SoloHost");
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    const roomCode = createRes.json().roomCode as string;

    const sock = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: host.accessToken },
    });
    sockets.push(sock);
    await waitForConnect(sock);
    const joinedP = waitForEvent(sock, "room:state");
    sock.emit("room:join", { roomCode });
    await joinedP;

    sock.disconnect();
    // Still OPEN right before grace period elapses
    const midRes = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${roomCode}`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(midRes.statusCode).toBe(200);
    expect(midRes.json().status).toBe("OPEN");

    await sleep(160);
    const afterRes = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${roomCode}`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(afterRes.statusCode).toBe(200);
    expect(afterRes.json().status).toBe("CLOSED");
    expect(afterRes.json().members).toHaveLength(0);
  });

  it("transfers host to the 2nd player when host stays offline past grace period", async () => {
    const app = buildApp({ lobbyDisconnectGraceMs: 80 });
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const host = await createGuest(app, "LeavingHost");
    const guest = await createGuest(app, "StayingGuest");

    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    const roomCode = createRes.json().roomCode as string;

    await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${guest.accessToken}` },
    });

    const hostSock = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: host.accessToken },
    });
    const guestSock = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: guest.accessToken },
    });
    sockets.push(hostSock, guestSock);
    await Promise.all([waitForConnect(hostSock), waitForConnect(guestSock)]);

    const hostJoined = waitForEvent(hostSock, "room:state");
    hostSock.emit("room:join", { roomCode });
    await hostJoined;
    const guestJoined = waitForEvent(guestSock, "room:state");
    guestSock.emit("room:join", { roomCode });
    await guestJoined;

    const hostTransferredP = waitForEvent<{
      hostUserId: string;
      status: string;
      members: Array<{ userId: string }>;
    }>(guestSock, "room:state");
    hostSock.disconnect();

    const updatedState = await hostTransferredP;
    expect(updatedState.status).toBe("OPEN");
    expect(updatedState.hostUserId).toBe(guest.userId);
    expect(updatedState.members.map((m) => m.userId)).toEqual([guest.userId]);
  });

  it("cancels disconnect timer and keeps room OPEN when host reconnects within grace period", async () => {
    const app = buildApp({ lobbyDisconnectGraceMs: 120 });
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const host = await createGuest(app, "RefreshHost");
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    const roomCode = createRes.json().roomCode as string;

    const sock1 = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: host.accessToken },
    });
    sockets.push(sock1);
    await waitForConnect(sock1);
    const j1 = waitForEvent(sock1, "room:state");
    sock1.emit("room:join", { roomCode });
    await j1;

    sock1.disconnect();
    await sleep(40);

    const sock2 = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: host.accessToken },
    });
    sockets.push(sock2);
    await waitForConnect(sock2);
    const j2 = waitForEvent(sock2, "room:state");
    sock2.emit("room:join", { roomCode });
    await j2;

    await sleep(160);
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${roomCode}`,
      headers: { authorization: `Bearer ${host.accessToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("OPEN");
    expect(res.json().hostUserId).toBe(host.userId);
  });

  it("sweepStaleOpenRooms closes inactive OPEN rooms past 20m TTL without touching active or IN_GAME rooms", async () => {
    let fakeNow = Date.parse("2026-12-23T08:00:00.000Z");
    const app = buildApp({
      attachSocket: false,
      now: () => fakeNow,
      lobbySweepIntervalMs: 0,
    });
    apps.push(app);

    const hostStale = await createGuest(app, "StaleHost");
    const hostGame = await createGuest(app, "GameHost");
    const guestGame = await createGuest(app, "GameGuest");

    const staleRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${hostStale.accessToken}` },
      payload: { preset: "STANDARD", isPublic: true },
    });
    const staleCode = staleRes.json().roomCode as string;

    const gameRoomRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${hostGame.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    const gameCode = gameRoomRes.json().roomCode as string;
    await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${gameCode}/join`,
      headers: { authorization: `Bearer ${guestGame.accessToken}` },
    });
    const startRes = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${gameCode}/start`,
      headers: { authorization: `Bearer ${hostGame.accessToken}` },
    });
    expect(startRes.statusCode).toBe(201);

    // Advance 10m: create another active OPEN room -> neither closed
    fakeNow += 10 * 60_000;
    const hostFresh = await createGuest(app, "FreshHost");
    const freshRes = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${hostFresh.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    const freshCode = freshRes.json().roomCode as string;

    expect(await app.lobbyService.sweepStaleOpenRooms()).toBe(0);

    // Advance +11m (stale = 21m old, fresh = 11m old, game = IN_GAME)
    fakeNow += 11 * 60_000;
    const closedCount = await app.lobbyService.sweepStaleOpenRooms();
    expect(closedCount).toBe(1);

    expect((await app.lobbyService.getRoom(staleCode)).status).toBe("CLOSED");
    expect((await app.lobbyService.getRoom(freshCode)).status).toBe("OPEN");
    expect((await app.lobbyService.getRoom(gameCode)).status).toBe("IN_GAME");
  });

  it("keeps user in their previous OPEN room when joining a full room fails with 409 ERR_ROOM_FULL", async () => {
    const app = buildApp({ attachSocket: false });
    apps.push(app);

    const userA = await createGuest(app, "SafeUserA");
    const r1Res = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    expect(r1Res.statusCode).toBe(201);
    const room1Code = r1Res.json().roomCode as string;

    // Create Room 2 (mapSize = 5) and fill all 5 slots with other users
    const host2 = await createGuest(app, "FullHost");
    const r2Res = await app.inject({
      method: "POST",
      url: "/api/v1/rooms",
      headers: { authorization: `Bearer ${host2.accessToken}` },
      payload: { preset: "BLITZ", isPublic: true },
    });
    expect(r2Res.statusCode).toBe(201);
    const room2Code = r2Res.json().roomCode as string;

    for (let i = 1; i <= 4; i += 1) {
      const filler = await createGuest(app, `Filler${i}`);
      const joinFillerRes = await app.inject({
        method: "POST",
        url: `/api/v1/rooms/${room2Code}/join`,
        headers: { authorization: `Bearer ${filler.accessToken}` },
      });
      expect(joinFillerRes.statusCode).toBe(200);
    }

    // User A attempts to join full Room 2 -> 409 ERR_ROOM_FULL, Room 1 remains OPEN with User A as host
    const failedJoinRes = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${room2Code}/join`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(failedJoinRes.statusCode).toBe(409);
    expect(failedJoinRes.json().code).toBe("ERR_ROOM_FULL");

    const room1After = await app.inject({
      method: "GET",
      url: `/api/v1/rooms/${room1Code}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(room1After.statusCode).toBe(200);
    expect(room1After.json().status).toBe("OPEN");
    expect(room1After.json().hostUserId).toBe(userA.userId);
    expect((room1After.json().members as Array<{ userId: string }>).map((m) => m.userId)).toEqual([
      userA.userId,
    ]);
  });
});
