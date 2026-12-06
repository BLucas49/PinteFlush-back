import { AService } from "../../core/base/Service.js";
import { InternalServerError } from "../../core/types/errors.js";
import { generateGameCode } from "../../core/utils/gameCode.js";
import { isUniqueViolation } from "../../core/utils/pgErrors.js";
import { Game } from "../../db/Games/Games.model.js";
import { CreateGameInput, GameResponse } from "./dto.js";

/** Collision de code très improbable : quelques essais suffisent largement. */
const CODE_GENERATION_ATTEMPTS = 5;

const toGameResponse = (game: Game): GameResponse => ({
  id: game.id,
  name: game.name,
  code: game.code,
  players: game.players,
  location: { latitude: game.location.y, longitude: game.location.x },
  createdAt: game.created_at,
  endedAt: game.ended_at,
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
}
