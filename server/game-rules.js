import { newMatch, playCard, playPistiBotTurn, startRound } from "./pisti-game.js";
import { discardTile, drawTile, newOkey, okeyView, playOkeyBotTurn, startOkeyRound } from "./okey-game.js";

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
    botTurn: playPistiBotTurn,
    moves: {
      play: (match, seat, data) => playCard(match, seat, data?.card),
    },
  },
  okey: {
    sizes: [4],
    create: newOkey,
    next: startOkeyRound,
    view: okeyView,
    botTurn: playOkeyBotTurn,
    moves: {
      draw: (match, seat, data) => drawTile(match, seat, data?.source),
      discard: (match, seat, data) => discardTile(match, seat, data?.tile),
      finish: (match, seat, data) => discardTile(match, seat, data?.tile, true),
    },
  },
};

export function fillBotSeats(room) {
  for (let seat = room.players.length; seat < room.size; seat += 1) {
    room.players.push({ seat, name: `Bot ${seat}`, bot: true });
  }
}

export function playBotTurns(room) {
  const { match, players } = room;
  const { botTurn } = games[room.game];
  // Resolve the bot seats before saving or broadcasting the human player's action.
  for (let turns = 0; turns < room.size - 1 && match.phase === "playing"; turns += 1) {
    const player = players[match.turn];
    if (!player.bot) break;
    botTurn(match, player.seat);
  }
}
