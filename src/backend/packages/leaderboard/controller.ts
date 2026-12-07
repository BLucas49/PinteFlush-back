import { NextFunction, Response } from "express";
import { AController } from "../../core/base/Controller.js";
import { AuthenticatedRequest } from "../../core/base/AuthenticatedRequest.js";
import { getResponse } from "../../core/base/Response.js";
import { getAuthUserId } from "../../core/middleware/auth.js";
import { parseFieldsQuery, parseLeaderboardTo } from "./dto.js";
import { LeaderboardService } from "./service.js";

export class LeaderboardController extends AController {
  protected readonly service = new LeaderboardService();

  public getPage = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const to = parseLeaderboardTo(req.query.to);
      const page = await this.service.getPage(getAuthUserId(req), to);

      res.json(getResponse(page));
    } catch (err) {
      next(err);
    }
  };

  public getFields = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const filter = parseFieldsQuery(req.query);
      const fields = await this.service.getPlayingFields(filter);

      res.json(getResponse(fields));
    } catch (err) {
      next(err);
    }
  };
}
