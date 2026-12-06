import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { getEnv } from "../config/config.js";

export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000; // 1h
export const REFRESH_TOKEN_TTL_MS = 24 * 7 * 24 * 60 * 60 * 1000; // 24 semaines

const JWT_ALGORITHM = "HS256";

export const signAccessToken = (userId: string): string =>
  jwt.sign({}, getEnv().jwtSecret, {
    subject: userId,
    expiresIn: ACCESS_TOKEN_TTL_MS / 1000,
    algorithm: JWT_ALGORITHM,
  });

/** Renvoie l'id utilisateur contenu dans le token, ou null s'il est invalide ou expiré. */
export const verifyAccessToken = (token: string): string | null => {
  try {
    const payload = jwt.verify(token, getEnv().jwtSecret, {
      algorithms: [JWT_ALGORITHM],
    });
    // Un ticket de table (avec audience) n'ouvre pas une session
    return typeof payload === "object" &&
      typeof payload.sub === "string" &&
      payload.aud === undefined
      ? payload.sub
      : null;
  } catch {
    return null;
  }
};

/** Durée de validité d'un ticket de table : le temps d'ouvrir la connexion WebSocket. */
export const TABLE_TICKET_TTL_MS = 5 * 60 * 1000;
const TABLE_TICKET_AUDIENCE = "game_room";

export interface TableTicket {
  userId: string;
  /** Code de la partie : le ticket n'ouvre que cette table. */
  code: string;
}

/**
 * Ticket d'accès à la table Colyseus : les cookies httpOnly ne sont pas lisibles par l'app,
 * elle obtient ce ticket via l'API puis le transmet à la connexion (client.auth.token).
 */
export const signTableTicket = ({ userId, code }: TableTicket): string =>
  jwt.sign({ code }, getEnv().jwtSecret, {
    subject: userId,
    audience: TABLE_TICKET_AUDIENCE,
    expiresIn: TABLE_TICKET_TTL_MS / 1000,
    algorithm: JWT_ALGORITHM,
  });

/** Contenu du ticket, ou null s'il est invalide, expiré ou d'un autre type (access token…). */
export const verifyTableTicket = (token: unknown): TableTicket | null => {
  if (typeof token !== "string" || token.length === 0) return null;
  try {
    const payload = jwt.verify(token, getEnv().jwtSecret, {
      algorithms: [JWT_ALGORITHM],
      audience: TABLE_TICKET_AUDIENCE,
    });
    if (
      typeof payload !== "object" ||
      typeof payload.sub !== "string" ||
      typeof payload.code !== "string"
    ) {
      return null;
    }
    return { userId: payload.sub, code: payload.code };
  } catch {
    return null;
  }
};

/**
 * Refresh token opaque (et non un JWT) : il ne peut pas être confondu avec un access token,
 * et seule son empreinte SHA-256 est stockée en base.
 */
export const generateRefreshToken = (): string =>
  crypto.randomBytes(32).toString("base64url");

export const hashToken = (token: string): string =>
  crypto.createHash("sha256").update(token).digest("hex");
