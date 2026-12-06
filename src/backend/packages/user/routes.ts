import express, { Router } from "express";
import { UserController } from "./controller.js";
import { AVATAR_MAX_BYTES, AVATAR_MIME_TYPES } from "./dto.js";

/** Routes protégées, montées sous /auth/user. */
export function createUserRoutes(): Router {
  const router = Router();
  const userController = new UserController();

  // "/me" doit être déclaré avant "/:id"
  router.get("/me", userController.getMe);
  router.patch("/me", userController.updateMe);
  router.delete("/me", userController.deleteMe);
  // Image envoyée en binaire brut : le parser JSON global (100 ko) ne la lit pas
  router.put(
    "/me/avatar",
    express.raw({ type: [...AVATAR_MIME_TYPES], limit: AVATAR_MAX_BYTES }),
    userController.putAvatar,
  );
  router.delete("/me/avatar", userController.deleteAvatar);
  router.get("/:id", userController.getById);

  return router;
}

/** Routes publiques des utilisateurs. */
export function createPublicUserRoutes(): Router {
  const router = Router();
  const userController = new UserController();

  router.get("/avatars/:id", userController.getAvatar);

  return router;
}
