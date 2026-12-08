import { NextFunction, Response } from "express";
import { AController } from "../../core/base/Controller.js";
import { AuthenticatedRequest } from "../../core/base/AuthenticatedRequest.js";
import { getResponse } from "../../core/base/Response.js";
import { getAuthUserId } from "../../core/middleware/auth.js";
import {
  parseCreateGameInput,
  parseGameCode,
  parseJoinGameInput,
} from "./dto.js";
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

  public getLobby = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const code = parseGameCode(req.params.code);
      const lobby = await this.service.getLobby(getAuthUserId(req), code);

      res.json(getResponse(lobby));
    } catch (err) {
      next(err);
    }
  };

  public leave = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const code = parseGameCode(req.params.code);
      await this.service.leaveGame(getAuthUserId(req), code);

      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };

  public start = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const code = parseGameCode(req.params.code);
      const lobby = await this.service.startGame(getAuthUserId(req), code);

      res.json(getResponse(lobby, "Partie lancée"));
    } catch (err) {
      next(err);
    }
  };

  public ticket = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const code = parseGameCode(req.params.code);
      const ticket = await this.service.getTableTicket(
        getAuthUserId(req),
        code,
      );

      res.json(getResponse(ticket));
    } catch (err) {
      next(err);
    }
  };

  public invite = async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const code = parseGameCode(req.params.code);
      const invitation = await this.service.createInvitation(
        getAuthUserId(req),
        code,
      );

      res.status(201).json(getResponse(invitation, "Invitation créée"));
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
