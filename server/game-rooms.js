import { randomBytes, randomInt } from "node:crypto";
import { Server } from "socket.io";
import { fillBotSeats, games, playBotTurns } from "./game-rules.js";
import { maxListedRooms, publicRoomSummary, publicRoomUnavailable } from "./public-rooms.js";

const codeChars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codePattern = /^[A-HJ-NP-Z2-9]{5}$/;
const reconnectWindow = 2 * 60_000;
const inactiveWindow = 2 * 60 * 60_000;
const maxRooms = 300;

const error = (message) => ({ ok: false, message });
const allPresent = (room) => room.players.length === room.size && room.players.every((player) => player.bot || player.socket);
const nickname = (name) => typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 20) : "";

function roomView(room, player) {
  const match = room.match;
  return {
    code: room.code,
    size: room.size,
    seat: player.seat,
    host: room.host,
    isPublic: room.isPublic === true,
    ready: allPresent(room),
    closedReason: room.closedReason,
    players: room.players.map(({ seat, name, bot, socket }) => ({
      seat, name, bot: bot === true, online: Boolean(bot || socket), cards: match?.hands[seat].length ?? 0,
    })),
    match: match && games[room.game].view(match, player.seat),
  };
}

export function attachGames(httpServer) {
  const rooms = new Map();
  const io = new Server(httpServer, { serveClient: false, maxHttpBufferSize: 8192 });

  function broadcast(room) {
    for (const player of room.players) player.socket?.emit(`${room.game}:state`, roomView(room, player));
  }

  function removeRoom(room, message) {
    rooms.delete(room.code);
    for (const player of room.players) {
      clearTimeout(player.timer);
      if (player.socket) {
        player.socket.data.binding = null;
        if (message) player.socket.emit(`${room.game}:closed`, message);
      }
    }
  }

  function removePlayer(room, player, reason) {
    clearTimeout(player.timer);
    if (player.socket) player.socket.data.binding = null;
    player.socket = null;
    if (room.match) {
      room.closedReason ??= `${player.name} ${reason} Oyun sona erdi.`;
    } else {
      room.players = room.players.filter((seat) => seat !== player);
      if (room.host === player.seat) room.host = room.players[0]?.seat;
    }
    if (room.players.some((seat) => seat.socket || seat.timer)) {
      broadcast(room);
    } else {
      removeRoom(room);
    }
  }

  function bind(socket, room, player) {
    if (player.socket && player.socket !== socket) {
      player.socket.data.binding = null;
      player.socket.emit(`${room.game}:closed`, "Oda başka bir sekmede açıldı.");
    }
    clearTimeout(player.timer);
    player.timer = null;
    player.socket = socket;
    socket.data.binding = { room, player };
    room.touched = Date.now();
    return { ok: true, session: { code: room.code, token: player.token }, state: roomView(room, player) };
  }

  function addPlayer(room, name) {
    const seat = Array.from({ length: room.size }, (_, index) => index)
      .find((index) => room.players.every((player) => player.seat !== index));
    const player = { seat, name, token: randomBytes(24).toString("base64url"), socket: null, timer: null };
    room.players.push(player);
    room.players.sort((first, second) => first.seat - second.seat);
    return player;
  }

  function findRoom(game, code) {
    if (typeof code !== "string" || !codePattern.test(code)) return;
    const room = rooms.get(code);
    if (room?.game === game) return room;
  }

  function register(socket, game, rules) {
    socket.on(`${game}:list`, (_data, reply) => {
      if (typeof reply !== "function") return;
      const listed = [];
      for (const room of rooms.values()) {
        if (room.game !== game) continue;
        const summary = publicRoomSummary(room, (host) => Boolean(host.socket));
        if (summary) listed.push(summary);
        if (listed.length === maxListedRooms) break;
      }
      reply({ ok: true, rooms: listed });
    });

    function enter(event, action) {
      socket.on(`${game}:${event}`, (data, reply) => {
        if (typeof reply !== "function") return;
        if (socket.data.binding) return reply(error("Zaten bir odadasın."));
        const result = action(data);
        reply(result);
        if (result.ok) broadcast(socket.data.binding.room);
      });
    }

    function update(event, action) {
      socket.on(`${game}:${event}`, (data, reply) => {
        if (typeof reply !== "function") return;
        const binding = socket.data.binding;
        if (binding?.room.game !== game) return reply(error("Önce bir odaya katıl."));
        const { room, player } = binding;
        if (room.closedReason) return reply(error(room.closedReason));
        const message = action(room, player, data);
        if (message) return reply(error(message));
        playBotTurns(room);
        room.touched = Date.now();
        broadcast(room);
        reply({ ok: true });
      });
    }

    enter("create", (data) => {
      const name = nickname(data?.name);
      const size = rules.sizes.length === 1 ? rules.sizes[0] : data?.size;
      if (!name || !rules.sizes.includes(size)) return error("Bir isim ve geçerli oyuncu sayısı seç.");
      if (rooms.size >= maxRooms) return error("Şu anda çok fazla oda var. Biraz sonra tekrar dene.");

      let code;
      do {
        code = Array.from({ length: 5 }, () => codeChars[randomInt(codeChars.length)]).join("");
      } while (rooms.has(code));

      const isPublic = data?.isPublic === true && data?.bots !== true;
      const room = { game, code, size, isPublic, host: 0, players: [], match: null, closedReason: null, touched: Date.now() };
      const player = addPlayer(room, name);
      if (data?.bots === true) fillBotSeats(room);
      rooms.set(code, room);
      return bind(socket, room, player);
    });

    enter("join", (data) => {
      const name = nickname(data?.name);
      if (!name) return error("Masada görünecek ismini yaz.");
      const room = findRoom(game, data?.code);
      if (data?.fromList === true && !publicRoomSummary(room, (host) => Boolean(host.socket))) {
        return error(publicRoomUnavailable);
      }
      if (!room || room.closedReason) return error("Oda bulunamadı. Kodu kontrol et.");
      if (room.match) return error("Bu odada oyun başladı.");
      if (room.players.some((player) => player.bot)) return error("Bu oda tek kişilik bir bot odası.");
      if (room.players.length === room.size) return error("Bu oda dolu.");
      return bind(socket, room, addPlayer(room, name));
    });

    enter("resume", (data) => {
      const room = findRoom(game, data?.code);
      const player = room?.players.find((seat) => !seat.bot && seat.token === data?.token);
      if (!player || room.closedReason) return error("Önceki oda artık açık değil.");
      return bind(socket, room, player);
    });

    socket.on(`${game}:leave`, (_data, reply) => {
      if (typeof reply !== "function") return;
      const binding = socket.data.binding;
      if (binding?.room.game === game) removePlayer(binding.room, binding.player, "odadan ayrıldı.");
      reply({ ok: true });
    });

    update("start", (room, player) => {
      if (room.host !== player.seat || room.match) return "Oyunu yalnızca oda sahibi başlatabilir.";
      if (!allPresent(room)) return "Tüm oyuncuların bağlanması gerekiyor.";
      room.match = rules.create(room.size);
    });

    for (const [event, move] of Object.entries(rules.moves)) {
      update(event, (room, player, data) => {
        if (!room.match) return "Oyun henüz başlamadı.";
        if (!allPresent(room)) return "Bağlantısı kopan oyuncu bekleniyor.";
        return move(room.match, player.seat, data);
      });
    }

    update("next", (room, player) => {
      if (room.host !== player.seat || !room.match?.result) return "Yeni eli yalnızca oda sahibi başlatabilir.";
      if (!allPresent(room)) return "Tüm oyuncuların bağlanması gerekiyor.";
      if (room.match.phase === "finished") room.match = rules.create(room.size);
      else rules.next(room.match);
    });
  }

  io.on("connection", (socket) => {
    for (const [game, rules] of Object.entries(games)) register(socket, game, rules);
    socket.on("disconnect", () => {
      const binding = socket.data.binding;
      if (!binding) return;
      const { room, player } = binding;
      player.socket = null;
      player.timer = setTimeout(() => {
        player.timer = null;
        removePlayer(room, player, "geri dönmedi.");
      }, reconnectWindow);
      broadcast(room);
    });
  });

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (now - room.touched > inactiveWindow) removeRoom(room, "Oda kullanılmadığı için kapatıldı.");
    }
  }, 60_000);
  cleanup.unref();

  httpServer.once("close", () => {
    clearInterval(cleanup);
    for (const room of rooms.values()) removeRoom(room);
    io.engine.close();
  });
}
