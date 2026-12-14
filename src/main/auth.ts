import { BrowserWindow, safeStorage } from "electron";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Paths } from "./core/paths";
import { Account } from "./core/launch";

/*
 * Microsoft account sign-in for Minecraft: Java Edition.
 *
 *   Microsoft OAuth (auth code + PKCE, in a sign-in window)
 *     -> Xbox Live user token -> XSTS token (Minecraft relying party)
 *     -> Minecraft services access token -> ownership check -> profile
 *
 * Needs a client ID from your own Azure app registration ("Personal Microsoft
 * accounts", public client, redirect URI below), approved by Mojang for the
 * Minecraft API. Tokens are encrypted on disk with Electron safeStorage (DPAPI on Windows).
 */

const AUTHORIZE = "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";
const TOKEN = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
export const REDIRECT_URI = "https://login.microsoftonline.com/common/oauth2/nativeclient";
const SCOPE = "XboxLive.signin offline_access";

export interface StoredAccount {
  uuid: string; // dashed
  name: string;
  skinUrl?: string;
  xuid?: string;
  refreshToken: string; // encrypted, base64
  mcToken: string; // encrypted, base64
  mcExpires: number; // ms epoch
}

export interface PublicAccount {
  uuid: string;
  name: string;
  skinUrl?: string;
}

// ---------- HTTP helpers ----------

async function postJson<T>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${new URL(url).host} returned ${res.status}`), { status: res.status, body: text });
  return JSON.parse(text) as T;
}

async function postForm<T>(url: string, form: Record<string, string>): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form),
  });
  const data = (await res.json()) as any;
  if (!res.ok) {
    const desc = String(data.error_description ?? data.error ?? res.status).split("\r\n")[0];
    throw new Error(`Microsoft sign-in failed: ${desc}`);
  }
  return data as T;
}

const base64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// ---------- Step 1: Microsoft OAuth in a window ----------

function interactiveLogin(parent: BrowserWindow | null, clientId: string): Promise<{ code: string; verifier: string }> {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash("sha256").update(verifier).digest());
  const state = base64url(crypto.randomBytes(16));
  const url = `${AUTHORIZE}?${new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    prompt: "select_account",
  })}`;

  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 520,
      height: 680,
      parent: parent ?? undefined,
      modal: !!parent,
      title: "Sign in with Microsoft",
      autoHideMenuBar: true,
      backgroundColor: "#ffffff",
      webPreferences: { partition: "msauth", contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    let done = false;

    const check = (event: Electron.Event, target: string) => {
      if (!target.startsWith(REDIRECT_URI)) return;
      event.preventDefault();
      done = true;
      const params = new URL(target).searchParams;
      win.close();
      if (params.get("error")) {
        const desc = (params.get("error_description") ?? params.get("error") ?? "").split("\r\n")[0];
        reject(new Error(params.get("error") === "access_denied" ? "Sign-in was cancelled" : `Microsoft sign-in failed: ${desc}`));
      } else if (params.get("state") !== state || !params.get("code")) {
        reject(new Error("Microsoft sign-in returned an unexpected response"));
      } else {
        resolve({ code: params.get("code")!, verifier });
      }
    };
    win.webContents.on("will-redirect", check);
    win.webContents.on("will-navigate", check);
    win.on("closed", () => {
      if (!done) reject(new Error("Sign-in was cancelled"));
    });
    win.loadURL(url);
  });
}

// ---------- Steps 2–5: Xbox -> Minecraft ----------

const XSTS_ERRORS: Record<string, string> = {
  "2148916227": "This Microsoft account is banned from Xbox.",
  "2148916233": "This Microsoft account has no Xbox profile. Sign in once at minecraft.net to create one, then try again.",
  "2148916235": "Xbox Live isn't available in this account's country or region.",
  "2148916236": "This account needs adult verification on xbox.com (South Korea).",
  "2148916237": "This account needs adult verification on xbox.com (South Korea).",
  "2148916238": "This is a child account. An adult must add it to a Microsoft family before it can play.",
};

interface McSession {
  mcToken: string;
  mcExpires: number;
  uuid: string;
  name: string;
  skinUrl?: string;
  xuid?: string;
}

async function minecraftSession(msAccessToken: string): Promise<McSession> {
  // Xbox Live user token
  const xbl = await postJson<{ Token: string; DisplayClaims: { xui: { uhs: string }[] } }>(
    "https://user.auth.xboxlive.com/user/authenticate",
    {
      Properties: { AuthMethod: "RPS", SiteName: "user.auth.xboxlive.com", RpsTicket: `d=${msAccessToken}` },
      RelyingParty: "http://auth.xboxlive.com",
      TokenType: "JWT",
    },
  );

  // XSTS token for Minecraft
  let xsts: { Token: string; DisplayClaims: { xui: { uhs: string; xid?: string }[] } };
  try {
    xsts = await postJson("https://xsts.auth.xboxlive.com/xsts/authorize", {
      Properties: { SandboxId: "RETAIL", UserTokens: [xbl.Token] },
      RelyingParty: "rp://api.minecraftservices.com/",
      TokenType: "JWT",
    });
  } catch (err: any) {
    let xerr = "";
    try { xerr = String(JSON.parse(err.body).XErr); } catch { /* not JSON */ }
    throw new Error(XSTS_ERRORS[xerr] ?? `Xbox sign-in failed (${xerr || err.status}).`);
  }
  const uhs = xsts.DisplayClaims.xui[0].uhs;

  // Minecraft services token
  let mc: { access_token: string; expires_in: number };
  try {
    mc = await postJson("https://api.minecraftservices.com/authentication/login_with_xbox", {
      identityToken: `XBL3.0 x=${uhs};${xsts.Token}`,
    });
  } catch (err: any) {
    if (err.status === 403) {
      throw new Error(
        "Minecraft refused this app's client ID. New Azure apps must be approved by Mojang before they can sign in to Minecraft.",
      );
    }
    throw err;
  }
  const auth = { Authorization: `Bearer ${mc.access_token}` };

  // Ownership check (includes Game Pass), then the Java profile.
  const ent = (await (await fetch("https://api.minecraftservices.com/entitlements/mcstore", { headers: auth })).json()) as any;
  const profileRes = await fetch("https://api.minecraftservices.com/minecraft/profile", { headers: auth });
  if (profileRes.status === 404 || !(ent.items?.length > 0)) {
    throw new Error(
      profileRes.status === 404 && ent.items?.length
        ? "This account owns Minecraft but has no Java profile yet. Open the official launcher once to pick a name."
        : "This Microsoft account doesn't own Minecraft: Java Edition.",
    );
  }
  if (!profileRes.ok) throw new Error(`Couldn't load your Minecraft profile (${profileRes.status})`);
  const profile = (await profileRes.json()) as { id: string; name: string; skins?: { state: string; url: string }[] };
  const id = profile.id.replace(/-/g, "");
  const uuid = `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;

  return {
    mcToken: mc.access_token,
    mcExpires: Date.now() + (mc.expires_in - 300) * 1000,
    uuid,
    name: profile.name,
    skinUrl: profile.skins?.find((s) => s.state === "ACTIVE")?.url ?? profile.skins?.[0]?.url,
    xuid: xsts.DisplayClaims.xui[0].xid,
  };
}

// ---------- Account store ----------

export class AccountStore {
  private file: string;

  constructor(paths: Paths) {
    this.file = path.join(paths.root, "accounts.json");
  }

  private enc(s: string): string {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure storage isn't available on this system");
    return safeStorage.encryptString(s).toString("base64");
  }
  private dec(s: string): string {
    return safeStorage.decryptString(Buffer.from(s, "base64"));
  }

  private read(): StoredAccount[] {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8")).accounts ?? [];
    } catch {
      return [];
    }
  }
  private write(accounts: StoredAccount[]) {
    fs.writeFileSync(this.file, JSON.stringify({ accounts }, null, 2));
  }

  list(): PublicAccount[] {
    return this.read().map(({ uuid, name, skinUrl }) => ({ uuid, name, skinUrl }));
  }

  remove(uuid: string) {
    this.write(this.read().filter((a) => a.uuid !== uuid));
  }

  private save(session: McSession, refreshToken: string): PublicAccount {
    const stored: StoredAccount = {
      uuid: session.uuid,
      name: session.name,
      skinUrl: session.skinUrl,
      xuid: session.xuid,
      refreshToken: this.enc(refreshToken),
      mcToken: this.enc(session.mcToken),
      mcExpires: session.mcExpires,
    };
    this.write([...this.read().filter((a) => a.uuid !== stored.uuid), stored]);
    return { uuid: stored.uuid, name: stored.name, skinUrl: stored.skinUrl };
  }

  async signIn(parent: BrowserWindow | null, clientId: string): Promise<PublicAccount> {
    if (!clientId) throw new Error("Add your Azure app client ID first");
    const { code, verifier } = await interactiveLogin(parent, clientId);
    const tokens = await postForm<{ access_token: string; refresh_token: string }>(TOKEN, {
      client_id: clientId,
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
      scope: SCOPE,
    });
    const session = await minecraftSession(tokens.access_token);
    return this.save(session, tokens.refresh_token);
  }

  /** Returns launch credentials, refreshing the Minecraft token when it's about to expire. */
  async launchAccount(uuid: string, clientId: string): Promise<Account> {
    const stored = this.read().find((a) => a.uuid === uuid);
    if (!stored) throw new Error("That Microsoft account was removed. Pick another account.");

    if (Date.now() < stored.mcExpires) {
      return { username: stored.name, uuid: stored.uuid, accessToken: this.dec(stored.mcToken), userType: "msa", xuid: stored.xuid };
    }
    if (!clientId) throw new Error("Your Microsoft session expired and no client ID is set to renew it");
    let tokens: { access_token: string; refresh_token: string };
    try {
      tokens = await postForm(TOKEN, {
        client_id: clientId,
        grant_type: "refresh_token",
        refresh_token: this.dec(stored.refreshToken),
        scope: SCOPE,
      });
    } catch {
      throw new Error(`Your Microsoft sign-in for ${stored.name} expired. Remove the account and sign in again.`);
    }
    const session = await minecraftSession(tokens.access_token);
    this.save(session, tokens.refresh_token);
    return { username: session.name, uuid: session.uuid, accessToken: session.mcToken, userType: "msa", xuid: session.xuid };
  }
}
