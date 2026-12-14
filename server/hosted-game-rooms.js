import { randomBytes, randomInt } from "node:crypto";
import { fillBotSeats, games, playBotTurns } from "./game-rules.js";
import { hostedOnlineWindow, publicRoomSummary, publicRoomUnavailable } from "./public-rooms.js";

const codeChars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codePattern = /^[A-HJ-NP-Z2-9]{5}$/;
const heartbeat = 5000;
const returnWindow = 120_000;

const fail = (message) => ({ ok: false, message });
const online = (player, now) => player.bot === true || now - player.seenAt < hostedOnlineWindow;
const ready = (room, now) => room.players.length === room.size && room.players.every((player) => online(player, now));
const nameFrom = (name) => typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 20) : "";

function view(room, player, now) {
  return {
    code: room.code,
    size: room.size,
    seat: player.seat,
    host: room.host,
    isPublic: room.isPublic === true,
    ready: ready(room, now),
    closedReason: room.closedReason,
    players: room.players.map((item) => ({
      seat: item.seat, name: item.name, bot: item.bot === true, online: online(item, now),
      cards: room.match?.hands[item.seat].length ?? 0,
    })),
    match: room.match && games[room.game].view(room.match, player.seat),
  };
}

function addPlayer(room, name, client, now) {
  const seat = Array.from({ length: room.size }, (_, index) => index)
    .find((index) => room.players.every((item) => item.seat !== index));
  const player = { seat, name, client, seenAt: now, token: randomBytes(24).toString("base64url") };
  room.players.push(player);
  room.players.sort((first, second) => first.seat - second.seat);
  return player;
}

function joined(room, player, now) {
  return { ok: true, session: { code: room.code, token: player.token }, state: view(room, player, now) };
}

function removePlayer(room, player, reason) {
  if (room.players.some((item) => item.bot)) {
    room.players = [];
    room.closedReason = "Bot odası kapandı.";
    return;
  }
  if (room.match) {
    player.client = null;
    player.seenAt = 0;
    room.closedReason ??= `${player.name} ${reason} Oyun sona erdi.`;
    return;
  }
  room.players = room.players.filter((item) => item !== player);
  if (room.host === player.seat) room.host = room.players[0]?.seat ?? 0;
}

function expireSeats(room, now) {
  if (room.closedReason) return false;
  const expired = room.players.filter((item) => !item.bot && now - item.seenAt >= returnWindow);
  for (const player of expired) removePlayer(room, player, "geri dönmedi.");
  return expired.length > 0;
}

function updateMatch(room, player, action, data, now) {
  const rules = games[room.game];
  if (room.closedReason) return room.closedReason;
  if (!ready(room, now)) return "Tüm oyuncuların bağlanması gerekiyor.";
  if (action === "start") {
    if (room.host !== player.seat || room.match) return "Oyunu yalnızca oda sahibi başlatabilir.";
    room.match = rules.create(room.size);
    return;
  }
  if (!room.match) return "Oyun henüz başlamadı.";
  if (action === "next") {
    if (room.host !== player.seat || !room.match.result) return "Yeni eli yalnızca oda sahibi başlatabilir.";
    if (room.match.phase === "finished") room.match = rules.create(room.size);
    else rules.next(room.match);
    return;
  }
  if (!Object.hasOwn(rules.moves, action)) return "Geçersiz oyun işlemi.";
  return rules.moves[action](room.match, player.seat, data);
}

export async function hostedAction(store, input) {
  const { game, action, data, client, session } = input ?? {};
  if (typeof game !== "string" || !Object.hasOwn(games, game) || typeof action !== "string"
    || typeof client !== "string" || !/^[a-f0-9]{32}$/.test(client)) return fail("Geçersiz oyun isteği.");
  if (action === "list") {
    const candidates = await store.publicRooms(game);
    const now = Date.now();
    const rooms = candidates.filter((room) => room.game === game)
      .map((room) => publicRoomSummary(room, (host) => online(host, now))).filter(Boolean);
    return { ok: true, rooms };
  }

  const name = nameFrom(data?.name);
  if ((action === "create" || action === "join") && !name) return fail("Masada görünecek ismini yaz.");

  if (action === "create") {
    const rules = games[game];
    const size = rules.sizes.length === 1 ? rules.sizes[0] : data?.size;
    if (!rules.sizes.includes(size)) return fail("Geçerli bir oyuncu sayısı seç.");
    const isPublic = data?.isPublic === true && data?.bots !== true;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = Array.from({ length: 5 }, () => codeChars[randomInt(codeChars.length)]).join("");
      const room = { game, code, size, isPublic, host: 0, players: [], match: null, closedReason: null };
      const now = Date.now();
      const player = addPlayer(room, name, client, now);
      if (data?.bots === true) fillBotSeats(room);
      if (await store.create(code, room)) return joined(room, player, now);
    }
    return fail("Oda oluşturulamadı. Tekrar dene.");
  }

  const code = action === "join" ? data?.code : session?.code;
  const fromList = action === "join" && data?.fromList === true;
  if (typeof code !== "string" || !codePattern.test(code)) return fail("Oda kodunu kontrol et.");

  // Whole-room compare-and-set keeps simultaneous requests on different Vercel instances ordered.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const snapshot = await store.load(code);
    if (!snapshot) return fail(fromList ? publicRoomUnavailable : "Oda bulunamadı veya artık açık değil.");
    const room = JSON.parse(snapshot);
    if (room.game !== game) return fail("Bu kod başka bir oyuna ait.");
    const now = Date.now();
    let changed = expireSeats(room, now);
    let result;

    if (action === "join") {
      if (room.match) return fail("Bu odada oyun başladı.");
      if (room.closedReason) return fail(room.closedReason);
      if (room.players.some((item) => item.bot)) return fail("Bu oda tek kişilik bir bot odası.");
      const returning = room.players.find((item) => item.client === client);
      if (returning) return joined(room, returning, now);
      if (fromList && !publicRoomSummary(room, (host) => online(host, now))) return fail(publicRoomUnavailable);
      if (room.players.length === room.size) return fail("Bu oda dolu.");
      result = joined(room, addPlayer(room, name, client, now), now);
      changed = true;
    } else {
      const player = room.players.find((item) => !item.bot && item.token === session?.token);
      if (!player || now - player.seenAt >= returnWindow) return fail("Önceki koltuğun artık açık değil.");
      if (action === "resume") {
        if (room.closedReason) return fail(room.closedReason);
        player.client = client;
        player.seenAt = now;
        result = joined(room, player, now);
        changed = true;
      } else {
        if (player.client !== client) return fail("Oda başka bir sekmede açıldı.");
        if (action === "leave") {
          removePlayer(room, player, "odadan ayrıldı.");
          result = { ok: true };
          changed = true;
        } else {
          if (now - player.seenAt >= heartbeat) {
            player.seenAt = now;
            changed = true;
          }
          if (action !== "state") {
            const message = updateMatch(room, player, action, data, now);
            if (message) return fail(message);
            playBotTurns(room);
            changed = true;
          }
          result = { ok: true, state: view(room, player, now) };
        }
      }
    }

    if (!changed || await store.replace(code, snapshot, room.players.length ? room : null)) return result;
  }
  return { ...fail("Oda meşgul. Tekrar dene."), code: "room_busy" };
}
