import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { attachGames } from "./server/game-rooms.js";

function addGameServer(server) {
  if (server.httpServer) attachGames(server.httpServer);
}

export default defineConfig({
  plugins: [{
    name: "game-rooms",
    configureServer: addGameServer,
    configurePreviewServer: addGameServer,
  }],
  build: {
    rolldownOptions: {
      input: {
        menu: fileURLToPath(new URL("./index.html", import.meta.url)),
        pisti: fileURLToPath(new URL("./pisti.html", import.meta.url)),
        okey: fileURLToPath(new URL("./okey.html", import.meta.url)),
      },
    },
  },
});
