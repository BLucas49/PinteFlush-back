const PG_UNIQUE_VIOLATION = "23505";

/** Violation d'une contrainte UNIQUE (ex. email déjà utilisé, écriture concurrente). */
export const isUniqueViolation = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  "code" in err &&
  err.code === PG_UNIQUE_VIOLATION;
