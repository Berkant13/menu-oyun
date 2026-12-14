import { hostedOnlineWindow, maxListedRooms, openRoomHost } from "./public-rooms.js";

const roomTtl = 2 * 60 * 60;
const saveRoom = `
if (redis.call("GET", KEYS[1]) or "") ~= ARGV[1] then return 0 end
if ARGV[2] == "" then
  redis.call("DEL", KEYS[1])
else
  redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])
end
if #KEYS == 2 then
  local index = KEYS[2]
  local now = tonumber(ARGV[5])
  local deadline = tonumber(ARGV[6])
  if deadline > now then
    redis.call("ZREMRANGEBYSCORE", index, "-inf", now)
    redis.call("ZADD", index, deadline, ARGV[4])
    redis.call("EXPIRE", index, ARGV[3])
  else
    redis.call("ZREM", index, ARGV[4])
  end
end
return 1`;

export function redisRoomStore() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  const namespace = `duman:${process.env.VERCEL_ENV || "local"}`;
  const key = (code) => `${namespace}:room:${code}`;
  const roomIndex = (game) => `${namespace}:public-rooms:${game}`;
  async function command(...args) {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error("Oda deposuna ulaşılamadı.");
    const data = await response.json();
    if (data.error) throw new Error("Oda deposu isteği başarısız.");
    return data.result;
  }

  async function save(code, snapshot, room) {
    const keys = [key(code)];
    const args = [snapshot ?? "", room ? JSON.stringify(room) : "", roomTtl];
    const indexed = room ?? JSON.parse(snapshot);
    if (indexed.isPublic === true) {
      const host = openRoomHost(room);
      keys.push(roomIndex(indexed.game));
      args.push(code, Date.now(), host ? host.seenAt + hostedOnlineWindow : 0);
    }
    return await command("EVAL", saveRoom, keys.length, ...keys, ...args) === 1;
  }

  return {
    ping: () => command("PING"),
    load: (code) => command("GET", key(code)),
    async publicRooms(game) {
      const codes = await command("ZREVRANGEBYSCORE", roomIndex(game), "+inf", `(${Date.now()}`, "LIMIT", 0, maxListedRooms);
      if (!codes.length) return [];
      const snapshots = await command("MGET", ...codes.map(key));
      return snapshots.filter(Boolean).map((snapshot) => JSON.parse(snapshot));
    },
    async create(code, room) {
      if (room.isPublic === true) return save(code, null, room);
      return await command("SET", key(code), JSON.stringify(room), "EX", roomTtl, "NX") === "OK";
    },
    replace: save,
  };
}
