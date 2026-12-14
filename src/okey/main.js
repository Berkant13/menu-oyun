import { createGameConnection, gameConnectionLabel } from "../game-connection.js";
import "../style.css";
import "../pisti/style.css";
import "./style.css";

const byId = (id) => document.getElementById(id);
const socket = createGameConnection("okey");
const storageKey = "duman-okey";
const codePattern = /^[A-HJ-NP-Z2-9]{5}$/;
const colors = [
  { name: "Kırmızı", style: "red" },
  { name: "Mavi", style: "blue" },
  { name: "Siyah", style: "black" },
  { name: "Sarı", style: "yellow" },
];
const invitedCode = (new URLSearchParams(window.location.search).get("oda") ?? "").toUpperCase();
const rack = byId("rack");
const codeField = byId("room-code");
const publicRoomList = byId("public-room-list");

let session = readSession();
let room = null;
let order = Array.isArray(session?.order) ? [...new Set(session.order)] : [];
let orderRound = session?.round ?? 0;
let selected = null;
let mode = codePattern.test(invitedCode) ? "join" : "rooms";
let busy = false;
let recovering = Boolean(session);
let failedConnection = false;
let fetchingRooms = false;

function readSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (codePattern.test(saved?.code ?? "") && typeof saved.token === "string"
      && (!invitedCode || invitedCode === saved.code)) return saved;
  } catch {
    // Storage is optional; the open connection can still play.
  }
  return null;
}

function saveSession() {
  try {
    if (session) sessionStorage.setItem(storageKey, JSON.stringify({ ...session, order, round: orderRound }));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // A private browser can block storage.
  }
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function text(id, value) {
  const node = byId(id);
  if (node.textContent !== value) node.textContent = value;
}

function inviteUrl(code) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  if (code) url.searchParams.set("oda", code);
  return url.href;
}

function feedback(message = "", kind = "error") {
  const active = room?.match?.phase === "playing" ? "action-feedback"
    : !room && mode === "rooms" ? "public-rooms-feedback" : "feedback";
  for (const id of ["feedback", "action-feedback", "public-rooms-feedback"]) {
    const box = byId(id);
    box.hidden = id !== active || !message;
    text(id, id === active ? message : "");
    box.dataset.kind = kind;
  }
}

function setMode(value) {
  mode = value;
  const joining = mode === "join";
  const listing = mode === "rooms";
  const creating = mode === "create";
  byId("rooms-mode").setAttribute("aria-pressed", String(listing));
  byId("create-mode").setAttribute("aria-pressed", String(creating));
  byId("bots-mode").setAttribute("aria-pressed", String(mode === "bots"));
  byId("join-mode").setAttribute("aria-pressed", String(joining));
  byId("room-size").hidden = joining || listing;
  byId("visibility-field").hidden = !creating;
  byId("visibility-field").disabled = !creating;
  byId("code-field").hidden = !joining;
  codeField.required = joining;
  codeField.disabled = !joining;
  byId("entry-submit").hidden = listing;
  byId("public-rooms").hidden = !listing;
  if (listing) refreshPublicRooms();
  else text("entry-submit", joining ? "Odaya katıl" : mode === "bots" ? "Bot odası oluştur" : "Oda oluştur");
}

function showPublicRooms(rooms, message = "") {
  const snapshot = JSON.stringify(rooms);
  if (snapshot !== publicRoomList.dataset.snapshot) {
    const rows = rooms.map((entry) => {
      const row = element("li", "okey-public-room");
      const label = element("div", "okey-public-room-label");
      label.append(
        element("strong", "", entry.hostName),
        element("small", "", `${entry.playerCount} / ${entry.size} oyuncu`),
      );
      const join = element("button", "button button-outline", "Katıl");
      join.type = "button";
      join.dataset.code = entry.code;
      join.setAttribute("aria-label", `${entry.hostName} adlı oyuncunun odasına katıl`);
      row.append(label, join);
      return row;
    });
    publicRoomList.replaceChildren(...rows);
    publicRoomList.dataset.snapshot = snapshot;
  }
  publicRoomList.hidden = !rooms.length;
  byId("public-rooms-status").hidden = !message;
  text("public-rooms-status", message);
}

function canFetchRooms() {
  return mode === "rooms" && !room && !recovering && !busy && socket.connected && !document.hidden;
}

async function refreshPublicRooms() {
  if (fetchingRooms || !canFetchRooms()) return;
  fetchingRooms = true;
  const connection = socket.id;
  try {
    const result = await socket.timeout(6000).emitWithAck("okey:list", {});
    if (!canFetchRooms() || socket.id !== connection) return;
    if (!result.ok) {
      showPublicRooms([], "Açık odalar alınamadı.");
      return;
    }
    const rooms = result.rooms.sort((first, second) =>
      second.playerCount - first.playerCount || first.code.localeCompare(second.code));
    showPublicRooms(rooms, rooms.length ? "" : "Şu anda katılabileceğin açık oda yok.");
  } catch {
    if (canFetchRooms() && socket.id === connection) showPublicRooms([], "Açık odalar alınamadı. Yeniden deneniyor…");
  } finally {
    fetchingRooms = false;
  }
}

function enterRoom(result) {
  session = result.session;
  room = result.state;
  saveSession();
  history.replaceState(null, "", inviteUrl(room.code));
  byId("invite-field").hidden = true;
}

function clearRoom(message) {
  session = null;
  room = null;
  order = [];
  orderRound = 0;
  selected = null;
  recovering = false;
  saveSession();
  history.replaceState(null, "", inviteUrl());
  feedback(message);
  render();
  refreshPublicRooms();
}

function tileValue(tile, joker) {
  return tile >= 104 ? joker : tile % 52;
}

function tileInfo(tile, joker) {
  const value = tileValue(tile, joker);
  const color = colors[Math.floor(value / 13)];
  const number = value % 13 + 1;
  const fake = tile >= 104;
  const wild = !fake && value === joker;
  const label = `${color.name} ${number}${fake ? ", sahte okey" : wild ? ", okey" : ""}`;
  return { color, number, fake, wild, label };
}

function tileFace(tile, joker, selectable = false) {
  const { color, number, fake, wild, label } = tileInfo(tile, joker);
  const node = element(selectable ? "button" : "span", `okey-tile tile-${color.style}${wild ? " wild-tile" : ""}`);
  node.append(element("strong", "", fake ? "✦" : String(number)));
  node.append(element("span", "", fake ? "Sahte" : wild ? "Okey" : "●"));
  node.setAttribute("aria-label", label);
  if (selectable) {
    node.type = "button";
    node.dataset.tile = tile;
  } else {
    node.setAttribute("role", "img");
  }
  return node;
}

function renderLobby(available) {
  const slots = Array.from({ length: 4 }, (_, seat) => {
    const player = room.players.find((item) => item.seat === seat);
    const slot = element("li", `lobby-seat ${player ? "" : "empty-seat"}`);
    const badge = element("span", "seat-avatar team-marker", player ? [...player.name][0].toLocaleUpperCase("tr-TR") : "+");
    badge.setAttribute("aria-hidden", "true");
    const status = !player ? "Davet bekliyor" : !player.online ? "Bağlantısı yok"
      : seat === room.host ? "Oda sahibi" : seat === room.seat ? "Sen" : player.bot ? "Bot" : "Hazır";
    slot.append(badge, element("strong", "", player?.name ?? "Boş koltuk"), element("small", "", status));
    return slot;
  });
  byId("seat-list").replaceChildren(...slots);
  text("lobby-count", `${room.players.filter((player) => player.online).length} / 4 oyuncu`);
  text("lobby-title", room.ready ? "Masa hazır." : "Arkadaşlarını bekle.");
  const host = room.seat === room.host;
  text("lobby-hint", room.ready
    ? (host ? "Herkes burada. Taşları dağıtabilirsin." : "Oda sahibi oyunu başlatacak.")
    : "Oda kodunu veya davet bağlantısını arkadaşlarınla paylaş.");
  byId("start-button").hidden = !host;
  byId("start-button").disabled = !available || !room.ready;
}

function renderResultPlayers(match) {
  const seats = room.players.map((player) => {
    const seat = element("li", "okey-seat");
    const label = element("div");
    label.append(element("strong", "", player.name));
    const note = player.online ? `${player.cards} taş` : "Çevrimdışı";
    label.append(element("small", "", player.seat === room.seat ? `Sen · ${note}` : note));
    seat.append(label, element("span", "okey-points", `${match.scores[player.seat]} puan`));
    return seat;
  });
  byId("players").replaceChildren(...seats);
}

function createTableSeat(position) {
  const slot = element("li", "okey-table-seat");
  slot.dataset.position = position;
  slot.setAttribute("role", "listitem");

  const panel = element("div", "okey-table-player");
  const profile = element("div", "okey-player-profile");
  const avatar = element("span", "okey-player-avatar");
  avatar.setAttribute("aria-hidden", "true");
  const label = element("div", "okey-player-label");
  const name = element("strong", "okey-player-name");
  const stats = element("small", "okey-player-stats");
  const stones = element("span");
  const score = element("span", "okey-player-score");
  stats.append(stones, score);
  label.append(name, stats);
  profile.append(avatar, label);
  panel.append(profile);

  const closedRack = position === "self" ? null : element("div", "okey-opponent-rack");
  if (closedRack) {
    closedRack.setAttribute("aria-hidden", "true");
    panel.append(closedRack);
  }

  const discard = element("button", "okey-discard-spot");
  discard.type = "button";
  discard.disabled = true;
  const face = element("span", "open-tile");
  face.setAttribute("aria-hidden", "true");
  discard.append(face, element("span", "okey-discard-caption", "Yerden al"));
  slot.append(panel, discard);
  return { slot, panel, avatar, name, stones, score, closedRack, discard, face };
}

const tableSeats = ["self", "left", "top", "right"].map(createTableSeat);
byId("table-seats").replaceChildren(...tableSeats.map((seat) => seat.slot));

function renderTableSeats(match, drawing, paused) {
  const previousSeat = (match.turn + room.size - 1) % room.size;
  tableSeats.forEach((seat, offset) => {
    const player = room.players[(room.seat + offset) % room.size];
    seat.panel.setAttribute("aria-current", String(!paused && match.turn === player.seat));
    seat.panel.classList.toggle("is-offline", !player.online);
    seat.avatar.textContent = [...player.name][0].toLocaleUpperCase("tr-TR");
    seat.name.textContent = offset === 0 ? `${player.name} · Sen` : player.name;
    seat.name.title = player.name;
    seat.stones.textContent = player.online ? `${player.cards} taş` : "Çevrimdışı";
    seat.score.textContent = `${match.scores[player.seat]} p`;
    if (seat.closedRack && seat.closedRack.childElementCount !== player.cards) {
      seat.closedRack.replaceChildren(...Array.from({ length: player.cards }, () => element("span")));
    }

    const previous = player.seat === previousSeat;
    const tile = match.discards?.[player.seat] ?? (previous ? match.discard ?? null : null);
    const canDraw = drawing && previous && tile !== null;
    const tileName = tile === null ? "Açık taş yok" : tileInfo(tile, match.joker).label;
    seat.discard.disabled = !canDraw;
    seat.discard.setAttribute("aria-label", `${player.name}: ${tileName}${canDraw ? " · Yerden al" : ""}`);
    seat.face.replaceChildren(tile === null
      ? element("span", "okey-tile blank-tile", "—") : tileFace(tile, match.joker));
  });
}

function syncRack(match) {
  const previous = orderRound === match.round ? order : [];
  const next = previous.filter((tile) => match.hand.includes(tile));
  const received = match.hand.filter((tile) => !next.includes(tile));
  if (!next.length) received.sort((first, second) => tileValue(first, match.joker) - tileValue(second, match.joker));
  order = [...next, ...received];
  orderRound = match.round;
  if (!order.includes(selected)) selected = null;
  saveSession();
}

function renderRack(match, canDiscard) {
  const nodes = new Map(Array.from(rack.children, (node) => [Number(node.dataset.tile), node]));
  const tiles = order.map((tile) => {
    const node = nodes.get(tile) ?? tileFace(tile, match.joker, true);
    node.setAttribute("aria-pressed", String(tile === selected));
    return node;
  });
  if (tiles.length !== rack.children.length || tiles.some((tile, index) => tile !== rack.children[index])) {
    rack.replaceChildren(...tiles);
  }
  byId("throw-button").disabled = !canDiscard || selected === null;
  byId("finish-button").disabled = !canDiscard || selected === null;
  text("rack-hint", selected === null
    ? (canDiscard ? "Atacağın taşı seç. Dizmek için iki taşa sırayla dokun." : "Yer değiştirmek için iki taşa sırayla dokun.")
    : `${tileInfo(selected, match.joker).label} seçili. Dizmek için başka bir taşa dokun.`);
}

function canPlay() {
  return socket.connected && !recovering && !busy && room.ready && !room.closedReason
    && room.match?.phase === "playing" && room.match.turn === room.seat;
}

function renderTable(match) {
  const available = canPlay();
  const drawing = available && match.step === "draw";
  const discarding = available && match.step === "discard";
  const paused = !socket.connected || recovering || !room.ready || Boolean(room.closedReason);
  const who = room.players[match.turn].name;
  const turn = paused ? "Oyun duraklatıldı"
    : match.turn !== room.seat ? `${who} oynuyor` : match.step === "draw" ? "Sıra sende · taş çek" : "Sıra sende · taş at";
  text("table-title", `OKEY MASASI · EL ${String(match.round).padStart(2, "0")}`);
  text("turn-label", turn);
  byId("turn-label").classList.toggle("your-turn", !paused && match.turn === room.seat);
  text("stock-label", match.stockCount ? "Ortadan çek" : "Eli kapat");
  text("stock-count", `${match.stockCount} taş`);
  byId("stock-button").disabled = !drawing;
  byId("indicator").replaceChildren(tileFace(match.indicator, match.joker));
  byId("wild-tile").replaceChildren(tileFace(match.joker, match.joker));
  renderTableSeats(match, drawing, paused);

  const move = match.lastMove;
  let label = "Taşlar dağıtıldı.";
  if (move) {
    const name = room.players[move.seat].name;
    label = move.kind === "discard" ? `${name}, ${tileInfo(move.tile, match.joker).label} attı.`
      : move.source === "stock" ? `${name} ortadan taş çekti.` : `${name} açık taşı aldı.`;
  }
  text("move-text", label);
  renderRack(match, discarding);
}

function renderResult(match, available) {
  renderResultPlayers(match);
  const { winner, penalty, groups, pairs, withJoker } = match.result;
  const finished = match.phase === "finished";
  text("result-round", `EL ${match.round}${finished ? " · OYUN SONU" : ""}`);
  text("result-title", winner === null ? "Taşlar bitti. El berabere." : `${room.players[winner].name} eli kazandı!`);
  const details = [];
  if (winner !== null) {
    if (pairs) details.push("Yedi çift");
    if (withJoker) details.push("Okey atarak bitiş");
    details.push(`Diğer oyunculardan ${penalty} puan düştü.`);
  }
  if (finished) {
    const highest = Math.max(...match.scores);
    const leaders = room.players.filter((player) => match.scores[player.seat] === highest);
    details.push(`En yüksek puan (${highest}): ${leaders.map((player) => player.name).join(", ")}.`);
  }
  text("result-info", details.join(" ") || "Puanlar değişmedi.");
  byId("winning-groups").replaceChildren(...groups.map((tiles) => {
    const group = element("div", "winning-group");
    group.append(...tiles.map((tile) => tileFace(tile, match.joker)));
    return group;
  }));
  text("next-button", finished ? "Tekrar oyna" : "Sonraki el");
  byId("next-button").hidden = room.seat !== room.host || Boolean(room.closedReason);
  byId("next-button").disabled = !available || !room.ready;
}

function render() {
  const connected = socket.connected && !recovering;
  byId("entrance").hidden = Boolean(room);
  byId("room").hidden = !room;
  byId("entry-submit").disabled = !connected || busy;
  text("connection-note", gameConnectionLabel(connected, failedConnection));
  byId("connection-note").classList.toggle("is-connected", connected);
  if (!room) {
    if (mode === "rooms") {
      if (!connected) showPublicRooms([], "Oda listesi için bağlantı bekleniyor…");
      for (const button of publicRoomList.querySelectorAll("button")) button.disabled = !connected || busy;
    }
    return;
  }

  const match = room.match;
  const available = connected && !busy && !room.closedReason;
  const botRoom = room.players.some((player) => player.bot);
  const roomKind = botRoom ? "BOT ODASI" : room.isPublic ? "HERKESE AÇIK" : "DAVETLİ ODA";
  text("code-display", room.code);
  text("room-kind", `${roomKind} · ${room.size} KİŞİLİK`);
  byId("invite-button").hidden = botRoom || Boolean(match);
  byId("leave-button").disabled = busy;
  byId("lobby").hidden = Boolean(match);
  byId("match").hidden = !match;
  const notice = room.closedReason || (!connected ? "Bağlantı yeniden kuruluyor. Koltuğun 2 dakika boyunca saklanır."
    : match && !room.ready ? "Bağlantısı kopan oyuncu bekleniyor. Oyun duraklatıldı." : "");
  byId("room-notice").hidden = !notice;
  text("room-notice", notice);
  if (!match) {
    renderLobby(available);
    return;
  }
  const playing = match.phase === "playing";
  byId("table").hidden = !playing;
  byId("result").hidden = playing;
  if (playing) {
    syncRack(match);
    renderTable(match);
  } else renderResult(match, available);
}

async function request(event, data = {}, onSuccess) {
  if (!socket.connected || recovering || busy) return;
  busy = true;
  feedback();
  render();
  try {
    const response = await socket.timeout(6000).emitWithAck(`okey:${event}`, data);
    if (response.ok) onSuccess?.(response);
    else feedback(response.message);
  } catch {
    feedback("İşlem tamamlanamadı. Bağlantını kontrol edip tekrar dene.");
  } finally {
    busy = false;
    render();
  }
}

function sortRack(byNumber) {
  const match = room.match;
  const sortValue = (tile) => {
    const type = tileValue(tile, match.joker);
    return byNumber ? (type % 13) * 4 + Math.floor(type / 13) : type;
  };
  order.sort((first, second) => sortValue(first) - sortValue(second));
  saveSession();
  renderRack(match, canPlay() && match.step === "discard");
}

function entryName() {
  const input = byId("player-name");
  const name = input.value.trim();
  if (!name) {
    feedback("Masada görünecek ismini yaz.");
    input.focus();
  }
  return name;
}

byId("rooms-mode").addEventListener("click", () => { feedback(); setMode("rooms"); });
byId("create-mode").addEventListener("click", () => { feedback(); setMode("create"); });
byId("bots-mode").addEventListener("click", () => { feedback(); setMode("bots"); });
byId("join-mode").addEventListener("click", () => { feedback(); setMode("join"); });
codeField.addEventListener("input", () => {
  codeField.value = codeField.value.toUpperCase().replace(/[^A-Z2-9]/g, "");
});
byId("entry-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (mode === "rooms") return publicRoomList.querySelector("button:not(:disabled)")?.focus();
  const name = entryName();
  if (!name) return;
  if (mode === "join") {
    const code = codeField.value.toUpperCase();
    if (!codePattern.test(code)) return feedback("Beş karakterli oda kodunu kontrol et.");
    request("join", { name, code }, enterRoom);
  } else {
    const isPublic = new FormData(event.currentTarget).get("visibility") === "public";
    request("create", { name, bots: mode === "bots", isPublic }, enterRoom);
  }
});
publicRoomList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-code]");
  if (!button) return;
  const name = entryName();
  if (!name) return;
  await request("join", { name, code: button.dataset.code, fromList: true }, enterRoom);
  if (!room) refreshPublicRooms();
});
byId("invite-button").addEventListener("click", async () => {
  const input = byId("invite-link");
  input.value = inviteUrl(room.code);
  try {
    await navigator.clipboard.writeText(input.value);
    feedback("Davet bağlantısı kopyalandı.", "success");
  } catch {
    byId("invite-field").hidden = false;
    input.focus();
    input.select();
    if (document.execCommand("copy")) {
      byId("invite-button").focus();
      byId("invite-field").hidden = true;
      feedback("Davet bağlantısı kopyalandı.", "success");
    }
  }
});
byId("leave-button").addEventListener("click", () => {
  if (room.match && room.match.phase !== "finished" && !room.closedReason
    && !window.confirm("Odadan çıkarsan oyun sona erer. Çıkmak istiyor musun?")) return;
  if (socket.connected && !recovering) request("leave", {}, () => clearRoom());
  else clearRoom();
});
byId("start-button").addEventListener("click", () => request("start"));
byId("next-button").addEventListener("click", () => request("next"));
byId("stock-button").addEventListener("click", () => request("draw", { source: "stock" }));
byId("table-seats").addEventListener("click", (event) => {
  if (event.target.closest(".okey-discard-spot:not(:disabled)")) request("draw", { source: "discard" });
});
byId("throw-button").addEventListener("click", () => request("discard", { tile: selected }));
byId("finish-button").addEventListener("click", () => request("finish", { tile: selected }));
byId("sort-color").addEventListener("click", () => sortRack(false));
byId("sort-number").addEventListener("click", () => sortRack(true));

rack.addEventListener("click", (event) => {
  const target = event.target.closest("[data-tile]");
  if (!target) return;
  const tile = Number(target.dataset.tile);
  feedback();
  if (selected !== null && selected !== tile) {
    const first = order.indexOf(selected);
    const second = order.indexOf(tile);
    [order[first], order[second]] = [order[second], order[first]];
    selected = null;
    saveSession();
  } else {
    selected = selected === tile ? null : tile;
  }
  renderRack(room.match, canPlay() && room.match.step === "discard");
});

socket.on("okey:state", (state) => {
  if (session?.code !== state.code) return;
  if (state.match?.round !== room?.match?.round) rack.replaceChildren();
  room = state;
  render();
});
socket.on("okey:closed", clearRoom);
socket.on("disconnect", () => { recovering = Boolean(session); render(); });
socket.on("connect_error", (error) => { failedConnection = error?.code || true; render(); });
socket.on("connect", async () => {
  failedConnection = false;
  if (!session) {
    render();
    refreshPublicRooms();
    return;
  }
  recovering = true;
  render();
  const connection = socket.id;
  try {
    const result = await socket.timeout(6000).emitWithAck("okey:resume", { code: session.code, token: session.token });
    if (socket.id !== connection) return;
    recovering = false;
    if (result.ok) {
      rack.replaceChildren();
      enterRoom(result);
    } else clearRoom(result.message);
  } catch {
    if (socket.id === connection) clearRoom("Odaya yeniden bağlanılamadı.");
  }
  render();
});

if (mode === "join") codeField.value = invitedCode;
setMode(mode);
render();
socket.connect();
window.setInterval(refreshPublicRooms, 7000);
document.addEventListener("visibilitychange", refreshPublicRooms);
