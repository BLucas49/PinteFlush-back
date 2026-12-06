import { IResponse } from "../../core/base/Response.js";
import { BadRequestError } from "../../core/types/errors.js";
import { readEmail, readString } from "../../core/utils/validation.js";

export const NAME_MAX_LENGTH = 100;
export const BIO_MAX_LENGTH = 500;

/** Taille maximale d'un avatar envoyé (l'app le redimensionne bien en dessous). */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AvatarMimeType = (typeof AVATAR_MIME_TYPES)[number];

/** Profil visible par n'importe quel utilisateur connecté. */
export interface PublicUser extends IResponse {
  id: string;
  firstName: string;
  lastName: string;
  elo: number;
  bio: string | null;
  /** Chemin relatif à /api (ex. "/avatars/<id>?v=…"), null sans avatar. */
  avatarUrl: string | null;
  createdAt: Date;
}

/** Profil complet, réservé à l'utilisateur lui-même. */
export interface UserDetails extends PublicUser {
  email: string;
}

/** Champs absents : inchangés. `bio` vide ou null : bio supprimée. */
export interface UpdateProfileInput {
  firstName?: string;
  lastName?: string;
  email?: string;
  bio?: string | null;
}

/** Confirmation de la suppression du compte. */
export interface DeleteAccountInput {
  password: string;
}

export function parseDeleteAccountInput(body: unknown): DeleteAccountInput {
  return {
    password: readString(body, "password", { max: 256, trim: false }),
  };
}

export interface AvatarInput {
  mimeType: AvatarMimeType;
  data: Buffer;
}

export function parseUpdateProfileInput(body: unknown): UpdateProfileInput {
  if (typeof body !== "object" || body === null) {
    throw new BadRequestError();
  }

  const input: UpdateProfileInput = {};
  if ("firstName" in body) {
    input.firstName = readString(body, "firstName", { max: NAME_MAX_LENGTH });
  }
  if ("lastName" in body) {
    input.lastName = readString(body, "lastName", { max: NAME_MAX_LENGTH });
  }
  if ("email" in body) {
    input.email = readEmail(body);
  }
  if ("bio" in body) {
    input.bio =
      body.bio === null
        ? null
        : readString(body, "bio", { min: 0, max: BIO_MAX_LENGTH }) || null;
  }

  if (Object.keys(input).length === 0) {
    throw new BadRequestError("Aucun champ à modifier");
  }
  return input;
}

const startsWith = (data: Buffer, bytes: number[], offset = 0): boolean =>
  data.length >= offset + bytes.length &&
  bytes.every((byte, i) => data[offset + i] === byte);

/** Type réel de l'image d'après sa signature. */
const detectImageType = (data: Buffer): AvatarMimeType | null => {
  if (startsWith(data, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (
    startsWith(data, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(data, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }
  return null;
};

/** Corps brut lu par express.raw sur PUT /user/me/avatar. */
export function parseAvatarInput(body: unknown): AvatarInput {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    throw new BadRequestError(
      "Image manquante ou format non supporté (JPEG, PNG ou WebP)",
    );
  }

  const mimeType = detectImageType(body);
  if (mimeType === null) {
    throw new BadRequestError(
      "Le fichier n'est pas une image JPEG, PNG ou WebP valide",
    );
  }
  return { mimeType, data: body };
}
