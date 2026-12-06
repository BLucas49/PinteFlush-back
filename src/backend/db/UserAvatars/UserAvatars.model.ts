export interface UserAvatar {
  user_id: string;
  mime_type: string;
  data: Buffer;
  updated_at: Date;
}

export type UserAvatarMeta = Pick<UserAvatar, "user_id" | "updated_at">;
