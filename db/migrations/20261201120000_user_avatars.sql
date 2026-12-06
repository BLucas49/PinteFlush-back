-- migrate:up
CREATE TABLE public.user_avatars (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL,
    data BYTEA NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- migrate:down
DROP TABLE IF EXISTS public.user_avatars;
