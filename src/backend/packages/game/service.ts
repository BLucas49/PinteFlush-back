import { AService } from "../../core/base/Service.js";
import {
  ConflictError,
  ForbiddenError,
  GoneError,
  InternalServerError,
  NotFoundError,
} from "../../core/types/errors.js";
import { toAvatarUrl } from "../../core/utils/avatar.js";
import { generateGameCode } from "../../core/utils/gameCode.js";
import { generateInviteToken, INVITE_TTL_MS } from "../../core/utils/invite.js";
import { isUniqueViolation } from "../../core/utils/pgErrors.js";
import {
  hashToken,
  signTableTicket,
  TABLE_TICKET_TTL_MS,
} from "../../core/utils/tokens.js";
import { Game, GameMember } from "../../db/Games/Games.model.js";
import {
  CreateGameInput,
  GameLobbyResponse,
  GameResponse,
  InvitationResponse,
  JoinGameInput,
  LobbyPlayer,
  TableTicketResponse,
} from "./dto.js";

/** Collision de code très improbable : quelques essais suffisent largement. */
const CODE_GENERATION_ATTEMPTS = 5;

const ALREADY_STARTED = "La partie a déjà commencé";
const ENDED = "Cette partie est terminée";
const FULL = "Cette partie est complète";

const toGameResponse = (game: Game): GameResponse => ({
  id: game.id,
  name: game.name,
  code: game.code,
  players: game.players,
  location: { latitude: game.location.y, longitude: game.location.x },
  createdAt: game.created_at,
  startedAt: game.started_at,
  endedAt: game.ended_at,
});

const toLobbyPlayer = (member: GameMember): LobbyPlayer => ({
  id: member.user_id,
  firstName: member.first_name,
  lastName: member.last_name,
  elo: member.elo,
  avatarUrl:
    member.avatar_updated_at === null
      ? null
      : toAvatarUrl(member.user_id, member.avatar_updated_at),
  isCreator: member.is_creator,
  joinedAt: member.joined_at,
});

export class GamesService extends AService {
  public createGame = async (
    creatorId: string,
    { name, players, location }: CreateGameInput,
  ): Promise<GameResponse> => {
    for (let attempt = 0; attempt < CODE_GENERATION_ATTEMPTS; attempt++) {
      try {
        const game = await this.rManager.Games().createWithCreator(
          {
            name,
            players,
            code: generateGameCode(),
            location: { x: location.longitude, y: location.latitude },
          },
          creatorId,
        );
        return toGameResponse(game);
      } catch (err) {
        // Code déjà utilisé par une autre partie : on en tire un autre
        if (!isUniqueViolation(err)) throw err;
      }
    }

    throw new InternalServerError("Impossible de générer un code de partie");
  };

  /** Invitation à usage unique, créée par un joueur inscrit. */
  public createInvitation = async (
    userId: string,
    code: string,
  ): Promise<InvitationResponse> => {
    const token = generateInviteToken();
    const result = await this.rManager
      .Games()
      .createInvitation(code, userId, hashToken(token), INVITE_TTL_MS);

    switch (result.status) {
      case "created":
        return { token, expiresIn: INVITE_TTL_MS / 1000 };
      case "not_found":
        throw new NotFoundError("Partie");
      case "started":
        throw new ConflictError(ALREADY_STARTED);
      case "ended":
        throw new ConflictError(ENDED);
      case "full":
        throw new ConflictError(FULL);
    }
  };

  /** Rejoindre une partie déjà rejointe n'est pas une erreur : on renvoie la partie. */
  public joinGame = async (
    userId: string,
    { token, location }: JoinGameInput,
  ): Promise<GameResponse> => {
    const result = await this.rManager
      .Games()
      .joinByInvitation(hashToken(token), userId, location);

    switch (result.status) {
      case "joined":
      case "already_joined":
        return toGameResponse(result.game);
      case "invalid_invite":
        throw new NotFoundError("Invitation");
      case "own_invite":
        throw new ConflictError(
          "C'est votre propre invitation : partagez-la à un autre joueur",
        );
      case "used_invite":
        throw new GoneError(
          "Cette invitation a déjà été utilisée : demandez-en une nouvelle",
        );
      case "expired_invite":
        throw new GoneError(
          "Cette invitation a expiré : demandez-en une nouvelle",
        );
      case "too_far":
        throw new ForbiddenError(
          "Vous êtes trop loin des autres joueurs pour rejoindre la partie",
        );
      case "started":
        throw new ConflictError(ALREADY_STARTED);
      case "ended":
        throw new ConflictError(ENDED);
      case "full":
        throw new ConflictError(FULL);
    }
  };

  /**
   * Lobby d'une partie : réservé à ses joueurs inscrits (POST /games ou /games/join).
   * Pour les autres, la partie est introuvable : le code ne révèle rien sans inscription.
   */
  public getLobby = async (
    userId: string,
    code: string,
  ): Promise<GameLobbyResponse> => {
    const { game, members } = await this.findAsMember(userId, code);
    return {
      ...toGameResponse(game),
      members: members.map(toLobbyPlayer),
    };
  };

  /** Quitter le lobby : possible tant que le créateur n'a pas lancé la partie. */
  public leaveGame = async (userId: string, code: string): Promise<void> => {
    const result = await this.rManager.Games().leaveByCode(code, userId);
    switch (result.status) {
      case "left":
        return;
      case "not_found":
        throw new NotFoundError("Partie");
      case "started":
        throw new ConflictError(ALREADY_STARTED);
      case "ended":
        throw new ConflictError(ENDED);
    }
  };

  /** Lancement par le créateur : tous les inscrits sont envoyés à la table. */
  public startGame = async (
    userId: string,
    code: string,
  ): Promise<GameLobbyResponse> => {
    const result = await this.rManager.Games().startByCode(code, userId);
    switch (result.status) {
      case "started":
        return this.getLobby(userId, code);
      case "not_found":
        throw new NotFoundError("Partie");
      case "not_creator":
        throw new ForbiddenError("Seul l'hôte peut lancer la partie");
      case "not_enough_players":
        throw new ConflictError("Il faut au moins 2 joueurs pour lancer");
      case "ended":
        throw new ConflictError(ENDED);
    }
  };

  /** Ticket d'accès à la table, pour un inscrit d'une partie lancée et non terminée. */
  public getTableTicket = async (
    userId: string,
    code: string,
  ): Promise<TableTicketResponse> => {
    const { game } = await this.findAsMember(userId, code);
    if (game.ended_at !== null) throw new ConflictError(ENDED);
    if (game.started_at === null) {
      throw new ConflictError("L'hôte n'a pas encore lancé la partie");
    }
    return {
      token: signTableTicket({ userId, code: game.code }),
      expiresIn: TABLE_TICKET_TTL_MS / 1000,
    };
  };

  private findAsMember = async (
    userId: string,
    code: string,
  ): Promise<{ game: Game; members: GameMember[] }> => {
    const games = this.rManager.Games();
    const game = await games.findByCode(code);
    if (game === null) throw new NotFoundError("Partie");

    const members = await games.findMembers(game.id);
    if (!members.some((m) => m.user_id === userId)) {
      throw new NotFoundError("Partie");
    }
    return { game, members };
  };
}
