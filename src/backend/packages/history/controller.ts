import { NextFunction, Response } from "express";
import { AController } from "../../core/base/Controller.js";
import { AuthenticatedRequest } from "../../core/base/AuthenticatedRequest.js";
import { getResponse } from "../../core/base/Response.js";
import { getAuthUserId } from "../../core/middleware/auth.js";
import { parseGameId, parseHistoryFilters, parseHistoryTo } from "./dto.js";
import { HistoryService } from "./service.js";

export class HistoryController extends AController {
  protected readonly service = new HistoryService();

  public getPage = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const to = parseHistoryTo(req.query.to);
      const filters = parseHistoryFilters(req.query.result, req.query.opponent);
      const page = await this.service.getPage(getAuthUserId(req), to, filters);

      res.json(getResponse(page));
    } catch (err) {
      next(err);
    }
  };

  public getOpponents = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const opponents = await this.service.getOpponents(getAuthUserId(req));

      res.json(getResponse(opponents));
    } catch (err) {
      next(err);
    }
  };

  public getGame = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const gameId = parseGameId(req.params.gameId);
      const game = await this.service.getGame(getAuthUserId(req), gameId);

      res.json(getResponse(game));
    } catch (err) {
      next(err);
    }
  };
}
