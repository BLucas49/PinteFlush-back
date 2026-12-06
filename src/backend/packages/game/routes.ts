import { Router } from "express";
import { GameController } from "./controller.js";

/** Routes protégées, montées sous /auth/games. */
export function createGameRoutes(): Router {
  const router = Router();
  const gameController = new GameController();

  router.post("/", gameController.create);
  router.post("/join", gameController.join);

  return router;
}
