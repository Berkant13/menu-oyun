import { createGameConnection, gameConnectionLabel } from "../game-connection.js";
import "../style.css";
import "./style.css";

const byId = (id) => document.getElementById(id);
const socket = createGameConnection("pisti");
const storageKey = "duman-pisti";
const codePattern = /^[A-HJ-NP-Z2-9]{5}$/;
const suits = {
  S: { sign: "♠", name: "Maça", red: false },
  H: { sign: "♥", name: "Kupa", red: true },
  D: { sign: "♦", name: "Karo", red: true },
  C: { sign: "♣", name: "Sinek", red: false },
};
const rankNames = { A: "As", J: "Vale", Q: "Kız", K: "Papaz" };
const suppliedCode = new URLSearchParams(window.location.search).get("oda") ?? "";
const openedCode = suppliedCode.toUpperCase();
const form = byId("entry-form");
const codeInput = byId("room-code");
const inviteInput = byId("invite-link");

let mode = "create";
let session = readSession();
let room = null;
let busy = false;
let recovering = Boolean(session);
let connectionFailed = false;

function readSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (typeof saved?.code === "string" && codePattern.test(saved.code)
      && (!openedCode || openedCode === saved.code) && typeof saved.token === "string") {
      return saved;
    }
  } catch {
    // The current connection can still play if browser storage is unavailable.
  }
  return null;
}

function saveSession() {
  try {
    if (session) sessionStorage.setItem(storageKey, JSON.stringify(session));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // A private browser may block storage.
  }
}

function text(id, value) {
  const node = byId(id);
  if (node.textContent !== value) node.textContent = value;
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function feedback(message = "", kind = "error") {
  const node = byId("game-feedback");
  node.hidden = !message;
  node.dataset.kind = kind;
  text("game-feedback", message);
}

function setMode(value) {
  mode = value;
  const joining = mode === "join";
  byId("create-mode").setAttribute("aria-pressed", String(mode === "create"));
  byId("bots-mode").setAttribute("aria-pressed", String(mode === "bots"));
  byId("join-mode").setAttribute("aria-pressed", String(joining));
  byId("size-field").hidden = joining;
  byId("size-field").disabled = joining;
  byId("code-field").hidden = !joining;
  codeInput.required = joining;
  codeInput.disabled = !joining;
  text("entry-submit", mode === "bots" ? "Bot odası oluştur" : byId(`${mode}-mode`).textContent);
}

function inviteUrl(code) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  if (code) url.searchParams.set("oda", code);
  return url.href;
}

function enterRoom(result) {
  session = result.session;
  room = result.state;
  saveSession();
  history.replaceState(null, "", inviteUrl(room.code));
  byId("invite-field").hidden = true;
}

function leaveRoom(message) {
  session = null;
  room = null;
  recovering = false;
  saveSession();
  history.replaceState(null, "", inviteUrl());
  feedback(message);
  render();
}

function teamName(side) {
  return room.size === 4 ? `${side + 1}. Takım` : room.players[side].name;
}

function cardName(card) {
  const suit = suits[card.at(-1)];
  const rank = card.slice(0, -1);
  return `${suit.name} ${rankNames[rank] ?? rank}`;
}

function cardFace(card, playable = false) {
  const suit = suits[card.at(-1)];
  const face = element(playable ? "button" : "div", `playing-card${suit.red ? " red-suit" : ""}`);
  const markup = byId("card-face").content.cloneNode(true);
  for (const target of markup.querySelectorAll("[data-rank]")) target.textContent = card.slice(0, -1);
  for (const target of markup.querySelectorAll("[data-suit]")) target.textContent = suit.sign;
  face.append(markup);
  face.setAttribute("aria-label", cardName(card));
  if (playable) {
    face.type = "button";
    face.dataset.card = card;
  } else {
    face.setAttribute("role", "img");
  }
  return face;
}

function renderLobby(available) {
  const slots = Array.from({ length: room.size }, (_, seat) => {
    const player = room.players.find((person) => person.seat === seat);
    const tile = element("li", `lobby-seat ${player ? `team-${seat % 2}` : "empty-seat"}`);
    const initials = player ? [...player.name][0].toLocaleUpperCase("tr-TR") : "+";
    const avatar = element("span", "seat-avatar team-marker", initials);
    avatar.setAttribute("aria-hidden", "true");
    const name = element("strong", "", player?.name ?? "Boş koltuk");
    const tags = [];
    if (player?.seat === room.seat) tags.push("Sen");
    if (player?.seat === room.host) tags.push("Oda sahibi");
    if (player?.bot) tags.push("Bot");
    if (player && !player.online) tags.push("Bağlantısı yok");
    const status = tags.join(" · ") || (player ? "Hazır" : "Davet bekliyor");
    tile.append(avatar, name, element("small", "", status));
    if (room.size === 4 && player) tile.append(element("small", "lobby-team", teamName(seat % 2)));
    return tile;
  });
  const seatList = byId("seat-list");
  seatList.dataset.size = room.size;
  seatList.replaceChildren(...slots);
  const onlinePlayers = room.players.filter((player) => player.online).length;
  text("lobby-count", `${onlinePlayers} / ${room.size} oyuncu`);
  text("lobby-title", room.ready ? "Masa hazır." : "Arkadaşlarını bekle.");
  const host = room.seat === room.host;
  text("lobby-hint", room.ready
    ? (host ? "Herkes burada. Kartları dağıtabilirsin." : "Oda sahibi oyunu başlatacak.")
    : "Oda kodunu veya davet bağlantısını arkadaşlarınla paylaş.");
  byId("start-button").hidden = !host;
  byId("start-button").disabled = !available || !room.ready;
}

function renderScores(match) {
  const scores = match.scores.map((score, side) => {
    const panel = element("div", `score-card team-${side}`);
    const label = element("div", "score-name");
    const marker = element("span", "team-marker", side === 0 ? "♠" : "♥");
    marker.setAttribute("aria-hidden", "true");
    const name = element("div");
    name.append(element("strong", "", teamName(side)));
    const sidePlayers = room.players.filter((player) => player.seat % 2 === side);
    if (room.size === 4) name.append(element("small", "", sidePlayers.map((player) => player.name).join(" · ")));
    else if (room.seat % 2 === side) name.append(element("small", "", "Sen"));
    label.append(marker, name);
    const points = element("p", "score-points");
    points.append(element("strong", "", String(score)), element("small", "", " PUAN"));
    const progress = element("span", "score-progress");
    progress.setAttribute("aria-hidden", "true");
    progress.style.width = `${Math.min(score / 101, 1) * 100}%`;
    panel.append(label, points, progress);
    return panel;
  });
  byId("scoreboard").replaceChildren(...scores);
}

function renderTable(match, available) {
  text("round-number", `EL ${String(match.round).padStart(2, "0")} · HEDEF 101`);
  text("deck-count", `Deste: ${match.deckCount} kart`);

  const positions = ["left", "across", "right"];
  const otherPlayers = room.players.filter((player) => player.seat !== room.seat);
  const seats = otherPlayers.map((player) => {
    const distance = (player.seat - room.seat + room.size) % room.size;
    const position = room.size === 2 ? "across" : positions[distance - 1];
    const seat = element("li", `table-seat seat-${position} team-${player.seat % 2}`);
    const avatar = element("span", "team-marker table-avatar", [...player.name][0].toLocaleUpperCase("tr-TR"));
    avatar.setAttribute("aria-hidden", "true");
    const info = element("div", "table-seat-info");
    const name = element("strong", "", player.name);
    name.title = player.name;
    const partner = room.size === 4 && distance === 2 ? "Eşin · " : "";
    info.append(name, element("small", "", player.online ? `${partner}${player.cards} kart` : "Çevrimdışı"));
    seat.append(avatar, info);
    if (player.seat === match.turn) seat.setAttribute("aria-current", "true");
    return seat;
  });
  byId("table-seats").replaceChildren(...seats);

  const pile = byId("table-pile");
  pile.replaceChildren(match.top ? cardFace(match.top) : element("div", "empty-pile", "♣"));
  pile.dataset.stack = String(Math.min(match.pileCount, 3));
  text("pile-caption", match.top ? `Yerde ${match.pileCount} kart` : "Masa boş");
  const move = match.lastMove;
  let moveLabel = "Kartlar dağıtıldı.";
  if (move) {
    const name = room.players[move.seat].name;
    if (move.bonus) moveLabel = `${name} ${move.bonus === 20 ? "çifte pişti" : "pişti"} yaptı! +${move.bonus} puan`;
    else if (move.taken) moveLabel = `${name}, ${cardName(move.card)} ile ${move.taken} kart aldı.`;
    else moveLabel = `${name}, ${cardName(move.card)} oynadı.`;
  }
  byId("move-text").classList.toggle("pisti-move", Boolean(move?.bonus));
  text("move-text", moveLabel);

  const ownTurn = match.turn === room.seat;
  const turnName = room.players[match.turn].name;
  const paused = !room.ready || !socket.connected || recovering || Boolean(room.closedReason);
  text("hand-owner", `${room.players[room.seat].name} · SEN`);
  text("turn-label", paused ? "Oyun duraklatıldı" : ownTurn ? "Sıra sende" : `${turnName} oynuyor`);
  byId("turn-label").classList.toggle("your-turn", ownTurn && !paused);
  text("hand-hint", !match.hand.length ? "Diğer oyuncular kartlarını bitiriyor."
    : ownTurn && !paused ? "Atmak istediğin karta dokun." : "Bu kartları yalnızca sen görürsün.");
  const hand = byId("hand-cards");
  let cards = Array.from(hand.children);
  if (cards.length !== match.hand.length || match.hand.some((card, index) => cards[index].dataset.card !== card)) {
    cards = match.hand.map((card) => cardFace(card, true));
    hand.replaceChildren(...cards);
  }
  for (const card of cards) card.disabled = !ownTurn || !available || !room.ready;
}

function renderResult(match, available) {
  const { rows, winner } = match.result;
  const host = room.seat === room.host;
  text("result-round", `EL ${match.round} · PUAN DÖKÜMÜ`);
  text("result-title", winner === null ? "El tamamlandı." : `${teamName(winner)} kazandı!`);
  const heading = element("tr");
  heading.append(...["Puan", teamName(0), teamName(1)].map((value) => {
    const cell = element("th", "", value);
    cell.scope = "col";
    return cell;
  }));
  byId("result-head").replaceChildren(heading);

  const lines = [
    ["Toplanan kart", "cards"], ["Kart puanı", "cardsScore"], ["Kart çoğunluğu", "majority"],
    ["Pişti puanı", "pisti"], ["El puanı", "total"],
  ];
  byId("result-body").replaceChildren(...lines.map(([label, key]) => {
    const row = element("tr");
    const name = element("th", "", label);
    name.scope = "row";
    row.append(name, ...rows.map((side) => element("td", "", String(side[key]))));
    return row;
  }));
  text("next-button", winner === null ? "Sonraki el" : "Tekrar oyna");
  byId("next-button").hidden = !host || Boolean(room.closedReason);
  byId("next-button").disabled = !available || !room.ready;
  text("result-hint", room.closedReason || (host
    ? "Toplam puanlar yukarıdaki tabloda."
    : "Yeni kartları oda sahibi dağıtacak."));
}

function render() {
  const connected = socket.connected && !recovering;
  const online = connected && !busy;
  byId("entrance").hidden = Boolean(room);
  byId("room").hidden = !room;
  byId("entry-submit").disabled = !online;
  text("connection-note", gameConnectionLabel(connected, connectionFailed));
  byId("connection-note").classList.toggle("is-connected", connected);
  if (!room) return;

  const match = room.match;
  const botRoom = room.players.some((player) => player.bot);
  const roomKind = room.size === 4 ? "4 KİŞİLİK · EŞLİ" : "2 KİŞİLİK OYUN";
  text("code-display", room.code);
  text("room-kind", botRoom ? `BOT ODASI · ${roomKind}` : roomKind);
  byId("invite-button").hidden = botRoom || Boolean(match);
  byId("leave-button").disabled = busy;
  byId("lobby").hidden = Boolean(match);
  byId("match-view").hidden = !match;

  const notice = room.closedReason || (!connected
    ? "Bağlantı yeniden kuruluyor. Koltuğun 2 dakika boyunca saklanır."
    : match && !room.ready ? "Bağlantısı kopan oyuncu bekleniyor. Oyun duraklatıldı." : "");
  byId("room-notice").hidden = !notice;
  text("room-notice", notice);

  const available = online && !room.closedReason;
  if (!match) {
    renderLobby(available);
    return;
  }

  renderScores(match);
  const playing = match.phase === "playing";
  byId("table").hidden = !playing;
  byId("round-panel").hidden = playing;
  if (playing) renderTable(match, available);
  else renderResult(match, available);
}

async function send(event, data, onSuccess) {
  if (!socket.connected || recovering || busy) return;
  busy = true;
  feedback();
  render();
  try {
    const result = await socket.timeout(6000).emitWithAck(`pisti:${event}`, data);
    if (result.ok) onSuccess?.(result);
    else feedback(result.message);
  } catch {
    feedback("İşlem tamamlanamadı. Bağlantını kontrol edip tekrar dene.");
  } finally {
    busy = false;
    render();
  }
}

byId("create-mode").addEventListener("click", () => { feedback(); setMode("create"); });
byId("bots-mode").addEventListener("click", () => { feedback(); setMode("bots"); });
byId("join-mode").addEventListener("click", () => { feedback(); setMode("join"); });
codeInput.addEventListener("input", () => {
  codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z2-9]/g, "");
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = byId("player-name").value.trim();
  if (!name) return feedback("Masada görünecek ismini yaz.");
  if (mode === "join") {
    const code = codeInput.value.trim().toUpperCase();
    if (!codePattern.test(code)) return feedback("Beş karakterli oda kodunu kontrol et.");
    send("join", { name, code }, enterRoom);
  } else {
    send("create", { name, size: Number(new FormData(form).get("size")), bots: mode === "bots" }, enterRoom);
  }
});

byId("invite-button").addEventListener("click", async () => {
  inviteInput.value = inviteUrl(room.code);
  try {
    await navigator.clipboard.writeText(inviteInput.value);
    feedback("Davet bağlantısı kopyalandı.", "success");
  } catch {
    byId("invite-field").hidden = false;
    inviteInput.focus();
    inviteInput.select();
    if (document.execCommand("copy")) {
      byId("invite-button").focus();
      byId("invite-field").hidden = true;
      feedback("Davet bağlantısı kopyalandı.", "success");
    } else {
      feedback("Davet bağlantısını aşağıdaki alandan kopyalayabilirsin.", "success");
    }
  }
});

byId("leave-button").addEventListener("click", () => {
  if (room.match && room.match.phase !== "finished" && !room.closedReason) {
    if (!window.confirm("Odadan çıkarsan oyun sona erer. Çıkmak istiyor musun?")) return;
  }
  if (socket.connected && !recovering) send("leave", {}, () => leaveRoom());
  else leaveRoom();
});
byId("start-button").addEventListener("click", () => send("start", {}));
byId("next-button").addEventListener("click", () => send("next", {}));
byId("hand-cards").addEventListener("click", (event) => {
  const card = event.target.closest("[data-card]");
  if (card && !card.disabled) send("play", { card: card.dataset.card });
});

socket.on("pisti:state", (state) => {
  if (session?.code !== state.code) return;
  room = state;
  render();
});
socket.on("pisti:closed", leaveRoom);
socket.on("disconnect", () => {
  recovering = Boolean(session);
  render();
});
socket.on("connect_error", (error) => {
  connectionFailed = error?.code || true;
  render();
});
socket.on("connect", async () => {
  connectionFailed = false;
  if (!session) {
    render();
    return;
  }

  recovering = true;
  render();
  const connection = socket.id;
  try {
    const result = await socket.timeout(6000).emitWithAck("pisti:resume", session);
    if (socket.id !== connection) return;
    recovering = false;
    if (result.ok) enterRoom(result);
    else leaveRoom(result.message);
  } catch {
    if (socket.id !== connection) return;
    leaveRoom("Odaya yeniden bağlanılamadı.");
  }
  render();
});

if (codePattern.test(openedCode)) {
  codeInput.value = openedCode;
  setMode("join");
}
render();
socket.connect();
