import {
  WARLORD_MAP,
  type ChatChannelSummary,
  type PlayerScopedMatchState,
  type WarlordId,
} from "@diplomacy-chess/game-core";
import type { FastifyInstance } from "fastify";
import { io as createSocketClient, type Socket } from "socket.io-client";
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

function expectNoEvent(socket: Socket, event: string, waitMs = 250): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const handler = (payload: unknown) => {
      clearTimeout(timer);
      reject(new Error(`Expected NOT to receive '${event}', but got: ${JSON.stringify(payload)}`));
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, waitMs);
    socket.once(event, handler);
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

async function createGuest(app: FastifyInstance, displayName: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/guest",
    payload: { displayName },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as {
    accessToken: string;
    user: { id: string; username: string };
  };
}

async function setupMatch(
  app: FastifyInstance,
  address: string,
  playerNames: string[],
  configPatch: Record<string, unknown>,
) {
  const users = [];
  for (const name of playerNames) {
    users.push(await createGuest(app, name));
  }
  const host = users[0]!;
  const createRoomRes = await app.inject({
    method: "POST",
    url: "/api/v1/rooms",
    headers: { authorization: `Bearer ${host.accessToken}` },
    payload: {
      preset: "BLITZ",
      seed: 101,
      config: configPatch,
    },
  });
  expect(createRoomRes.statusCode).toBe(201);
  const roomCode = createRoomRes.json().roomCode as string;

  for (const user of users.slice(1)) {
    const joinRes = await app.inject({
      method: "POST",
      url: `/api/v1/rooms/${roomCode}/join`,
      headers: { authorization: `Bearer ${user.accessToken}` },
    });
    expect(joinRes.statusCode).toBe(200);
  }

  const startRes = await app.inject({
    method: "POST",
    url: `/api/v1/rooms/${roomCode}/start`,
    headers: { authorization: `Bearer ${host.accessToken}` },
  });
  expect(startRes.statusCode).toBe(201);
  const matchId = startRes.json().matchId as string;

  const connectedSockets: Socket[] = [];
  const states: PlayerScopedMatchState[] = [];
  for (const user of users) {
    const sock = createSocketClient(address, {
      transports: ["websocket"],
      reconnection: false,
      auth: { token: user.accessToken },
    });
    connectedSockets.push(sock);
    await waitForConnect(sock);
    const stateP = waitForEvent<PlayerScopedMatchState>(sock, "match:state");
    sock.emit("match:sync", { matchId });
    states.push(await stateP);
  }

  return { matchId, users, sockets: connectedSockets, states };
}

describe("Diplomacy Chat Socket.IO integration", () => {
  const apps: FastifyInstance[] = [];
  const allSockets: Socket[] = [];

  afterEach(async () => {
    for (const sock of allSockets) {
      sock.disconnect();
    }
    allSockets.length = 0;

    while (apps.length > 0) {
      const app = apps.pop();
      if (app) await app.close();
    }
  });

  it("handles anonymous public chat, private 1-1/3-way uniqueness, Fog of Information, and spectator isolation", async () => {
    const app = buildApp();
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const { matchId, sockets, states } = await setupMatch(
      app,
      address,
      ["RealAlice", "RealBob", "RealCarol"],
      {
        anonymous: true,
        publicChatEnabled: true,
        privateChatMode: "GROUP_2_3",
        spectatorChatWithAlive: false,
      },
    );
    allSockets.push(...sockets);

    const [aliceSock, bobSock, carolSock] = sockets as [Socket, Socket, Socket];
    const [aliceState, bobState, carolState] = states as [
      PlayerScopedMatchState,
      PlayerScopedMatchState,
      PlayerScopedMatchState,
    ];

    const aliceWarlord = aliceState.myWarlordId as WarlordId;
    const bobWarlord = bobState.myWarlordId as WarlordId;
    const carolWarlord = carolState.myWarlordId as WarlordId;

    // match:sync must populate chatChannels (PUBLIC only for alive players before private channels exist)
    expect(aliceState.chatChannels.map((c) => c.channelType)).toEqual(["PUBLIC"]);

    // 1. Public chat is anonymous while ACTIVE and broadcasts to all alive players
    const pubMsgP = waitForEvent<{
      channelId: string;
      senderWarlordId: WarlordId;
      senderDisplayName: string;
      content: string;
      mentionedProvinceIds: string[];
    }>(bobSock, "chat:public:message");
    const validProvinceId = aliceState.units[0]!.provinceId;
    aliceSock.emit("chat:public:send", {
      matchId,
      content: "Chào toàn quân!",
      mentionedProvinceIds: [validProvinceId, "invalid-province-id"],
    });
    const pubMsg = await pubMsgP;
    expect(pubMsg.senderWarlordId).toBe(aliceWarlord);
    expect(pubMsg.senderDisplayName).toBe(WARLORD_MAP[aliceWarlord].name);
    expect(pubMsg.senderDisplayName).not.toBe("RealAlice");
    expect(pubMsg.content).toBe("Chào toàn quân!");
    expect(pubMsg.mentionedProvinceIds).toEqual([validProvinceId]);

    // 2. Private 3-player group: creating same combo twice in different order returns SAME channelId
    const ch3FirstAliceP = waitForEvent<ChatChannelSummary>(aliceSock, "chat:private:channel");
    const ch3FirstBobP = waitForEvent<ChatChannelSummary>(bobSock, "chat:private:channel");
    const ch3FirstCarolP = waitForEvent<ChatChannelSummary>(carolSock, "chat:private:channel");
    aliceSock.emit("chat:private:create", {
      matchId,
      memberWarlordIds: [carolWarlord, bobWarlord],
    });
    const [ch3First] = await Promise.all([ch3FirstAliceP, ch3FirstBobP, ch3FirstCarolP]);
    expect(ch3First.channelType).toBe("PRIVATE");
    expect(ch3First.memberWarlordIds).toHaveLength(3);

    const ch3SecondAliceP = waitForEvent<ChatChannelSummary>(aliceSock, "chat:private:channel");
    const ch3SecondBobP = waitForEvent<ChatChannelSummary>(bobSock, "chat:private:channel");
    const ch3SecondCarolP = waitForEvent<ChatChannelSummary>(carolSock, "chat:private:channel");
    bobSock.emit("chat:private:create", {
      matchId,
      memberWarlordIds: [aliceWarlord, carolWarlord],
    });
    const [ch3SecondAlice, ch3SecondBob] = await Promise.all([
      ch3SecondAliceP,
      ch3SecondBobP,
      ch3SecondCarolP,
    ]);
    expect(ch3SecondBob.channelId).toBe(ch3First.channelId);
    expect(ch3SecondAlice.channelId).toBe(ch3First.channelId);

    // 3. Private 1-1 channel between Alice & Bob; Carol MUST NOT receive messages or access history
    const ch12P = waitForEvent<ChatChannelSummary>(aliceSock, "chat:private:channel");
    aliceSock.emit("chat:private:create", {
      matchId,
      memberWarlordIds: [bobWarlord],
    });
    const ch12 = await ch12P;
    expect(ch12.memberWarlordIds).toHaveLength(2);

    const bobPrivP = waitForEvent<{ channelId: string; content: string }>(
      bobSock,
      "chat:private:message",
    );
    const carolNoLeakP = expectNoEvent(carolSock, "chat:private:message");
    aliceSock.emit("chat:private:send", {
      matchId,
      channelId: ch12.channelId,
      content: "Đánh Carol nhé",
    });
    const [bobPriv] = await Promise.all([bobPrivP, carolNoLeakP]);
    expect(bobPriv.channelId).toBe(ch12.channelId);
    expect(bobPriv.content).toBe("Đánh Carol nhé");

    const carolSendErrP = waitForEvent<{ code: string }>(carolSock, "socket:error");
    carolSock.emit("chat:private:send", {
      matchId,
      channelId: ch12.channelId,
      content: "Nghe lén!",
    });
    expect((await carolSendErrP).code).toBe("ERR_FORBIDDEN");

    const carolHistErrP = waitForEvent<{ code: string }>(carolSock, "socket:error");
    carolSock.emit("chat:history", {
      matchId,
      channelId: ch12.channelId,
    });
    expect((await carolHistErrP).code).toBe("ERR_FORBIDDEN");

    // 4. Alive player cannot send to spectator chat
    const aliveSpecErrP = waitForEvent<{ code: string }>(aliceSock, "socket:error");
    aliceSock.emit("chat:spectator:send", {
      matchId,
      content: "Thử vào kênh khán giả",
    });
    expect((await aliveSpecErrP).code).toBe("ERR_FORBIDDEN");

    // 5. Carol surrenders -> becomes SPECTATOR; isolated from public chat & private chat
    const carolSurrenderedP = waitForEvent<PlayerScopedMatchState>(carolSock, "match:state");
    carolSock.emit("match:surrender", { matchId });
    const carolAfter = await carolSurrenderedP;
    expect(carolAfter.viewerRole).toBe("SPECTATOR");
    expect(carolAfter.chatChannels.map((c) => c.channelType)).toEqual(["SPECTATOR"]);

    // Spectator blocked from sending public and creating private channels
    const specPubErrP = waitForEvent<{ code: string }>(carolSock, "socket:error");
    carolSock.emit("chat:public:send", {
      matchId,
      content: "Bật mí bí mật!",
    });
    expect((await specPubErrP).code).toBe("ERR_FORBIDDEN_SPECTATOR");

    const specPrivErrP = waitForEvent<{ code: string }>(carolSock, "socket:error");
    carolSock.emit("chat:private:create", {
      matchId,
      memberWarlordIds: [aliceWarlord],
    });
    expect((await specPrivErrP).code).toBe("ERR_FORBIDDEN_SPECTATOR");

    // Spectator does NOT receive messages in an existing 3-way private channel either
    const bobCh3MsgP = waitForEvent<{ channelId: string; content: string }>(
      bobSock,
      "chat:private:message",
    );
    const carolNoCh3LeakP = expectNoEvent(carolSock, "chat:private:message");
    aliceSock.emit("chat:private:send", {
      matchId,
      channelId: ch3First.channelId,
      content: "Chỉ còn hai chúng ta thôi",
    });
    const [bobCh3Msg] = await Promise.all([bobCh3MsgP, carolNoCh3LeakP]);
    expect(bobCh3Msg.channelId).toBe(ch3First.channelId);
    expect(bobCh3Msg.content).toBe("Chỉ còn hai chúng ta thôi");

    // Spectator does NOT receive alive players' public chat when spectatorChatWithAlive = false
    const bobPubAfterP = waitForEvent<{ content: string }>(bobSock, "chat:public:message");
    const carolNoPubP = expectNoEvent(carolSock, "chat:public:message");
    aliceSock.emit("chat:public:send", {
      matchId,
      content: "Chiến tiếp thôi Bob",
    });
    const [bobPubAfter] = await Promise.all([bobPubAfterP, carolNoPubP]);
    expect(bobPubAfter.content).toBe("Chiến tiếp thôi Bob");

    // Spectator CAN send/receive spectator chat; alive players do NOT receive it
    const carolSpecMsgP = waitForEvent<{ content: string; senderDisplayName: string }>(
      carolSock,
      "chat:spectator:message",
    );
    const aliceNoSpecP = expectNoEvent(aliceSock, "chat:spectator:message");
    carolSock.emit("chat:spectator:send", {
      matchId,
      content: "Trận này hay quá",
    });
    const [carolSpecMsg] = await Promise.all([carolSpecMsgP, aliceNoSpecP]);
    expect(carolSpecMsg.content).toBe("Trận này hay quá");
    expect(carolSpecMsg.senderDisplayName).toBe(WARLORD_MAP[carolWarlord].name);

    // 6. After Bob surrenders -> match FINISHED; history reveals real usernames
    const finishedP = waitForEvent<{ reason: string }>(aliceSock, "match:finished");
    bobSock.emit("match:surrender", { matchId });
    await finishedP;

    const aliceHistP = waitForEvent<{
      channelId: string;
      messages: Array<{ senderDisplayName: string; content: string }>;
    }>(aliceSock, "chat:history:result");
    aliceSock.emit("chat:history", {
      matchId,
      channelId: ch12.channelId,
    });
    const aliceHist = await aliceHistP;
    expect(aliceHist.messages[0]!.senderDisplayName).toBe("RealAlice");
  });

  it("blocks public chat when disabled and rejects 3-way private channel in ONE_ON_ONE_ONLY mode", async () => {
    const app = buildApp();
    apps.push(app);
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const { matchId, sockets, states } = await setupMatch(
      app,
      address,
      ["OneUser", "TwoUser", "ThreeUser"],
      {
        publicChatEnabled: false,
        privateChatMode: "ONE_ON_ONE_ONLY",
      },
    );
    allSockets.push(...sockets);

    const [s1] = sockets as [Socket, Socket, Socket];
    const [, st2, st3] = states as [
      PlayerScopedMatchState,
      PlayerScopedMatchState,
      PlayerScopedMatchState,
    ];

    const pubDisabledP = waitForEvent<{ code: string }>(s1, "socket:error");
    s1.emit("chat:public:send", { matchId, content: "Xin chào" });
    expect((await pubDisabledP).code).toBe("ERR_CHAT_DISABLED");

    const limitErrP = waitForEvent<{ code: string }>(s1, "socket:error");
    s1.emit("chat:private:create", {
      matchId,
      memberWarlordIds: [st2.myWarlordId as WarlordId, st3.myWarlordId as WarlordId],
    });
    expect((await limitErrP).code).toBe("ERR_CHANNEL_LIMIT");
  });
});
