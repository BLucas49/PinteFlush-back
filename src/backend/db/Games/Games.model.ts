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

/** Partie terminée, pour la carte des terrains de jeu. */
export type EndedGameRow = Pick<Game, "id" | "name" | "location">;

/** Partie terminée vue par un joueur (my_* à null s'il n'y a pas participé). */
export interface GameSummaryRow {
  id: string;
  name: string;
  ended_at: Date;
  players_count: number;
  my_place: number | null;
  my_elo_delta: number | null;
}

export interface GameWinnerRow {
  id: string;
  first_name: string;
  last_name: string;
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

/** Résultat d'une tentative pour rejoindre une partie avec une invitation. */
export type JoinGameResult =
  | { status: "joined" | "already_joined"; game: Game }
  | {
      status:
        | "invalid_invite"
        | "own_invite"
        | "used_invite"
        | "expired_invite"
        | "too_far"
        | "started"
        | "ended"
        | "full";
    };

/** Résultat de la création d'une invitation. */
export type CreateInvitationResult = {
  status: "created" | "not_found" | "started" | "ended" | "full";
};

/** Filtres de l'historique d'un joueur (null : pas de filtre). */
export interface HistoryFilters {
  result: "win" | "loss" | null;
  opponentId: string | null;
}
