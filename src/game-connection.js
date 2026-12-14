import { io } from "socket.io-client";

const apiUrl = import.meta.env.VITE_GAME_API;

export function createGameConnection(game) {
  return apiUrl ? new HostedGameConnection(game) : io({ autoConnect: false, timeout: 6000 });
}

export function gameConnectionLabel(connected, failure) {
  if (connected) return "Bağlantı hazır";
  if (failure === "rooms_not_configured") return "Oyun odaları için Vercel’de Redis bağlantısı henüz kurulmamış.";
  if (failure === "rooms_unavailable") return "Oda deposuna ulaşılamıyor. Yeniden deneniyor…";
  return failure ? "Oyun sunucusuna ulaşılamıyor. Yeniden deneniyor…" : "Oyun sunucusuna bağlanılıyor…";
}

class HostedGameConnection {
  connected = false;
  id = undefined;
  session = null;
  listeners = new Map();
  operations = Promise.resolve();
  lastState = "";

  constructor(game) {
    this.game = game;
  }

  on(event, listener) {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
  }

  notify(event, value) {
    for (const listener of this.listeners.get(event) ?? []) listener(value);
  }

  // An action and a snapshot must not overtake one another in this browser.
  enqueue(operation) {
    const result = this.operations.then(operation);
    this.operations = result.catch(() => {});
    return result;
  }

  async fetchGame(action, data, session, ms) {
    const request = action ? {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ game: this.game, action, client: this.id, data, session }),
    } : {};
    const response = await fetch(apiUrl, { ...request, cache: "no-store", signal: AbortSignal.timeout(ms) });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error("Oyun sunucusuna ulaşılamadı.");
      error.code = result.code;
      throw error;
    }
    return result;
  }

  stateChanged(state) {
    const snapshot = JSON.stringify(state);
    if (snapshot === this.lastState) return;
    this.lastState = snapshot;
    this.notify(`${this.game}:state`, state);
  }

  disconnected(error) {
    const wasConnected = this.connected;
    this.connected = false;
    this.id = undefined;
    if (wasConnected) this.notify("disconnect");
    this.notify("connect_error", error);
  }

  timeout(ms) {
    return {
      emitWithAck: (event, data) => this.enqueue(async () => {
        if (!this.connected) throw new Error("Bağlantı kapalı.");
        const action = event.slice(this.game.length + 1);
        try {
          const result = await this.fetchGame(action, data, action === "resume" ? data : this.session, ms);
          if (result.session) {
            this.session = result.session;
            this.lastState = "";
          } else if (action === "leave" || (action === "resume" && !result.ok)) {
            this.session = null;
          } else if (result.state) {
            this.stateChanged(result.state);
          }
          return result;
        } catch (error) {
          this.disconnected(error);
          throw error;
        }
      }),
    };
  }

  connect() {
    this.enqueue(() => this.poll()).catch(() => {});
  }

  async poll() {
    let delay = 1400;
    try {
      if (!this.connected) {
        await this.fetchGame(null, null, null, 5000);
        this.id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
        this.connected = true;
        this.notify("connect");
      } else if (this.session) {
        const result = await this.fetchGame("state", null, this.session, 5000);
        if (result.ok) this.stateChanged(result.state);
        else if (result.code !== "room_busy") {
          this.session = null;
          this.lastState = "";
          this.notify(`${this.game}:closed`, result.message);
        }
      }
    } catch (error) {
      this.disconnected(error);
      if (error.code === "rooms_not_configured") return;
      delay = 4500;
    }
    window.setTimeout(() => this.enqueue(() => this.poll()).catch(() => {}), delay);
  }
}
