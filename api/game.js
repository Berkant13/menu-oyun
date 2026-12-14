import { hostedAction } from "../server/hosted-game-rooms.js";
import { redisRoomStore } from "../server/redis-room-store.js";

export default async function gameApi(request, response) {
  function reply(status, result) {
    response.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(JSON.stringify(result));
  }

  if (request.method !== "GET" && request.method !== "POST") {
    return reply(405, { ok: false });
  }
  const store = redisRoomStore();
  if (!store) return reply(503, { ok: false, code: "rooms_not_configured" });
  try {
    if (request.method === "GET") {
      await store.ping();
      return reply(200, { ok: true });
    }
    const input = typeof request.body === "string" ? JSON.parse(request.body) : request.body;
    if (!input || typeof input !== "object") return reply(400, { ok: false, message: "Geçersiz oyun isteği." });
    return reply(200, await hostedAction(store, input));
  } catch {
    return reply(503, { ok: false, code: "rooms_unavailable" });
  }
}
