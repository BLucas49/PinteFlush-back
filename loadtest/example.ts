import { Client, Room } from "@colyseus/sdk";
import { cli, Options } from "@colyseus/loadtest";

/** Délai avant chaque action, pour suivre la partie à l'œil. */
const THINK_MS = 1_000;
/** Probabilité de relancer au minimum quand c'est possible. */
const RAISE_PROBABILITY = 0.2;

interface BotPlayer {
  bet: number;
  chips: number;
}

/** Code d'une partie lancée depuis le lobby (POST /api/auth/games/:code/start). */
const GAME_CODE = process.env.GAME_CODE;
/**
 * Un ticket par bot, séparés par des virgules (POST /api/auth/games/:code/ticket,
 * avec le compte de chaque joueur inscrit). Valables 5 minutes.
 */
const GAME_TICKETS = (process.env.GAME_TICKETS ?? "")
  .split(",")
  .filter(Boolean);

/** Bot de test : se déclare prêt, puis checke, suit ou relance de temps en temps. */
export async function main(options: Options) {
  if (!GAME_CODE) throw new Error("Variable GAME_CODE manquante");
  const ticket = GAME_TICKETS[options.clientId];
  if (!ticket) {
    throw new Error(
      `GAME_TICKETS : pas de ticket pour le bot ${options.clientId + 1}`,
    );
  }

  const client = new Client(options.endpoint);
  client.auth.token = ticket;
  const room: Room = await client.joinOrCreate(options.roomName, {
    code: GAME_CODE,
  });

  room.onMessage("hand", () => {});
  room.onMessage("showdown", () => {});
  room.onMessage("error", ({ message }: { message: string }) =>
    console.warn(room.sessionId, message),
  );
  room.onMessage("gameOver", () => void room.leave());

  // Une seule décision par situation : l'état est rediffusé à chaque modification
  let lastDecision = "";

  room.onStateChange((state) => {
    if (state.currentPlayerId !== room.sessionId) return;
    const me: BotPlayer | undefined = state.players.get(room.sessionId);
    if (!me) return;

    const key = `${state.handNumber}-${state.phase}-${state.currentBet}-${me.bet}`;
    if (key === lastDecision) return;
    lastDecision = key;

    setTimeout(() => {
      if (room.state.currentPlayerId !== room.sessionId) return;

      const maxRaiseTo = me.bet + me.chips;
      const minRaiseTo = Math.min(
        state.currentBet + state.minRaise,
        maxRaiseTo,
      );
      if (maxRaiseTo > state.currentBet && Math.random() < RAISE_PROBABILITY) {
        room.send("raise", { amount: minRaiseTo });
      } else {
        room.send(me.bet < state.currentBet ? "call" : "check");
      }
    }, THINK_MS);
  });

  room.send("ready");
}

cli(main);
