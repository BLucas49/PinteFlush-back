import { Router } from "express";
import { GameController } from "./controller.js";

/** Routes protégées, montées sous /auth/games. */
export function createGameRoutes(): Router {
  const router = Router();
  const gameController = new GameController();

  router.post("/", gameController.create);
  router.post("/join", gameController.join);
  router.get("/:code", gameController.getLobby);
  router.post("/:code/invitations", gameController.invite);
  router.post("/:code/leave", gameController.leave);
  router.post("/:code/start", gameController.start);
  router.post("/:code/ticket", gameController.ticket);

  return router;
}
