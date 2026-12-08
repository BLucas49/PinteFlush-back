import { TEST_PORT } from "./server.js";

const BASE_URL = `http://localhost:${TEST_PORT}/api`;

/** Corps JSON lu librement par les tests (les assertions vérifient la forme). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON non typé, propre aux tests
type Json = any;

export interface ApiResponse<T = Json> {
  status: number;
  body: T;
  /** Noms des cookies effacés par cette réponse. */
  clearedCookies: string[];
}

/**
 * Client HTTP d'un utilisateur : garde ses cookies de session (access_token, refresh_token)
 * comme le ferait l'app, et les renvoie à chaque requête.
 */
export class ApiClient {
  readonly cookies = new Map<string, string>();

  async request<T = Json>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookies.size > 0) {
      headers.Cookie = [...this.cookies]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");
    }

    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const clearedCookies: string[] = [];
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      const expired =
        value === "" ||
        /max-age=0/i.test(cookie) ||
        /expires=thu, 01 jan 1970/i.test(cookie);
      if (expired) {
        this.cookies.delete(name);
        clearedCookies.push(name);
      } else {
        this.cookies.set(name, value);
      }
    }

    const text = await res.text();
    return {
      status: res.status,
      body: (text ? JSON.parse(text) : null) as T,
      clearedCookies,
    };
  }

  get = <T = Json>(path: string) => this.request<T>("GET", path);
  post = <T = Json>(path: string, body?: unknown) =>
    this.request<T>("POST", path, body);
  delete = <T = Json>(path: string, body?: unknown) =>
    this.request<T>("DELETE", path, body);
}

/** bcrypt + 20 caractères minimum imposés par l'inscription. */
export const PASSWORD = "mot-de-passe-de-test-assez-long";

/** Même lieu pour tous : l'inscription vérifie la distance entre joueurs. */
export const LOCATION = { latitude: 47.2184, longitude: -1.5536 };

/** Inscrit et connecte un utilisateur ; renvoie son client et son id. */
export async function signUp(
  firstName: string,
): Promise<{ api: ApiClient; id: string; email: string }> {
  const api = new ApiClient();
  const email = `${firstName.toLowerCase()}@test.pinteflush`;
  const registered = await api.post("/register", {
    email,
    password: PASSWORD,
    firstName,
    lastName: "Test",
  });
  if (registered.status !== 201) {
    throw new Error(`Inscription refusée (${registered.status})`);
  }
  const login = await api.post("/login", { email, password: PASSWORD });
  if (login.status !== 200) throw new Error(`Connexion refusée`);
  return { api, id: registered.body.data.id, email };
}

/** Partie créée par `host`, rejointe par `guests` via une invitation chacun. */
export async function createGameWith(
  host: ApiClient,
  guests: ApiClient[],
  players = 3,
): Promise<string> {
  const created = await host.post("/auth/games", {
    name: "Partie de test",
    players,
    location: LOCATION,
  });
  if (created.status !== 201) throw new Error(`Création refusée`);
  const { code } = created.body.data;

  for (const guest of guests) {
    const invite = await host.post(`/auth/games/${code}/invitations`);
    const joined = await guest.post("/auth/games/join", {
      token: invite.body.data.token,
      location: LOCATION,
    });
    if (joined.status !== 200) {
      throw new Error(`Inscription refusée (${joined.status})`);
    }
  }
  return code;
}
