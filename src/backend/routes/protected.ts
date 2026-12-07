import { Router } from "express";
import { createUserRoutes } from "../packages/user/routes.js";
import { createGameRoutes } from "../packages/game/routes.js";
import { createLeaderboardRoutes } from "../packages/leaderboard/routes.js";
import { createHistoryRoutes } from "../packages/history/routes.js";

/** Routes accessibles uniquement aux utilisateurs authentifiés (montées derrière requireAuth). */
export function createProtectedRouter(): Router {
  const router = Router();

  router.use("/user", createUserRoutes());
  router.use("/games", createGameRoutes());
  router.use("/leaderboard", createLeaderboardRoutes());
  router.use("/history", createHistoryRoutes());

  return router;
}
