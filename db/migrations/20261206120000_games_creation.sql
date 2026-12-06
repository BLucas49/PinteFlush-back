-- migrate:up
ALTER TABLE public.users_games ALTER COLUMN finished_place DROP NOT NULL;

ALTER TABLE public.games ADD CONSTRAINT games_code_key UNIQUE (code);

-- migrate:down
ALTER TABLE public.games DROP CONSTRAINT IF EXISTS games_code_key;
UPDATE public.users_games SET finished_place = 0 WHERE finished_place IS NULL;
ALTER TABLE public.users_games ALTER COLUMN finished_place SET NOT NULL;
