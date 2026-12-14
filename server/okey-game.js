import { randomInt } from "node:crypto";

const size = 4;
const tileTypes = 52;
const fakeJoker = 104;
const typeOf = (tile) => tile % tileTypes;
const isJoker = (tile, joker) => tile < fakeJoker && typeOf(tile) === joker;
const naturalType = (tile, joker) => tile >= fakeJoker ? joker : typeOf(tile);

function shuffledTiles() {
  const tiles = Array.from({ length: 106 }, (_, index) => index);
  for (let index = tiles.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [tiles[index], tiles[other]] = [tiles[other], tiles[index]];
  }
  return tiles;
}

export function newOkey() {
  const match = { round: 0, first: randomInt(size), scores: Array(size).fill(20) };
  startOkeyRound(match);
  return match;
}

export function startOkeyRound(match) {
  const tiles = shuffledTiles();
  const indicator = tiles.splice(tiles.findIndex((tile) => tile < fakeJoker), 1)[0];
  const type = typeOf(indicator);
  match.joker = Math.floor(type / 13) * 13 + (type % 13 + 1) % 13;
  match.indicator = indicator;
  match.turn = (match.first + match.round) % size;
  match.round += 1;
  match.hands = Array.from({ length: size }, (_, seat) => tiles.splice(0, seat === match.turn ? 15 : 14));
  match.stock = tiles;
  match.discards = Array.from({ length: size }, () => []);
  match.phase = "playing";
  match.step = "discard";
  match.lastMove = null;
  match.result = null;
}

function previousDiscard(match) {
  return match.discards[(match.turn + size - 1) % size];
}

function turnError(match, seat, step) {
  if (match.phase !== "playing" || match.turn !== seat) return "Şu an sıra sende değil.";
  if (match.step !== step) return step === "draw" ? "Önce elinden bir taş at." : "Önce bir taş çek.";
}

export function drawTile(match, seat, source) {
  const message = turnError(match, seat, "draw");
  if (message) return message;
  if (source !== "stock" && source !== "discard") return "Bir taş kaynağı seç.";
  const tile = (source === "stock" ? match.stock : previousDiscard(match)).pop();
  if (tile === undefined) {
    if (source === "discard") return "Alabileceğin açık taş yok.";
    finishOkeyRound(match, null);
    return;
  }
  match.hands[seat].push(tile);
  match.step = "discard";
  match.lastMove = { kind: "draw", seat, source };
}

export function discardTile(match, seat, tile, finish = false) {
  const message = turnError(match, seat, "discard");
  if (message) return message;
  const hand = match.hands[seat];
  const index = hand.indexOf(tile);
  if (index === -1) return "Bu taş elinde yok.";

  if (finish) {
    const completed = winningGroups(hand.filter((_, position) => position !== index), match.joker);
    if (!completed) return "Kalan 14 taş geçerli perlere veya yedi çifte ayrılmıyor.";
    hand.splice(index, 1);
    match.discards[seat].push(tile);
    finishOkeyRound(match, seat, completed, tile);
    return;
  }

  hand.splice(index, 1);
  match.discards[seat].push(tile);
  match.lastMove = { kind: "discard", seat, tile };
  match.turn = (seat + 1) % size;
  match.step = "draw";
}

function tileSupport(tile, others, joker) {
  if (isJoker(tile, joker)) return Infinity;
  const type = naturalType(tile, joker);
  return others.filter((other) => {
    if (isJoker(other, joker)) return false;
    const otherType = naturalType(other, joker);
    const sameNumber = type % 13 === otherType % 13;
    const nearInColor = Math.floor(type / 13) === Math.floor(otherType / 13) && Math.abs(type - otherType) <= 2;
    return sameNumber || nearInColor;
  }).length;
}

export function playOkeyBotTurn(match, seat) {
  if (match.step === "draw") {
    drawTile(match, seat, "stock");
    if (match.phase !== "playing") return;
  }

  const hand = match.hands[seat];
  let discard = hand[0];
  let leastSupport = Infinity;
  for (const tile of hand) {
    const rest = hand.filter((other) => other !== tile);
    if (winningGroups(rest, match.joker)) {
      discardTile(match, seat, tile, true);
      return;
    }
    const support = tileSupport(tile, rest, match.joker);
    if (support < leastSupport) {
      leastSupport = support;
      discard = tile;
    }
  }
  discardTile(match, seat, discard);
}

function finishOkeyRound(match, winner, completed, tile) {
  const withJoker = winner !== null && isJoker(tile, match.joker);
  const penalty = winner === null ? 0 : 2 * (withJoker ? 2 : 1) * (completed.pairs ? 2 : 1);
  match.scores = match.scores.map((score, seat) => seat === winner ? score : Math.max(0, score - penalty));
  match.phase = match.scores.includes(0) ? "finished" : "roundEnd";
  match.result = { winner, penalty, withJoker, groups: completed?.groups ?? [], pairs: completed?.pairs ?? false };
}

export function okeyView(match, seat) {
  return {
    phase: match.phase,
    step: match.step,
    round: match.round,
    scores: match.scores,
    turn: match.turn,
    hand: match.hands[seat],
    stockCount: match.stock.length,
    discard: previousDiscard(match).at(-1) ?? null,
    discards: match.discards.map((pile) => pile.at(-1) ?? null),
    indicator: match.indicator,
    joker: match.joker,
    lastMove: match.lastMove,
    result: match.result,
  };
}

function meldPatterns() {
  const patterns = [];
  for (let number = 0; number < 13; number += 1) {
    const sameValue = Array.from({ length: 4 }, (_, color) => color * 13 + number);
    patterns.push(sameValue, ...sameValue.map((_, skip) => sameValue.filter((_, color) => color !== skip)));
  }
  for (let color = 0; color < 4; color += 1) {
    for (let first = 0; first <= 11; first += 1) {
      const last = first === 0 ? 12 : 13;
      for (let end = first + 2; end <= last; end += 1) {
        patterns.push(Array.from({ length: end - first + 1 }, (_, offset) => color * 13 + (first + offset) % 13));
      }
    }
  }
  return patterns;
}

const patterns = meldPatterns();

export function winningGroups(hand, joker) {
  if (hand.length !== 14) return null;
  const naturals = Array.from({ length: tileTypes }, () => []);
  const wild = [];
  for (const [index, tile] of hand.entries()) {
    if (isJoker(tile, joker)) wild.push(index);
    else naturals[naturalType(tile, joker)].push(index);
  }

  const singletons = naturals.filter((copies) => copies.length === 1);
  if (singletons.length <= wild.length) {
    const groups = naturals.filter((copies) => copies.length === 2).map((copies) => copies.map((index) => hand[index]));
    singletons.forEach(([index], position) => groups.push([hand[index], hand[wild[position]]]));
    if (wild.length - singletons.length === 2) groups.push(wild.map((index) => hand[index]));
    if (groups.length === 7) return { pairs: true, groups };
  }

  const candidates = new Map();
  for (const pattern of patterns) {
    if (pattern.filter((type) => !naturals[type].length).length > wild.length) continue;
    let partial = [{ mask: 0, tiles: [] }];
    for (const type of pattern) {
      const available = [...naturals[type], ...wild];
      partial = partial.flatMap(({ mask, tiles }) => available
        .filter((index) => !(mask & (1 << index)))
        .map((index) => ({ mask: mask | (1 << index), tiles: [...tiles, hand[index]] })));
    }
    for (const group of partial) candidates.set(group.mask, group.tiles);
  }

  const groupsByTile = hand.map((_, index) => [...candidates].filter(([mask]) => mask & (1 << index)));
  const failed = new Set();
  function partition(remaining) {
    if (!remaining) return [];
    if (failed.has(remaining)) return null;
    const first = 31 - Math.clz32(remaining & -remaining);
    for (const [mask, tiles] of groupsByTile[first]) {
      if ((remaining & mask) !== mask) continue;
      const rest = partition(remaining ^ mask);
      if (rest) return [tiles, ...rest];
    }
    failed.add(remaining);
    return null;
  }

  const groups = partition((1 << hand.length) - 1);
  return groups ? { pairs: false, groups } : null;
}
