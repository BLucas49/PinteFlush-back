import { Router } from "express";
import { HistoryController } from "./controller.js";

/** Routes protégées, montées sous /auth/history. */
export function createHistoryRoutes(): Router {
  const router = Router();
  const historyController = new HistoryController();

  // GET /?to=N : 5 de mes parties terminées à partir de la position N (0 par défaut)
  router.get("/", historyController.getPage);
  // GET /opponents : les joueurs que j'ai affrontés ("/opponents" avant "/:gameId")
  router.get("/opponents", historyController.getOpponents);
  // GET /:gameId : une partie terminée (mon résultat si j'y ai joué)
  router.get("/:gameId", historyController.getGame);

  return router;
}
