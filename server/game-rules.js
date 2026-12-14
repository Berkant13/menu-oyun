import { newMatch, playCard, startRound } from "./pisti-game.js";
import { discardTile, drawTile, newOkey, okeyView, startOkeyRound } from "./okey-game.js";

function pistiView(match, seat) {
  return {
    phase: match.phase,
    round: match.round,
    scores: match.scores,
    turn: match.turn,
    hand: match.hands[seat],
    deckCount: match.deck.length,
    pileCount: match.pile.length,
    top: match.pile.at(-1) ?? null,
    lastMove: match.lastMove,
    result: match.result,
  };
}

export const games = {
  pisti: {
    sizes: [2, 4],
    create: newMatch,
    next: startRound,
    view: pistiView,
    moves: {
      play: (match, seat, data) => playCard(match, seat, data?.card),
    },
  },
  okey: {
    sizes: [4],
    create: newOkey,
    next: startOkeyRound,
    view: okeyView,
    moves: {
      draw: (match, seat, data) => drawTile(match, seat, data?.source),
      discard: (match, seat, data) => discardTile(match, seat, data?.tile),
      finish: (match, seat, data) => discardTile(match, seat, data?.tile, true),
    },
  },
};
