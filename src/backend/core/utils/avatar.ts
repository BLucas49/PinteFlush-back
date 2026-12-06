/** URL versionnée (relative à /api) : elle change à chaque nouvel avatar, le client peut la mettre en cache. */
export const toAvatarUrl = (userId: string, updatedAt: Date): string =>
  `/avatars/${userId}?v=${updatedAt.getTime()}`;
