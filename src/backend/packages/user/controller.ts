import { NextFunction, Request, Response } from "express";
import { AController } from "../../core/base/Controller.js";
import { AuthenticatedRequest } from "../../core/base/AuthenticatedRequest.js";
import { getResponse } from "../../core/base/Response.js";
import { getAuthUserId } from "../../core/middleware/auth.js";
import { clearAuthCookies } from "../../core/utils/cookies.js";
import { assertUuid } from "../../core/utils/validation.js";
import {
  parseAvatarInput,
  parseDeleteAccountInput,
  parseUpdateProfileInput,
} from "./dto.js";
import { UsersService } from "./service.js";

export class UserController extends AController {
  protected readonly service = new UsersService();

  public getMe = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const requesterId = getAuthUserId(req);
      const profile = await this.service.getProfile(requesterId, requesterId);

      res.json(getResponse(profile));
    } catch (err) {
      next(err);
    }
  };

  public updateMe = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const input = parseUpdateProfileInput(req.body);
      const profile = await this.service.updateProfile(
        getAuthUserId(req),
        input,
      );

      res.json(getResponse(profile, "Profil mis à jour"));
    } catch (err) {
      next(err);
    }
  };

  /** Supprime le compte et ferme la session (cookies effacés). */
  public deleteMe = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const input = parseDeleteAccountInput(req.body);
      await this.service.deleteAccount(getAuthUserId(req), input);

      clearAuthCookies(res);
      res.sendStatus(204);
    } catch (err) {
      next(err);
    }
  };

  public putAvatar = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const avatar = parseAvatarInput(req.body);
      const profile = await this.service.setAvatar(getAuthUserId(req), avatar);

      res.json(getResponse(profile, "Avatar mis à jour"));
    } catch (err) {
      next(err);
    }
  };

  public deleteAvatar = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const profile = await this.service.deleteAvatar(getAuthUserId(req));

      res.json(getResponse(profile, "Avatar supprimé"));
    } catch (err) {
      next(err);
    }
  };

  public getById = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const userId = assertUuid(req.params.id);
      const profile = await this.service.getProfile(userId, getAuthUserId(req));

      res.json(getResponse(profile));
    } catch (err) {
      next(err);
    }
  };

  /** Route publique : les composants Image natifs n'envoient pas les cookies de session. */
  public getAvatar = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const userId = assertUuid(req.params.id);
      const avatar = await this.service.getAvatar(userId);

      res
        .type(avatar.mime_type)
        .set("X-Content-Type-Options", "nosniff") // interdit au navigateur d'utiliser un autre type que celui annoncé
        // L'URL versionnée (?v=) change à chaque nouvel avatar
        .set(
          "Cache-Control",
          req.query.v === undefined
            ? "no-cache"
            : "public, max-age=31536000, immutable",
        )
        .send(avatar.data);
    } catch (err) {
      next(err);
    }
  };
}
