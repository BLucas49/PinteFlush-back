-- migrate:up
-- Lancement par le créateur depuis le lobby : plus d'arrivée ni de départ ensuite
ALTER TABLE public.games ADD COLUMN started_at timestamp with time zone;

-- Variation d'élo du joueur sur la partie (null : partie non jouée par ce joueur)
ALTER TABLE public.users_games ADD COLUMN elo_delta INTEGER;

-- migrate:down
ALTER TABLE public.users_games DROP COLUMN IF EXISTS elo_delta;
ALTER TABLE public.games DROP COLUMN IF EXISTS started_at;
