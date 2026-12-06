import { POINT } from "../../core/types/location.js";

export interface Game {
  id: string;
  /** x = longitude, y = latitude */
  location: POINT;
  name: string;
  code: string;
  /** Nombre maximum de joueurs de la partie. */
  players: number;
  created_at: Date;
  ended_at: Date | null;
}

export type NewGame = Pick<Game, "location" | "name" | "code" | "players">;
