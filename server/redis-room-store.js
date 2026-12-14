const roomTtl = 2 * 60 * 60;
const replaceRoom = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
if ARGV[2] == "" then
  redis.call("DEL", KEYS[1])
else
  redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])
end
return 1`;

export function redisRoomStore() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  const key = (code) => `duman:${process.env.VERCEL_ENV || "local"}:room:${code}`;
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

  return {
    ping: () => command("PING"),
    load: (code) => command("GET", key(code)),
    async create(code, room) {
      return await command("SET", key(code), JSON.stringify(room), "EX", roomTtl, "NX") === "OK";
    },
    async replace(code, snapshot, room) {
      return await command("EVAL", replaceRoom, 1, key(code), snapshot, room ? JSON.stringify(room) : "", roomTtl) === 1;
    },
  };
}
