import { defineServer, defineRoom, createRouter } from "colyseus";
import { playground } from "@colyseus/playground";
import { GameRoom } from "./rooms/GameRoom.js";
import { InitApi } from "./backend/core/config/config.js";
import { createAppRoutes } from "./backend/routes/default.js";

export interface ServerOptions {
  /** Bandeau Colyseus au démarrage (coupé dans les tests). */
  greet?: boolean;
}

/** Serveur complet : rooms Colyseus et API REST Express sous /api. */
export function createServer({ greet = true }: ServerOptions = {}) {
  return defineServer({
    greet,

    rooms: {
      // Une room par partie : le client rejoint avec joinOrCreate("game_room", { code })
      game_room: defineRoom(GameRoom).filterBy(["code"]),
    },

    routes: createRouter({
      ...playground({ prefix: "/playground" }),
    }),

    express: (app) => {
      InitApi();

      app.disable("x-powered-by");
      app.use("/api", createAppRoutes());
    },
  });
}
