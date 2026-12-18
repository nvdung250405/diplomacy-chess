import { io as createSocketClient, type Socket } from "socket.io-client";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 4000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event '${event}'`));
    }, timeoutMs);

    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function waitForConnectError(socket: Socket, timeoutMs = 4000): Promise<Error> {
  return new Promise<Error>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for connect_error"));
    }, timeoutMs);

    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      resolve(err);
    });
  });
}

function waitForConnect(socket: Socket, timeoutMs = 4000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for socket connect"));
    }, timeoutMs);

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

describe("Lobby Socket.IO integration", () => {
  const apps: FastifyInstance[] = [];
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const sock of sockets) {
      sock.disconnect();
    }
    sockets.length = 0;

    while (apps.length > 0) {
      const app = apps.pop();
      if (app) await app.close();
    }
  });

  it("rejects unauthenticated socket connections with ERR_UNAUTHORIZED", async () => {
    const app = buildApp();
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const missingToken = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
    });
    sockets.push(missingToken);
    const err1 = await waitForConnectError(missingToken);
    expect(err1.message).toBe("ERR_UNAUTHORIZED");

    const invalidToken = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: "invalid.jwt.token" },
    });
    sockets.push(invalidToken);
    const err2 = await waitForConnectError(invalidToken);
    expect(err2.message).toBe("ERR_UNAUTHORIZED");
  });

  it("broadcasts room:state, room:config:updated, and room:started to room members", async () => {
    const app = buildApp();
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const hostAuth = (
      await app.inject({
        method: "POST",
        url: "/api/v1/auth/guest",
        payload: { displayName: "SocketHost" },
      })
    ).json();
    const guestAuth = (
      await app.inject({
        method: "POST",
        url: "/api/v1/auth/guest",
        payload: { displayName: "SocketGuest" },
      })
    ).json();

    const createdRoom = (
      await app.inject({
        method: "POST",
        url: "/api/v1/rooms",
        headers: { authorization: `Bearer ${hostAuth.accessToken}` },
        payload: { preset: "BLITZ", seed: 101 },
      })
    ).json();
    const roomCode = createdRoom.roomCode as string;

    await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${guestAuth.accessToken}` },
    });

    const hostSocket = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: hostAuth.accessToken },
    });
    const guestSocket = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: guestAuth.accessToken },
    });
    sockets.push(hostSocket, guestSocket);

    await Promise.all([waitForConnect(hostSocket), waitForConnect(guestSocket)]);

    const hostStatePromise = waitForEvent<{ roomCode: string; members: unknown[] }>(
      hostSocket,
      "room:state",
    );
    hostSocket.emit("room:join", { roomCode });
    const hostState = await hostStatePromise;
    expect(hostState.roomCode).toBe(roomCode);
    expect(hostState.members).toHaveLength(2);

    const guestStatePromise = waitForEvent<{ roomCode: string; members: unknown[] }>(
      guestSocket,
      "room:state",
    );
    guestSocket.emit("room:join", { roomCode });
    const guestState = await guestStatePromise;
    expect(guestState.roomCode).toBe(roomCode);

    // Host patches config -> both receive room:config:updated
    const hostCfgPromise = waitForEvent<{ roomCode: string; config: { anonymous: boolean } }>(
      hostSocket,
      "room:config:updated",
    );
    const guestCfgPromise = waitForEvent<{ roomCode: string; config: { anonymous: boolean } }>(
      guestSocket,
      "room:config:updated",
    );

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/rooms/${roomCode}/config`,
      headers: { authorization: `Bearer ${hostAuth.accessToken}` },
      payload: { config: { anonymous: false } },
    });
    expect(patchRes.statusCode).toBe(200);

    const [hostCfg, guestCfg] = await Promise.all([hostCfgPromise, guestCfgPromise]);
    expect(hostCfg.roomCode).toBe(roomCode);
    expect(hostCfg.config.anonymous).toBe(false);
    expect(guestCfg.config.anonymous).toBe(false);

    // Host starts match -> both receive room:started with exact matchId
    const hostStartedPromise = waitForEvent<{ roomCode: string; matchId: string }>(
      hostSocket,
      "room:started",
    );
    const guestStartedPromise = waitForEvent<{ roomCode: string; matchId: string }>(
      guestSocket,
      "room:started",
    );

    const startRes = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/start`,
      headers: { authorization: `Bearer ${hostAuth.accessToken}` },
    });
    expect(startRes.statusCode).toBe(201);
    const startBody = startRes.json() as { matchId: string; roomCode: string };

    const [hostStarted, guestStarted] = await Promise.all([
      hostStartedPromise,
      guestStartedPromise,
    ]);
    expect(hostStarted).toEqual({ roomCode, matchId: startBody.matchId });
    expect(guestStarted).toEqual({ roomCode, matchId: startBody.matchId });
  });
});
