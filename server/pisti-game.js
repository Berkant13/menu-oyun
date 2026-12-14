import { randomInt } from "node:crypto";

const suits = ["S", "H", "D", "C"];
const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const rank = (card) => card.slice(0, -1);
const target = 101;

function shuffledDeck() {
  const deck = suits.flatMap((suit) => ranks.map((value) => value + suit));
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [deck[index], deck[other]] = [deck[other], deck[index]];
  }
  return deck;
}

function dealHands(match) {
  for (let offset = 0; offset < match.seats; offset += 1) {
    const seat = (match.turn + offset) % match.seats;
    match.hands[seat] = match.deck.splice(-4);
  }
}

export function newMatch(seats) {
  const match = { seats, round: 0, scores: [0, 0] };
  startRound(match);
  return match;
}

export function startRound(match) {
  match.round += 1;
  match.phase = "playing";
  match.turn = (match.round - 1) % match.seats;
  match.deck = shuffledDeck();
  match.pile = match.deck.splice(-4);
  if (rank(match.pile[3]) === "J") {
    const swap = match.deck.findIndex((card) => rank(card) !== "J");
    [match.pile[3], match.deck[swap]] = [match.deck[swap], match.pile[3]];
  }
  match.hands = Array.from({ length: match.seats }, () => []);
  match.captured = [[], []];
  match.bonuses = [0, 0];
  match.lastCapture = null;
  match.lastMove = null;
  match.result = null;
  dealHands(match);
}

function cardPoints(card) {
  if (card === "10D") return 3;
  if (card === "2C") return 2;
  return rank(card) === "A" || rank(card) === "J" ? 1 : 0;
}

function finishRound(match) {
  match.captured[match.lastCapture ?? match.turn % 2].push(...match.pile);
  match.pile = [];

  const rows = match.captured.map((cards, side) => {
    const cardsScore = cards.reduce((sum, card) => sum + cardPoints(card), 0);
    const majority = cards.length > match.captured[1 - side].length ? 3 : 0;
    const pisti = match.bonuses[side];
    return { cards: cards.length, cardsScore, majority, pisti, total: cardsScore + majority + pisti };
  });
  match.scores = match.scores.map((score, side) => score + rows[side].total);
  const [first, second] = match.scores;
  const winner = first !== second && Math.max(first, second) >= target ? Number(second > first) : null;
  match.result = { rows, winner };
  match.phase = winner === null ? "roundEnd" : "finished";
}

export function playCard(match, seat, card) {
  if (match.phase !== "playing" || match.turn !== seat) return "Şu an sıra sende değil.";
  const hand = match.hands[seat];
  const index = hand.indexOf(card);
  if (index === -1) return "Bu kart elinde yok.";

  hand.splice(index, 1);
  const lastCard = match.deck.length === 0 && match.hands.every((cards) => cards.length === 0);
  const top = match.pile.at(-1);
  const sameRank = top && rank(top) === rank(card);
  const capture = top && (sameRank || rank(card) === "J");
  const taken = capture ? match.pile.length + 1 : 0;
  const bonus = sameRank && match.pile.length === 1 && !lastCard ? (rank(card) === "J" ? 20 : 10) : 0;
  match.lastMove = { seat, card, taken, bonus };

  if (capture) {
    const side = seat % 2;
    match.captured[side].push(...match.pile, card);
    match.pile = [];
    match.bonuses[side] += bonus;
    match.lastCapture = side;
  } else {
    match.pile.push(card);
  }

  if (lastCard) {
    finishRound(match);
    return;
  }

  match.turn = (seat + 1) % match.seats;
  if (match.hands.every((cards) => cards.length === 0)) dealHands(match);
}

export function playPistiBotTurn(match, seat) {
  const hand = match.hands[seat];
  const top = match.pile.at(-1);
  const capture = top && (hand.find((card) => rank(card) === rank(top))
    ?? hand.find((card) => rank(card) === "J"));
  const card = capture ?? hand.reduce((best, candidate) => cardPoints(candidate) < cardPoints(best) ? candidate : best);
  playCard(match, seat, card);
}
