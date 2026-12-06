import { NextFunction, Response } from "express";
import { AController } from "../../core/base/Controller.js";
import { AuthenticatedRequest } from "../../core/base/AuthenticatedRequest.js";
import { getResponse } from "../../core/base/Response.js";
import { getAuthUserId } from "../../core/middleware/auth.js";
import { parseCreateGameInput, parseJoinGameInput } from "./dto.js";
import { GamesService } from "./service.js";

export class GameController extends AController {
  protected readonly service = new GamesService();

  public create = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const input = parseCreateGameInput(req.body);
      const game = await this.service.createGame(getAuthUserId(req), input);

      res.status(201).json(getResponse(game, "Partie créée"));
    } catch (err) {
      next(err);
    }
  };

  public join = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const input = parseJoinGameInput(req.body);
      const game = await this.service.joinGame(getAuthUserId(req), input);

      res.json(getResponse(game, "Partie rejointe"));
    } catch (err) {
      next(err);
    }
  };
}
