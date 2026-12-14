export const hostedOnlineWindow = 20_000;
export const maxListedRooms = 30;
export const publicRoomUnavailable = "Bu oda doldu veya artık katılıma açık değil.";

export function openRoomHost(room) {
  if (room?.isPublic !== true || room.closedReason || room.match || room.players.length >= room.size) return null;
  return room.players.find((player) => player.seat === room.host) ?? null;
}

export function publicRoomSummary(room, isOnline) {
  const host = openRoomHost(room);
  if (!host || !isOnline(host)) return null;
  return { code: room.code, hostName: host.name, playerCount: room.players.length, size: room.size };
}
