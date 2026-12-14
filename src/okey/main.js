import { io } from "socket.io-client";
import "../style.css";
import "../pisti/style.css";
import "./style.css";

const byId = (id) => document.getElementById(id);
const socket = io({ autoConnect: false, timeout: 6000 });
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

let session = readSession();
let room = null;
let order = Array.isArray(session?.order) ? [...new Set(session.order)] : [];
let orderRound = session?.round ?? 0;
let selected = null;
let joining = codePattern.test(invitedCode);
let busy = false;
let recovering = Boolean(session);
let failedConnection = false;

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
  const active = room?.match?.phase === "playing" ? "action-feedback" : "feedback";
  for (const id of ["feedback", "action-feedback"]) {
    const box = byId(id);
    box.hidden = id !== active || !message;
    text(id, id === active ? message : "");
    box.dataset.kind = kind;
  }
}

function setMode(value) {
  joining = value;
  byId("create-mode").setAttribute("aria-pressed", String(!joining));
  byId("join-mode").setAttribute("aria-pressed", String(joining));
  byId("room-size").hidden = joining;
  byId("code-field").hidden = !joining;
  codeField.required = joining;
  codeField.disabled = !joining;
  text("entry-submit", joining ? "Odaya katıl" : "Oda oluştur");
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
      : seat === room.host ? "Oda sahibi" : seat === room.seat ? "Sen" : "Hazır";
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

function renderPlayers(match) {
  const seats = room.players.map((player) => {
    const seat = element("li", "okey-seat");
    const label = element("div");
    label.append(element("strong", "", player.name));
    const note = player.online ? `${player.cards} taş` : "Çevrimdışı";
    label.append(element("small", "", player.seat === room.seat ? `Sen · ${note}` : note));
    seat.append(label, element("span", "okey-points", `${match.scores[player.seat]} puan`));
    if (match.phase === "playing" && match.turn === player.seat) seat.setAttribute("aria-current", "true");
    return seat;
  });
  byId("players").replaceChildren(...seats);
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
  byId("discard-button").disabled = !drawing || match.discard === null;
  byId("indicator").replaceChildren(tileFace(match.indicator, match.joker));
  byId("wild-tile").replaceChildren(tileFace(match.joker, match.joker));
  byId("open-discard").replaceChildren(match.discard === null
    ? element("span", "okey-tile blank-tile", "—") : tileFace(match.discard, match.joker));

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
  text("connection-note", connected ? "Bağlantı hazır"
    : failedConnection ? "Oyun sunucusuna ulaşılamıyor. Yeniden deneniyor…" : "Oyun sunucusuna bağlanılıyor…");
  byId("connection-note").classList.toggle("is-connected", connected);
  if (!room) return;

  const match = room.match;
  const available = connected && !busy && !room.closedReason;
  text("code-display", room.code);
  byId("invite-button").hidden = Boolean(match);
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
  renderPlayers(match);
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

byId("create-mode").addEventListener("click", () => { feedback(); setMode(false); });
byId("join-mode").addEventListener("click", () => { feedback(); setMode(true); });
codeField.addEventListener("input", () => {
  codeField.value = codeField.value.toUpperCase().replace(/[^A-Z2-9]/g, "");
});
byId("entry-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = byId("player-name").value.trim();
  if (!name) return feedback("Masada görünecek ismini yaz.");
  const code = codeField.value.toUpperCase();
  if (joining && !codePattern.test(code)) return feedback("Beş karakterli oda kodunu kontrol et.");
  request(joining ? "join" : "create", { name, code }, enterRoom);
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
byId("discard-button").addEventListener("click", () => request("draw", { source: "discard" }));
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
socket.on("connect_error", () => { failedConnection = true; render(); });
socket.on("connect", async () => {
  failedConnection = false;
  if (!session) return render();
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

if (joining) codeField.value = invitedCode;
setMode(joining);
render();
socket.connect();
