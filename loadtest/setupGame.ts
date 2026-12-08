/**
 * Prépare une partie de test via l'API : comptes des bots, lobby, lancement et
 * tickets de table. À réserver au développement local : le mot de passe des
 * comptes bots est public.
 */

const BOT_PASSWORD = "bot-password-local-dev-only";

/** Position des bots, "latitude,longitude" : proche de la vôtre pour rejoindre votre partie. */
const [latitude, longitude] = (process.env.BOT_LOCATION ?? "47.2184,-1.5536")
  .split(",")
  .map(Number);
const BOT_LOCATION = { latitude, longitude };

export interface TestGame {
  code: string;
  /** Un ticket par bot, dans l'ordre des bots. */
  tickets: string[];
}

interface ApiResult {
  status: number;
  data: { code?: string; token?: string };
  error: unknown;
  cookie: string;
}

async function post(
  url: string,
  body: object = {},
  cookie = "",
): Promise<ApiResult> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as Partial<ApiResult>;

  return {
    status: response.status,
    data: json.data ?? {},
    error: json.error,
    cookie: response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  };
}

async function expectSuccess(request: Promise<ApiResult>): Promise<ApiResult> {
  const result = await request;
  if (result.status >= 400) {
    throw new Error(
      `API ${result.status} : ${JSON.stringify(result.error ?? "erreur")}`,
    );
  }
  return result;
}

/** Connecte le compte du bot, en le créant au premier lancement. */
async function loginBot(api: string, index: number): Promise<string> {
  const email = `bot${index + 1}@pinteflush.test`;
  const credentials = { email, password: BOT_PASSWORD };

  let login = await post(`${api}/login`, credentials);
  if (login.status >= 400) {
    await expectSuccess(
      post(`${api}/register`, {
        ...credentials,
        firstName: "Bot",
        lastName: `${index + 1}`,
      }),
    );
    login = await expectSuccess(post(`${api}/login`, credentials));
  }
  return login.cookie;
}

/** Un joueur inscrit crée une invitation, le bot l'utilise. */
async function inviteBot(
  api: string,
  code: string,
  member: string,
  guest: string,
): Promise<ApiResult> {
  const { data } = await expectSuccess(
    post(`${api}/auth/games/${code}/invitations`, {}, member),
  );
  return join(api, data.token!, guest);
}

const join = (api: string, token: string, cookie: string) =>
  post(`${api}/auth/games/join`, { token, location: BOT_LOCATION }, cookie);

// ws://hôte → http://hôte (et wss → https)
const toApiUrl = (endpoint: string) =>
  `${endpoint.replace(/^ws/, "http").replace(/\/$/, "")}/api`;

/**
 * Les bots rejoignent le lobby d'une partie créée par un joueur, dans la limite
 * des places libres, puis attendent que l'hôte la lance. Le premier utilise
 * votre invitation, puis invite les suivants.
 */
export async function joinTestGame(
  endpoint: string,
  numBots: number,
  inviteToken: string,
): Promise<TestGame> {
  const api = toApiUrl(endpoint);

  const first = await loginBot(api, 0);
  const { data } = await expectSuccess(
    join(api, inviteToken.trim().toUpperCase(), first),
  );
  const code = data.code!;

  const cookies = [first];
  for (let i = 1; i < numBots; i++) {
    const cookie = await loginBot(api, i);
    // Partie complète (409) : on joue avec les bots déjà inscrits
    const invitation = await post(
      `${api}/auth/games/${code}/invitations`,
      {},
      first,
    );
    if (invitation.status === 409) break;
    await expectSuccess(join(api, invitation.data.token!, cookie));
    cookies.push(cookie);
  }
  console.log(
    `${cookies.length} bot(s) dans le lobby ${code} : lancez la partie`,
  );

  const tickets: string[] = [];
  for (const cookie of cookies) {
    const url = `${api}/auth/games/${code}/ticket`;
    let ticket = await post(url, {}, cookie);
    // 409 tant que l'hôte n'a pas lancé la partie
    while (ticket.status === 409) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      ticket = await post(url, {}, cookie);
    }
    await expectSuccess(Promise.resolve(ticket));
    tickets.push(ticket.data.token!);
  }

  return { code, tickets };
}

export async function setupTestGame(
  endpoint: string,
  numBots: number,
): Promise<TestGame> {
  const api = toApiUrl(endpoint);

  const cookies: string[] = [];
  for (let i = 0; i < numBots; i++) cookies.push(await loginBot(api, i));
  const [host, ...guests] = cookies;

  const { data: game } = await expectSuccess(
    post(
      `${api}/auth/games`,
      {
        name: "Partie de test",
        players: numBots,
        location: BOT_LOCATION,
      },
      host,
    ),
  );
  const code = game.code!;

  for (const guest of guests) {
    await expectSuccess(inviteBot(api, code, host, guest));
  }
  await expectSuccess(post(`${api}/auth/games/${code}/start`, {}, host));

  const tickets: string[] = [];
  for (const cookie of cookies) {
    const { data } = await expectSuccess(
      post(`${api}/auth/games/${code}/ticket`, {}, cookie),
    );
    tickets.push(data.token!);
  }

  return { code, tickets };
}
