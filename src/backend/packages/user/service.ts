import { AService } from "../../core/base/Service.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../core/types/errors.js";
import { toAvatarUrl } from "../../core/utils/avatar.js";
import { verifyPassword } from "../../core/utils/pwd.js";
import { isUniqueViolation } from "../../core/utils/pgErrors.js";
import { UserAvatar } from "../../db/UserAvatars/UserAvatars.model.js";
import { User } from "../../db/Users/Users.model.js";
import {
  AvatarInput,
  DeleteAccountInput,
  PublicUser,
  UpdateProfileInput,
  UserDetails,
} from "./dto.js";

const toPublicUser = (user: User, avatarUrl: string | null): PublicUser => ({
  id: user.id,
  firstName: user.first_name,
  lastName: user.last_name,
  elo: user.elo,
  bio: user.bio,
  avatarUrl,
  createdAt: user.created_at,
});

const toUserDetails = (user: User, avatarUrl: string | null): UserDetails => ({
  ...toPublicUser(user, avatarUrl),
  email: user.email,
});

export class UsersService extends AService {
  /** L'email n'est renvoyé que si l'utilisateur consulte son propre profil. */
  public getProfile = async (
    userId: string,
    requesterId: string,
  ): Promise<PublicUser | UserDetails> => {
    const user = await this.rManager.Users().findById(userId);
    if (user === null) throw new NotFoundError("Utilisateur");

    const avatarUrl = await this.findAvatarUrl(user.id);
    return user.id === requesterId
      ? toUserDetails(user, avatarUrl)
      : toPublicUser(user, avatarUrl);
  };

  public updateProfile = async (
    userId: string,
    input: UpdateProfileInput,
  ): Promise<UserDetails> => {
    if (input.email !== undefined) {
      const existing = await this.rManager.Users().findByMail(input.email);
      if (existing !== null && existing.id !== userId) {
        throw new ConflictError("Email déjà utilisé");
      }
    }

    let user: User | null;
    try {
      user = await this.rManager.Users().update(userId, {
        first_name: input.firstName,
        last_name: input.lastName,
        email: input.email,
        bio: input.bio,
      });
    } catch (err) {
      // Changement d'email concurrent vers la même adresse
      if (isUniqueViolation(err)) throw new ConflictError("Email déjà utilisé");
      throw err;
    }
    if (user === null) throw new NotFoundError("Utilisateur");

    return toUserDetails(user, await this.findAvatarUrl(user.id));
  };

  public setAvatar = async (
    userId: string,
    { mimeType, data }: AvatarInput,
  ): Promise<UserDetails> => {
    const user = await this.rManager.Users().findById(userId);
    if (user === null) throw new NotFoundError("Utilisateur");

    const meta = await this.rManager
      .UserAvatars()
      .upsert(userId, mimeType, data);
    return toUserDetails(user, toAvatarUrl(userId, meta.updated_at));
  };

  public deleteAvatar = async (userId: string): Promise<UserDetails> => {
    const user = await this.rManager.Users().findById(userId);
    if (user === null) throw new NotFoundError("Utilisateur");

    await this.rManager.UserAvatars().deleteByUserId(userId);
    return toUserDetails(user, null);
  };

  public getAvatar = async (userId: string): Promise<UserAvatar> => {
    const avatar = await this.rManager.UserAvatars().findByUserId(userId);
    if (avatar === null) throw new NotFoundError("Avatar");
    return avatar;
  };

  /**
   * Suppression définitive du compte, confirmée par le mot de passe.
   * 403 (et non 401) si le mot de passe est faux : l'app ne doit pas y voir une session expirée.
   */
  public deleteAccount = async (
    userId: string,
    { password }: DeleteAccountInput,
  ): Promise<void> => {
    const user = await this.rManager.Users().findById(userId);
    if (user === null) throw new NotFoundError("Utilisateur");
    if (!(await verifyPassword(password, user.password))) {
      throw new ForbiddenError("Mot de passe incorrect");
    }

    const deleted = await this.rManager.Users().deleteAccount(userId);
    if (!deleted) throw new NotFoundError("Utilisateur");
  };

  private findAvatarUrl = async (userId: string): Promise<string | null> => {
    const meta = await this.rManager.UserAvatars().findMetaByUserId(userId);
    return meta === null ? null : toAvatarUrl(userId, meta.updated_at);
  };
}
