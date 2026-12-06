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

/** Code d'une partie existante (créée via l'API), ex. GAME_CODE=K7MPQ2 npm run bots */
const GAME_CODE = process.env.GAME_CODE;

/** Bot de test : se déclare prêt, puis checke, suit ou relance de temps en temps. */
export async function main(options: Options) {
  if (!GAME_CODE) throw new Error("Variable GAME_CODE manquante");

  const client = new Client(options.endpoint);
  const room: Room = await client.joinOrCreate(options.roomName, {
    code: GAME_CODE,
    name: `Bot ${options.clientId + 1}`,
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
