-- migrate:up
-- Ordre d'arrivée des joueurs dans le lobby
ALTER TABLE public.users_games
    ADD COLUMN joined_at timestamp with time zone DEFAULT now() NOT NULL;

-- migrate:down
ALTER TABLE public.users_games DROP COLUMN IF EXISTS joined_at;
