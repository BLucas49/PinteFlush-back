-- migrate:up
-- Position GPS du joueur à son inscription (x = longitude, y = latitude)
ALTER TABLE public.users_games ADD COLUMN position POINT;

-- Invitations à usage unique et de courte durée (seule l'empreinte du jeton est stockée)
CREATE TABLE public.invitations (
    token_hash TEXT PRIMARY KEY,
    game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamp with time zone NOT NULL,
    used_by UUID REFERENCES users(id) ON DELETE SET NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX idx_invitations_game_id ON invitations (game_id);

-- migrate:down
DROP TABLE IF EXISTS public.invitations;
ALTER TABLE public.users_games DROP COLUMN IF EXISTS position;
