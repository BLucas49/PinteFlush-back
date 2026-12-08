import { Client, Room } from "@colyseus/sdk";
import { cli, Options } from "@colyseus/loadtest";
import { joinTestGame, setupTestGame, TestGame } from "./setupGame.js";

/** Délai avant chaque action, pour suivre la partie à l'œil. */
const THINK_MS = 1_000;
/** Probabilité de relancer au minimum quand c'est possible. */
const RAISE_PROBABILITY = 0.2;

interface BotPlayer {
  bet: number;
  chips: number;
}

/**
 * Sans variable : les bots créent une partie et jouent entre eux.
 * INVITE_TOKEN (+ BOT_LOCATION="lat,lng") : ils rejoignent le lobby de votre partie
 * avec votre invitation et attendent son lancement.
 * GAME_CODE + GAME_TICKETS (un par bot, séparés par des virgules) : ils vont
 * directement à la table d'une partie déjà lancée.
 */
const GAME_CODE = process.env.GAME_CODE;
const INVITE_TOKEN = process.env.INVITE_TOKEN;
const GAME_TICKETS = (process.env.GAME_TICKETS ?? "")
  .split(",")
  .filter(Boolean);

/** Partie commune à tous les bots, préparée par le premier qui la demande. */
let game: Promise<TestGame> | undefined;

function prepareGame({ endpoint, numClients }: Options): Promise<TestGame> {
  if (INVITE_TOKEN) return joinTestGame(endpoint, numClients, INVITE_TOKEN);
  if (!GAME_CODE || GAME_TICKETS.length === 0) {
    return setupTestGame(endpoint, numClients);
  }
  return Promise.resolve({ code: GAME_CODE, tickets: GAME_TICKETS });
}

/** Bot de test : se déclare prêt, puis checke, suit ou relance de temps en temps. */
export async function main(options: Options) {
  game ??= prepareGame(options);
  const { code, tickets } = await game;

  // Pas de ticket : plus de place à la table pour ce bot
  const ticket = tickets[options.clientId];
  if (!ticket) return;

  const client = new Client(options.endpoint);
  client.auth.token = ticket;
  const room: Room = await client.joinOrCreate(options.roomName, { code });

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
