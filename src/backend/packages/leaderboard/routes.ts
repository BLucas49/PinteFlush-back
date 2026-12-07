import { Router } from "express";
import { LeaderboardController } from "./controller.js";

/** Routes protégées, montées sous /auth/leaderboard. */
export function createLeaderboardRoutes(): Router {
  const router = Router();
  const leaderboardController = new LeaderboardController();

  // GET /?to=N : 10 joueurs à partir de la position N (0 par défaut) + mon classement
  router.get("/", leaderboardController.getPage);
  // GET /fields?limit=&radius=&latitude=&longitude= : lieux des dernières parties
  router.get("/fields", leaderboardController.getFields);

  return router;
}
