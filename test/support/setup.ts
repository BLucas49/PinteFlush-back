/**
 * Chargé avant toutes les suites (voir .mocharc.json) : sortie lisible.
 * TEST_VERBOSE=1 réaffiche tout, pour déboguer.
 */
if (process.env.TEST_VERBOSE !== "1") {
  process.env.GAME_ROOM_LOGS = "off";

  // Messages attendus quand un test vérifie un refus : bruit sans information
  const EXPECTED_WARNINGS = [
    /^ServerError \d+:/, // refus côté serveur (logger Colyseus = console)
    /^@colyseus\/sdk: onMessage\(\) not registered/, // clients de test sans handler
    /^Room connection was closed unexpectedly/, // client refusé à l'entrée
  ];
  const warn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    const [first] = args;
    if (
      typeof first === "string" &&
      EXPECTED_WARNINGS.some((pattern) => pattern.test(first))
    ) {
      return;
    }
    warn(...args);
  };

  // Annonces de démarrage (.env chargé, connexion à la base)
  const isStartupNotice = (first: unknown) =>
    typeof first === "string" && /^(✅|ℹ️)/.test(first);
  const info = console.info.bind(console);
  console.info = (...args: unknown[]) => {
    if (!isStartupNotice(args[0])) info(...args);
  };
  const log = console.log.bind(console);
  console.log = (...args: unknown[]) => {
    if (!isStartupNotice(args[0])) log(...args);
  };
}
