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
  /** Lancée par le créateur depuis le lobby : la liste des joueurs est figée. */
  started_at: Date | null;
  ended_at: Date | null;
}

export type NewGame = Pick<Game, "location" | "name" | "code" | "players">;

/** Joueur inscrit à une partie, avec son profil (affichage du lobby). */
export interface GameMember {
  user_id: string;
  first_name: string;
  last_name: string;
  elo: number;
  is_creator: boolean;
  joined_at: Date;
  /** null si le joueur n'a pas d'avatar. */
  avatar_updated_at: Date | null;
}

export interface PlayingFieldRow {
  id: string;
  name: string;
  lng: number;
  lat: number;
  games_count: number;
}

export interface PlayingFieldsFilter {
  limit: number;
  radiusKm: number;
  center: { latitude: number; longitude: number } | null;
}

/** Résultat d'une tentative pour quitter une partie. */
export type LeaveGameResult =
  | {
      status: "left";
      gameDeleted: boolean;
    }
  | { status: "not_found" | "started" | "ended" };

/** Résultat du lancement d'une partie par son créateur. */
export type StartGameResult =
  | { status: "started"; game: Game }
  | { status: "not_found" | "not_creator" | "not_enough_players" | "ended" };

/** Résultat d'un joueur ayant pris part à la partie. */
export interface PlayerResult {
  userId: string;
  /** 1 = vainqueur ; même place pour des joueurs éliminés ensemble. */
  place: number;
  eloDelta: number;
}

/** Résultat d'une tentative pour rejoindre une partie. */
export type JoinGameResult =
  | { status: "joined" | "already_joined"; game: Game }
  | { status: "not_found" | "started" | "ended" | "full" };
