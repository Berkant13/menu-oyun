import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import sirv from "sirv";
import { attachGames } from "./game-rooms.js";

const dist = fileURLToPath(new URL("../dist", import.meta.url));
if (["index.html", "pisti.html", "okey.html"].some((file) => !existsSync(`${dist}/${file}`))) {
  console.error("Önce npm run build ile siteyi derle.");
  process.exit(1);
}

const serve = sirv(dist, { etag: true });
const server = createServer((request, response) => {
  serve(request, response, () => {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Sayfa bulunamadı.");
  });
});

attachGames(server);
const port = Number(process.env.PORT || 3000);
server.listen(port, "0.0.0.0", () => {
  console.log(`Duman Burger: http://localhost:${server.address().port}`);
});
