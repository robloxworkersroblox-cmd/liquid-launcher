// Renderer: plain browser script (no imports). Talks to the main process via window.api (see preload.ts).

type Loader = "vanilla" | "fabric" | "quilt" | "forge" | "neoforge";

interface UiInstance {
  id: string;
  name: string;
  mcVersion: string;
  loader: Loader;
  loaderVersion?: string;
  memoryMb?: number;
  javaPath?: string;
  jvmArgs?: string;
  width?: number;
  height?: number;
  lastPlayed?: string;
  running?: boolean;
  icon?: string;
  autoUpdate?: boolean;
  autoBackup?: boolean;
  playTimeMs?: number;
  modpack?: { projectId?: string; versionId?: string; name: string; iconUrl?: string | null };
}

interface UiSettings {
  skinSlim?: boolean;
  theme?: string;
  background?: string;
  mode?: string;
  uiScale?: number;
  favourites?: { projectId: string; title: string; iconUrl?: string | null; type: string }[];
  nicknames?: string[];
  username: string;
  memoryMb: number;
  javaPath: string;
  jvmArgs: string;
  showSnapshots: boolean;
  closeOnLaunch: boolean;
  activeAccount: string;
  msClientId: string;
  language: string;
  lastSeenVersion?: string;
  discordPresence: boolean;
}

interface AppInfo {
  version: string;
  totalMemMb: number;
  systemLocale: string;
  packaged: boolean;
}

interface MsSignInInfo {
  available: boolean; // a client ID is set, so sign-in can work
  builtIn: boolean; // the client ID is built into this version
  developer: boolean; // running from source, not an installed copy
}

interface MsAccount {
  uuid: string;
  name: string;
  skinUrl?: string;
}

interface ModHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url?: string | null;
  date_modified: string;
  source?: "modrinth" | "curseforge";
  page_url?: string;
}

interface InstalledMod {
  filename: string;
  enabled: boolean;
  size: number;
  meta?: {
    projectId: string;
    versionId: string;
    title?: string;
    versionNumber?: string;
    iconUrl?: string | null;
    dependency?: boolean;
    source?: "curseforge";
    author?: string;
    pageUrl?: string;
  };
}

type UpdateEvent =
  | { type: "available"; version: string; current: string; notes?: string }
  | { type: "progress"; percent: number }
  | { type: "downloaded" }
  | { type: "error"; message: string };

interface SavedServer {
  id: string;
  name: string;
  address: string;
  instanceId?: string;
}

interface ServerStatus {
  online: boolean;
  latency?: number;
  players?: { online: number; max: number };
  version?: string;
  motd?: string;
  favicon?: string;
  error?: string;
}

type Fit = "ok" | "loader" | "version" | "noloader" | null;
interface OpenedFile {
  name: string;
  kind: "mod" | "resourcepack" | "shader" | "modpack" | "cfmodpack" | "unknown";
  mod: { name?: string; version?: string; loaders: string[]; mc: string | null } | null;
  fits: Record<string, Fit>;
}
type ModIssue =
  | { kind: "noloader"; count: number }
  | { kind: "loader"; file: string; name: string; loaders: string[] }
  | { kind: "version"; file: string; name: string; wants: string }
  | { kind: "missing"; id: string; name: string; neededBy: string[]; fixable: boolean };

type CrashFix =
  | { kind: "memory"; mb: number }
  | { kind: "lessMemory"; mb: number }
  | { kind: "java" }
  | { kind: "disable"; file: string; name: string }
  | { kind: "modcheck" }
  | { kind: "safe" }
  | { kind: "repair" };
interface CrashInfo { cause: string; mod?: string; fixes: CrashFix[]; tail: string }

interface Api {
  listVersions(includeSnapshots: boolean): Promise<{ id: string; type: string }[]>;
  listLoaderVersions(loader: Loader, mc: string): Promise<{ version: string; stable: boolean }[]>;
  listInstances(): Promise<UiInstance[]>;
  createInstance(input: Partial<UiInstance>): Promise<UiInstance>;
  updateInstance(id: string, patch: Partial<UiInstance>): Promise<UiInstance>;
  deleteInstance(id: string): Promise<void>;
  openFolder(id: string, sub?: string): Promise<string>;
  repairInstance(id: string): Promise<void>;
  searchContent(
    id: string,
    type: string,
    params: { query: string; sort: string; offset: number; cfOffset: number; category?: string },
  ): Promise<{ hits: ModHit[]; total_hits: number; next: { offset: number; cfOffset: number }; hasMore: boolean; curseforge: boolean }>;
  openCurseForge(url: string): Promise<void>;
  openLink(url: string): Promise<void>;
  projectDetails(projectId: string, type: string): Promise<{ title: string; author?: string; summary: string; body: string; icon?: string | null; gallery: string[]; downloads: number; categories: string[]; pageUrl: string; source: string }>;
  listNews(): Promise<{ title: string; text: string; date: string; image: string | null; link: string | null }[]>;
  listContent(id: string, type: string): Promise<InstalledMod[]>;
  installedProjects(id: string, type: string): Promise<string[]>;
  installContent(id: string, type: string, projectId: string): Promise<{ installed: string[]; manual: { name: string; url: string }[] }>;
  setContentEnabled(id: string, type: string, file: string, on: boolean): Promise<void>;
  removeContent(id: string, type: string, file: string): Promise<void>;
  checkContentUpdates(id: string, type: string): Promise<Record<string, string>>;
  updateContent(id: string, type: string, file: string): Promise<void>;
  shaderLoader(id: string): Promise<{ slug: string | null; name: string | null; installed: boolean }>;
  searchModpacks(params: { query: string; sort: string; offset: number }): Promise<{ hits: ModHit[]; total_hits: number }>;
  installModpack(projectId: string): Promise<UiInstance>;
  importModpack(): Promise<UiInstance | null>;
  onModpackProgress(cb: (p: { stage: string; done: number; total: number }) => void): void;
  takeOpenedFiles(): Promise<string[]>;
  onFilesOpened(cb: () => void): void;
  onManualList(cb: (p: { instanceId: string; instance: string; items: { name: string; url: string; fileName: string }[] }) => void): void;
  onManualFound(cb: (p: { instanceId: string; name: string; left: number }) => void): void;
  inspectFile(file: string): Promise<OpenedFile>;
  installFile(file: string, id: string | null): Promise<{ instance?: UiInstance; kind?: ContentType; name?: string; replaced?: string[]; manual?: number }>;
  checkMods(id: string): Promise<ModIssue[]>;
  listShots(): Promise<{ instanceId: string; instance: string; file: string; time: number; thumb: string }[]>;
  viewShot(id: string, file: string): Promise<string>;
  copyShot(id: string, file: string): Promise<void>;
  showShot(id: string, file: string): Promise<void>;
  deleteShot(id: string, file: string): Promise<void>;
  getSkin(): Promise<string | null>;
  pickSkin(): Promise<string | null>;
  skinFromPlayer(name: string): Promise<{ skin: string; slim: boolean }>;
  boostPlan(id: string): Promise<{ mods: { slug: string; title: string; why: string }[]; memoryMb: number; currentMemoryMb: number; vanilla: boolean }>;
  boostApply(id: string): Promise<{ installed: string[]; failed: string[]; memoryMb: number }>;
  fixMods(id: string): Promise<{ fixed: string[]; disabled: string[]; failed: string[]; manual: { name: string; url: string }[] }>;
  listAccounts(): Promise<MsAccount[]>;
  signIn(): Promise<MsAccount>;
  removeAccount(uuid: string): Promise<void>;
  msSignInInfo(): Promise<MsSignInInfo>;
  appInfo(): Promise<AppInfo>;
  pickJava(): Promise<string | null>;
  openDataFolder(): Promise<string>;
  openRepo(): Promise<void>;
  checkUpdateNow(): Promise<"available" | "none" | "error" | "dev">;
  installUpdate(): Promise<void>;
  onUpdate(cb: (e: UpdateEvent) => void): void;
  getSettings(): Promise<UiSettings>;
  saveSettings(patch: Partial<UiSettings>): Promise<UiSettings>;
  launch(id: string, serverId?: string, safe?: boolean, address?: string): Promise<void>;
  pvpPacks(id: string): Promise<{ id: string; icon: string; mods: { slug: string; title: string; icon: string | null; fits: boolean; installed: boolean }[] }[]>;
  pvpInstall(id: string, pack: string): Promise<{ added: string[]; failed: string[] }>;
  listWorlds(id: string): Promise<{ name: string; lastPlayed: number; size: number; icon: string | null; backups: number }[]>;
  listBackups(id: string, w: string): Promise<{ file: string; time: number; size: number }[]>;
  backupWorld(id: string, w: string): Promise<string>;
  restoreWorld(id: string, w: string, f: string): Promise<void>;
  deleteBackup(id: string, w: string, f: string): Promise<void>;
  openBackups(id: string, w: string): Promise<void>;
  openSaves(id: string): Promise<void>;
  searchMaps(q: string): Promise<{ hits: { id: number; name: string; summary: string; author: string; icon: string | null; downloads: number; pageUrl: string }[]; limited: boolean }>;
  installMap(id: string, modId: number): Promise<{ installed?: string; manual?: string }>;
  listLan(): Promise<{ motd: string; host: string; port: number }[]>;
  listProfiles(id: string): Promise<Record<string, string[]>>;
  saveProfile(id: string, name: string): Promise<Record<string, string[]>>;
  applyProfile(id: string, name: string): Promise<void>;
  deleteProfile(id: string, name: string): Promise<Record<string, string[]>>;
  profileStats(): Promise<{ playTimeMs: number; instances: number; mods: number; screenshots: number; worlds: number; topInstance: { name: string; playTimeMs: number } | null; topVersion: string | null; since: string | null }>;
  takeInvite(): Promise<string | null>;
  onInvite(cb: () => void): void;
  copyText(text: string): Promise<void>;
  copyInstance(id: string, withWorlds: boolean): Promise<UiInstance>;
  listServers(): Promise<SavedServer[]>;
  saveServer(server: Partial<SavedServer> & { name: string; address: string }): Promise<SavedServer>;
  removeServer(id: string): Promise<void>;
  pingServer(address: string): Promise<ServerStatus>;
  discordAvailable(): Promise<boolean>;
  kill(id: string): Promise<void>;
  onProgress(cb: (p: { id: string; stage: string; done: number; total: number }) => void): void;
  onLog(cb: (p: { id: string; line: string }) => void): void;
  onState(cb: (p: { id: string; running: boolean; code?: number }) => void): void;
  onCrash(cb: (p: { id: string; info: CrashInfo }) => void): void;
  crashFix(id: string, fix: CrashFix): Promise<void>;
  shareInstance(id: string): Promise<{ path: string; files: number; skippedCurseForge: string[] } | null>;
}

const bridge = (window as unknown as { api: Api }).api;
// The window is see-through (Windows 11 acrylic) when main says so.
if (new URLSearchParams(location.search).has("acrylic")) document.documentElement.classList.add("acrylic");

// Liquid glass: track the pointer on buttons (for the press ripple).
function glassPoint(e: PointerEvent): HTMLElement | null {
  const btn = (e.target as Element | null)?.closest?.(".btn") as HTMLElement | null;
  if (!btn) return null;
  const r = btn.getBoundingClientRect();
  btn.style.setProperty("--mx", `${e.clientX - r.left}px`);
  btn.style.setProperty("--my", `${e.clientY - r.top}px`);
  return btn;
}
document.addEventListener("pointermove", glassPoint);
// Click feel: restart the light ripple from the press point on every press.
document.addEventListener("pointerdown", (e) => {
  const btn = glassPoint(e);
  if (!btn || (btn as HTMLButtonElement).disabled) return;
  btn.classList.remove("tap");
  void btn.offsetWidth; // restart the animation
  btn.classList.add("tap");
});
document.addEventListener("animationend", (e) => (e.target as Element).classList?.remove("tap"));

// Press and hold: after a moment the glass lifts into a lens that leans toward the pointer.
const HOLD_DELAY = 180;
let holdBtn: HTMLElement | null = null;
let holdTimer: number | undefined;

function holdFollow(e: PointerEvent) {
  if (!holdBtn || !holdBtn.classList.contains("held")) return;
  const r = holdBtn.getBoundingClientRect();
  // -1..1 from the centre, a little beyond the edges allowed
  const nx = Math.max(-1.4, Math.min(1.4, (e.clientX - (r.left + r.width / 2)) / (r.width / 2)));
  const ny = Math.max(-1.4, Math.min(1.4, (e.clientY - (r.top + r.height / 2)) / (r.height / 2)));
  holdBtn.style.setProperty("--hx", `${(nx * 4).toFixed(2)}px`);
  holdBtn.style.setProperty("--hy", `${(ny * 3).toFixed(2)}px`);
  holdBtn.style.setProperty("--sx", (Math.abs(nx) * 0.025).toFixed(3));
  holdBtn.style.setProperty("--sy", (Math.abs(ny) * 0.03).toFixed(3));
}

function holdEnd() {
  clearTimeout(holdTimer);
  if (holdBtn) {
    holdBtn.classList.remove("held");
    for (const v of ["--hx", "--hy", "--sx", "--sy"]) holdBtn.style.removeProperty(v);
  }
  holdBtn = null;
}

document.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const btn = (e.target as Element | null)?.closest?.(".btn") as HTMLElement | null;
  if (!btn || (btn as HTMLButtonElement).disabled) return;
  holdEnd();
  holdBtn = btn;
  holdTimer = window.setTimeout(() => {
    if (holdBtn === btn && !(btn as HTMLButtonElement).disabled) {
      btn.classList.add("held");
      holdFollow(e);
    }
  }, HOLD_DELAY);
});
document.addEventListener("pointermove", holdFollow);
document.addEventListener("pointerup", holdEnd);
document.addEventListener("pointercancel", holdEnd);
window.addEventListener("blur", holdEnd);

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

const LOADER_BRANDS: Record<Loader, string> = {
  vanilla: "Vanilla", fabric: "Fabric", quilt: "Quilt", forge: "Forge", neoforge: "NeoForge",
};
const loaderName = (l: Loader) => (l === "vanilla" ? t("loader.vanilla") : LOADER_BRANDS[l]);
/** Progress stages arrive from the main process in English; show them translated. */
const stageText = (stage: string) => (STRINGS.en[`stage.${stage}`] ? t(`stage.${stage}`) : stage);
const MAX_LOG_LINES = 2000;

const state = {
  instances: [] as UiInstance[],
  selected: null as string | null,
  settings: null as UiSettings | null,
  logs: new Map<string, string[]>(),
  busy: new Set<string>(), // installing / starting
  progress: new Map<string, { stage: string; done: number; total: number }>(),
  editing: null as UiInstance | null,
};

// ---------- Glass confirm dialog ----------
// Native confirm() is avoided on purpose: in Electron it can leave text fields unable to
// take typing until the window is reloaded.

/** Whether the optional checkbox of the last askConfirm was ticked. */
let confirmChecked = false;
/** Text typed into askConfirm's optional input. */
let confirmValue = "";
function askConfirm(opts: { title: string; text: string; ok: string; danger?: boolean; check?: string; input?: string; value?: string }): Promise<boolean> {
  const input = $<HTMLInputElement>("#confirm-input");
  input.classList.toggle("hidden", opts.input === undefined);
  input.placeholder = opts.input ?? "";
  input.value = opts.value ?? "";
  input.onkeydown = (e) => e.key === "Enter" && (document.getElementById("confirm-ok") as HTMLButtonElement).click();
  if (opts.input !== undefined) setTimeout(() => input.focus(), 60);
  $("#confirm-check-row").classList.toggle("hidden", !opts.check);
  $("#confirm-check-text").textContent = opts.check ?? "";
  $<HTMLInputElement>("#confirm-check").checked = false;
  const dlg = document.getElementById("confirm-dialog") as HTMLDialogElement;
  const ok = document.getElementById("confirm-ok") as HTMLButtonElement;
  const cancel = document.getElementById("confirm-cancel") as HTMLButtonElement;
  (document.getElementById("confirm-title") as HTMLElement).textContent = opts.title;
  (document.getElementById("confirm-text") as HTMLElement).textContent = opts.text;
  ok.textContent = opts.ok;
  ok.classList.toggle("btn-danger", !!opts.danger);
  ok.classList.toggle("btn-primary", !opts.danger);
  return new Promise((resolve) => {
    const finish = (v: boolean) => {
      confirmChecked = $<HTMLInputElement>("#confirm-check").checked;
      confirmValue = input.value.trim();
      ok.onclick = cancel.onclick = null;
      dlg.oncancel = null;
      dlg.close();
      resolve(v);
    };
    ok.onclick = () => finish(true);
    cancel.onclick = () => finish(false);
    dlg.oncancel = (e) => {
      e.preventDefault();
      finish(false);
    };
    dlg.showModal();
    cancel.focus(); // safe default for destructive questions
  });
}

// ---------- Rendering ----------

function current(): UiInstance | undefined {
  return state.instances.find((i) => i.id === state.selected);
}

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function playTime(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return t("meta.minutes", { n: min });
  return t("meta.hours", { h: Math.floor(min / 60), m: min % 60 });
}

function renderList() {
  const list = $("#instance-list");
  list.replaceChildren();
  for (const inst of state.instances) {
    const li = el("li");
    if (inst.id === state.selected && !homeView) li.classList.add("active");
    const name = el("div", "name");
    if (inst.running) name.append(el("span", "dot"));
    name.append(document.createTextNode(inst.name));
    const text = el("div", "inst-text");
    text.append(name, el("div", "sub", `${inst.mcVersion} · ${loaderName(inst.loader)}${inst.modpack ? ` · ${t("packs.tag")}` : ""}`));
    li.append(text);
    li.onclick = () => select(inst.id);
    li.oncontextmenu = (e) => {
      e.preventDefault();
      openInstanceMenu(inst, e.clientX, e.clientY);
    };
    list.append(li);
  }
  $("#home-btn").classList.toggle("active", homeView);
}

function renderDetail() {
  // Any change of the selected instance (from anywhere in the code) leaves Home.
  if (state.selected !== homeSeen) {
    if (homeSeen !== undefined && state.selected) homeView = false;
    homeSeen = state.selected;
  }
  $("#home").classList.toggle("hidden", !homeView);
  if (homeView) {
    $("#detail").classList.add("hidden");
    $("#empty-state").classList.add("hidden");
    renderHome();
    return;
  }
  const inst = current();
  $("#empty-state").classList.toggle("hidden", state.instances.length > 0);
  $("#detail").classList.toggle("hidden", !inst);
  if (!inst) return;

  $("#d-name").textContent = inst.name;
  const meta = $("#d-meta");
  meta.replaceChildren(
    el("span", "badge", t("meta.minecraft", { v: inst.mcVersion })),
    el("span", "badge", inst.loader === "vanilla" ? loaderName("vanilla") : `${loaderName(inst.loader)} ${inst.loaderVersion ?? t("meta.latest")}`),
    el("span", "", inst.lastPlayed ? t("meta.lastPlayed", { date: new Date(inst.lastPlayed).toLocaleString(tLocale()) }) : t("meta.never")),
  );
  if (inst.playTimeMs) meta.append(el("span", "badge", `⏱ ${t("meta.played", { time: playTime(inst.playTimeMs) })}`));

  const busy = state.busy.has(inst.id);
  const play = $<HTMLButtonElement>("#d-play");
  play.textContent = inst.running ? t("play.stop") : busy ? t("play.preparing") : t("play.play");
  play.classList.toggle("stop", !!inst.running);
  play.disabled = busy && !inst.running;
  $<HTMLButtonElement>("#d-delete").disabled = !!inst.running || busy;
  $<HTMLButtonElement>("#d-boost").disabled = !!inst.running || busy;
  $<HTMLButtonElement>("#d-safe").disabled = !!inst.running || busy;
  $("#d-safe").classList.toggle("hidden", inst.loader === "vanilla");

  const p = state.progress.get(inst.id);
  $("#d-stage").textContent = inst.running ? t("stage.running") : p ? `${stageText(p.stage)}${p.total > 1 ? ` (${p.done}/${p.total})` : ""}` : t("stage.ready");
  $("#d-bar").style.width = inst.running ? "100%" : p && p.total ? `${(100 * p.done) / p.total}%` : "0%";

  const log = $("#d-log");
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
  log.textContent = (state.logs.get(inst.id) ?? []).join("\n");
  if (atBottom) log.scrollTop = log.scrollHeight;
}

function render() {
  renderList();
  renderDetail();
}

function select(id: string) {
  const wasHome = homeView;
  homeView = false;
  if (state.selected !== id || wasHome) {
    resetMods();
    const d = $("#detail");
    d.classList.remove("swap");
    void d.offsetWidth; // restart the slide-in
    d.classList.add("swap");
  }
  state.selected = id;
  render();
  refreshCounts();
  refreshActiveTab();
}

function appendLog(id: string, line: string) {
  const lines = state.logs.get(id) ?? [];
  lines.push(line);
  if (lines.length > MAX_LOG_LINES) lines.splice(0, lines.length - MAX_LOG_LINES);
  state.logs.set(id, lines);
}

async function refresh() {
  state.instances = await bridge.listInstances();
  if (!state.instances.some((i) => i.id === state.selected)) state.selected = state.instances[0]?.id ?? null;
  render();
}

// ---------- Instance dialog ----------

const instDialog = $<HTMLDialogElement>("#instance-dialog");
const instForm = $<HTMLFormElement>("#instance-form");
const field = <T extends HTMLElement = HTMLInputElement>(form: HTMLFormElement, name: string) =>
  form.elements.namedItem(name) as unknown as T;

function selectedLoader(): Loader {
  return (instForm.querySelector<HTMLInputElement>('input[name="loader"]:checked')?.value ?? "vanilla") as Loader;
}

async function fillVersions(keep?: string) {
  const select = field<HTMLSelectElement>(instForm, "mcVersion");
  select.replaceChildren(new Option(t("inst.loadingOpt"), ""));
  try {
    const versions = await bridge.listVersions(field(instForm, "snapshots").checked);
    select.replaceChildren(...versions.map((v) => new Option(v.type === "snapshot" ? t("inst.snapshot", { v: v.id }) : v.id, v.id)));
    if (keep && versions.some((v) => v.id === keep)) select.value = keep;
    else if (keep) {
      select.prepend(new Option(keep, keep));
      select.value = keep;
    }
  } catch (err) {
    select.replaceChildren(new Option(t("inst.versionsFail"), ""));
  }
  await fillLoaderVersions(state.editing?.loaderVersion);
}

let loaderRequest = 0;
async function fillLoaderVersions(keep?: string) {
  const loader = selectedLoader();
  const mc = field<HTMLSelectElement>(instForm, "mcVersion").value;
  const select = field<HTMLSelectElement>(instForm, "loaderVersion");
  $("#loader-version-label").classList.toggle("hidden", loader === "vanilla");
  const submit = $<HTMLButtonElement>("#instance-submit");
  $("#instance-error").textContent = "";
  submit.disabled = false;
  if (loader === "vanilla" || !mc) return;

  const req = ++loaderRequest;
  select.replaceChildren(new Option(t("inst.loadingOpt"), ""));
  try {
    const versions = await bridge.listLoaderVersions(loader, mc);
    if (req !== loaderRequest) return;
    if (versions.length === 0) {
      select.replaceChildren(new Option(t("inst.noneAvailable"), ""));
      $("#instance-error").textContent = t("inst.noRelease", { loader: loaderName(loader), mc });
      submit.disabled = true;
      return;
    }
    select.replaceChildren(
      new Option(t("inst.latestStable"), ""),
      ...versions.map((v) => new Option(v.stable ? v.version : t("inst.unstable", { v: v.version }), v.version)),
    );
    if (keep) select.value = keep;
  } catch {
    if (req === loaderRequest) select.replaceChildren(new Option(t("inst.loaderFail"), ""));
  }
}

$("#repair-btn").onclick = async () => {
  const inst = state.editing;
  if (!inst) return;
  try {
    await bridge.repairInstance(inst.id);
    $("#repair-msg").textContent = t("inst.repaired");
  } catch (err) {
    $("#repair-msg").textContent = errText(err);
  }
};

function openInstanceDialog(inst: UiInstance | null) {
  state.editing = inst;
  instForm.reset();
  $("#instance-title").textContent = inst ? t("inst.edit", { name: inst.name }) : t("inst.new");
  $("#instance-submit").textContent = inst ? t("common.save") : t("common.create");
  $("#instance-error").textContent = "";
  field(instForm, "snapshots").checked = state.settings?.showSnapshots ?? false;
  if (inst) {
    field(instForm, "name").value = inst.name;
    instForm.querySelector<HTMLInputElement>(`input[name="loader"][value="${inst.loader}"]`)!.checked = true;
    field(instForm, "memoryMb").value = inst.memoryMb ? String(inst.memoryMb) : "";
    field(instForm, "javaPath").value = inst.javaPath ?? "";
    field(instForm, "jvmArgs").value = inst.jvmArgs ?? "";
    field(instForm, "width").value = inst.width ? String(inst.width) : "";
    field(instForm, "height").value = inst.height ? String(inst.height) : "";
    field(instForm, "autoUpdate").checked = !!inst.autoUpdate;
  }
  $("#repair-row").classList.toggle("hidden", !inst);
  $("#repair-msg").textContent = t("inst.repairHint");
  $<HTMLButtonElement>("#repair-btn").disabled = !!inst?.running;
  $("#loader-version-label").classList.toggle("hidden", selectedLoader() === "vanilla");
  fillVersions(inst?.mcVersion);
  instDialog.showModal();
  // Put the cursor in Name so typing always goes there.
  const nameInput = field(instForm, "name");
  requestAnimationFrame(() => {
    nameInput.focus();
    if (inst) nameInput.select();
  });
}

instForm.addEventListener("change", (e) => {
  const name = (e.target as HTMLInputElement).name;
  if (name === "snapshots") fillVersions(field<HTMLSelectElement>(instForm, "mcVersion").value);
  if (name === "mcVersion" || name === "loader") fillLoaderVersions();
});

instForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const num = (name: string) => {
    const v = field(instForm, name).value.trim();
    return v ? Number(v) : undefined;
  };
  const loader = selectedLoader();
  const data: Partial<UiInstance> = {
    name: field(instForm, "name").value.trim(),
    mcVersion: field<HTMLSelectElement>(instForm, "mcVersion").value,
    loader,
    loaderVersion: loader === "vanilla" ? undefined : field<HTMLSelectElement>(instForm, "loaderVersion").value || undefined,
    memoryMb: num("memoryMb"),
    javaPath: field(instForm, "javaPath").value.trim() || undefined,
    jvmArgs: field(instForm, "jvmArgs").value.trim() || undefined,
    width: num("width"),
    height: num("height"),
    autoUpdate: field(instForm, "autoUpdate").checked || undefined,
  };
  if (!data.mcVersion) {
    $("#instance-error").textContent = t("inst.pickVersion");
    return;
  }
  try {
    const saved = state.editing ? await bridge.updateInstance(state.editing.id, data) : await bridge.createInstance(data);
    instDialog.close();
    resetMods(); // game or loader version may have changed
    state.selected = saved.id;
    await refresh();
    refreshCounts();
    refreshActiveTab();
  } catch (err) {
    $("#instance-error").textContent = String((err as Error).message ?? err);
  }
});

// ---------- Settings (iOS-style grouped list; every change saves immediately) ----------

const setDialog = $<HTMLDialogElement>("#settings-dialog");
let appInfo: AppInfo = { version: "", totalMemMb: 8192, systemLocale: "en", packaged: false };

function fmtGb(mb: number): string {
  const n = Intl.NumberFormat(tLocale(), { maximumFractionDigits: 1 }).format(mb / 1024);
  return t("unit.gb", { n });
}

const THEMES: Record<string, string> = {
  green: "#5be37a", blue: "#5aa8ff", purple: "#b48cff", pink: "#ff7ac0", orange: "#ffad4a",
  red: "#ff6b6b", yellow: "#ffd84a", teal: "#3fd8c5", white: "#e9ecf3",
  sunset: "linear-gradient(135deg, #ff9f43, #ff5f9e)", ocean: "linear-gradient(135deg, #3aa0ff, #2fe0c8)", aurora: "linear-gradient(135deg, #4cd97b, #a67cff)",
};
/** Accent colour and background light, applied to the whole window. */
function applyLook(s: UiSettings | null) {
  const theme = s?.theme && s.theme !== "green" ? s.theme : "";
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  document.documentElement.dataset.bg = s?.background ?? "calm";
  document.documentElement.dataset.mode = s?.mode === "light" ? "light" : "dark";
  const scale = Math.min(130, Math.max(80, s?.uiScale ?? 100));
  (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = scale === 100 ? "" : String(scale / 100);
}
function renderThemePick() {
  const cur = state.settings?.theme ?? "green";
  $("#theme-pick").replaceChildren(
    ...Object.entries(THEMES).map(([name, color]) => {
      const b = el("button", name === cur ? "on" : "") as HTMLButtonElement;
      b.type = "button";
      b.title = t(`theme.${name}`);
      b.setAttribute("aria-label", t(`theme.${name}`));
      b.style.setProperty("--sw", color);
      b.onclick = async () => {
        await saveSetting({ theme: name });
        applyLook(state.settings);
        renderThemePick();
      };
      return b;
    }),
  );
  $<HTMLSelectElement>("#set-background").value = state.settings?.background ?? "calm";
  const mode = state.settings?.mode === "light" ? "light" : "dark";
  document.querySelectorAll<HTMLButtonElement>("#mode-pick .pill").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  const size = state.settings?.uiScale ?? 100;
  const slider = $<HTMLInputElement>("#set-ui-size");
  slider.value = String(size);
  slider.style.setProperty("--fill", `${((size - 80) / 50) * 100}%`);
  $("#ui-size-value").textContent = `${size}%`;
}
document.querySelectorAll<HTMLButtonElement>("#mode-pick .pill").forEach((b) => {
  b.onclick = async () => {
    await saveSetting({ mode: b.dataset.mode });
    applyLook(state.settings);
    renderThemePick();
  };
});
// Size: preview while dragging, save when let go (so the slider doesn't jump under the mouse).
$<HTMLInputElement>("#set-ui-size").oninput = (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  $("#ui-size-value").textContent = `${v}%`;
  (e.target as HTMLInputElement).style.setProperty("--fill", `${((v - 80) / 50) * 100}%`);
};
$<HTMLInputElement>("#set-ui-size").onchange = async (e) => {
  await saveSetting({ uiScale: Number((e.target as HTMLInputElement).value) });
  applyLook(state.settings);
};
$<HTMLSelectElement>("#set-background").onchange = async (e) => {
  await saveSetting({ background: (e.target as HTMLSelectElement).value });
  applyLook(state.settings);
};

async function saveSetting(patch: Partial<UiSettings>) {
  state.settings = await bridge.saveSettings(patch);
}

function memoryMax(): number {
  // Leave Windows at least 1 GB; round down to 512 MB steps.
  return Math.max(2048, Math.floor((appInfo.totalMemMb - 1024) / 512) * 512);
}

function renderSettings() {
  renderThemePick();
  const s = state.settings!;
  // Language: System + every supported language
  const pick = $("#lang-pick");
  const choices = [{ code: "system", name: t("set.langSystem") }, ...LANGUAGES];
  pick.replaceChildren(
    ...choices.map((c) => {
      const b = el("button", "pill", c.name) as HTMLButtonElement;
      b.type = "button";
      b.setAttribute("role", "radio");
      const on = (s.language || "system") === c.code;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
      b.onclick = async () => {
        await saveSetting({ language: c.code });
        setLanguage(resolveLanguage(c.code, appInfo.systemLocale));
        rerenderAll();
      };
      return b;
    }),
  );

  $<HTMLInputElement>("#set-snapshots").checked = s.showSnapshots;
  $<HTMLInputElement>("#set-minimize").checked = s.closeOnLaunch;
  const discordBox = $<HTMLInputElement>("#set-discord");
  discordBox.checked = s.discordPresence && discordOk;
  discordBox.disabled = !discordOk;
  $("#set-discord-soon").classList.toggle("hidden", discordOk);

  const mem = $<HTMLInputElement>("#set-memory");
  mem.max = String(memoryMax());
  mem.value = String(Math.min(Math.max(s.memoryMb, 1024), memoryMax()));
  $("#set-memory-value").textContent = fmtGb(Number(mem.value));
  $("#set-memory-hint").textContent = t("set.memoryHint", { total: fmtGb(appInfo.totalMemMb) });
  paintRange(mem);

  const javaPath = $("#set-java-path");
  javaPath.textContent = s.javaPath || t("set.javaAuto");
  javaPath.title = s.javaPath;
  $("#set-java-reset").classList.toggle("hidden", !s.javaPath);

  $<HTMLInputElement>("#set-jvm").value = s.jvmArgs;

  const ms = activeMs();
  $("#set-account-name").textContent = ms ? ms.name : `${s.username} · ${t("profile.offline").replace(" ▾", "")}`;
  $("#set-version").textContent = appInfo.version ? `v${appInfo.version}` : "";
}

/** Fills the slider track up to the thumb (Chromium has no native "filled" style). */
function paintRange(r: HTMLInputElement) {
  const pct = ((Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100;
  r.style.setProperty("--fill", `${pct}%`);
}

function openSettings() {
  $("#set-update-status").textContent = "";
  renderSettings();
  setDialog.showModal();
}

$<HTMLInputElement>("#set-snapshots").onchange = (e) => saveSetting({ showSnapshots: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("#set-minimize").onchange = (e) => saveSetting({ closeOnLaunch: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("#set-discord").onchange = (e) => saveSetting({ discordPresence: (e.target as HTMLInputElement).checked });
let discordOk = false;
$<HTMLInputElement>("#set-memory").addEventListener("input", (e) => {
  const r = e.target as HTMLInputElement;
  $("#set-memory-value").textContent = fmtGb(Number(r.value));
  paintRange(r);
});
$<HTMLInputElement>("#set-memory").addEventListener("change", (e) => saveSetting({ memoryMb: Number((e.target as HTMLInputElement).value) }));
$("#set-java-browse").onclick = async () => {
  const file = await bridge.pickJava();
  if (!file) return;
  await saveSetting({ javaPath: file });
  renderSettings();
};
$("#set-java-reset").onclick = async () => {
  await saveSetting({ javaPath: "" });
  renderSettings();
};
$<HTMLInputElement>("#set-jvm").addEventListener("change", (e) => saveSetting({ jvmArgs: (e.target as HTMLInputElement).value.trim() }));
$("#set-accounts").onclick = () => $("#account-switch").click();
$("#set-open-folder").onclick = () => bridge.openDataFolder();
$("#set-github").onclick = () => bridge.openRepo();
$("#set-check-updates").onclick = async () => {
  const btn = $<HTMLButtonElement>("#set-check-updates");
  const status = $("#set-update-status");
  btn.disabled = true;
  status.textContent = t("set.checking");
  const result = await bridge.checkUpdateNow().catch(() => "error" as const);
  status.textContent =
    result === "none" ? t("set.upToDate") : result === "available" ? t("set.updateFound") : result === "dev" ? t("set.devBuild") : t("set.checkFailed");
  btn.disabled = false;
};

/** Redraws everything after a language change. */
function rerenderAll() {
  applyI18n();
  render();
  if (mods.loaded) renderMods();
  renderProfile();
  const accDlg = document.getElementById("accounts-dialog") as HTMLDialogElement;
  if (accDlg.open) renderAccounts();
  if (setDialog.open) renderSettings();
  if (instDialog.open) {
    $("#instance-title").textContent = state.editing ? t("inst.edit", { name: state.editing.name }) : t("inst.new");
    $("#instance-submit").textContent = state.editing ? t("common.save") : t("common.create");
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-close]").forEach((b) => {
  b.onclick = () => b.closest("dialog")?.close();
});

// ---------- Actions ----------

$("#new-instance").onclick = () => openInstanceDialog(null);
$("#empty-create").onclick = () => openInstanceDialog(null);
$("#settings-x").onclick = () => setDialog.close();
$("#open-settings").onclick = openSettings;
$("#d-edit").onclick = () => current() && openInstanceDialog(current()!);
$("#d-folder").onclick = () => current() && bridge.openFolder(current()!.id);
$("#d-clear").onclick = () => {
  if (current()) state.logs.set(current()!.id, []);
  renderDetail();
};
$("#d-delete").onclick = async () => {
  const inst = current();
  if (!inst) return;
  const sure = await askConfirm({
    title: t("confirm.deleteTitle", { name: inst.name }),
    text: t("confirm.deleteText"),
    ok: t("confirm.delete"),
    danger: true,
  });
  if (!sure) return;
  await bridge.deleteInstance(inst.id);
  await refresh();
};
/** Starts an instance, optionally joining a saved server. Progress and errors show on its page. */
async function startGame(id: string, serverId?: string, safe = false, address?: string) {
  const inst = state.instances.find((i) => i.id === id);
  if (!inst || inst.running || state.busy.has(id)) return;
  state.busy.add(id);
  state.logs.set(id, []);
  renderDetail();
  try {
    if (!safe && !(await preLaunchCheck(inst))) return;
    await bridge.launch(id, serverId, safe, address);
  } catch (err) {
    const msg = String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
    appendLog(id, t("launch.failed", { msg }));
    state.progress.set(id, { stage: t("stage.failed"), done: 0, total: 0 });
  } finally {
    state.busy.delete(id);
    await refresh();
  }
}

$("#d-play").onclick = async () => {
  const inst = current();
  if (!inst) return;
  if (inst.running) {
    await bridge.kill(inst.id);
    return;
  }
  startGame(inst.id);
};

// ---------- Tabs ----------

type ContentType = "mod" | "resourcepack" | "shader";
const CONTENT_TYPES: ContentType[] = ["mod", "resourcepack", "shader"];
const CONTENT_DIRS: Record<ContentType, string> = { mod: "mods", resourcepack: "resourcepacks", shader: "shaderpacks" };
type TabName = "log" | ContentType | "worlds" | "pvp";
let activeTab: TabName = "log";
const isContentTab = (t: TabName): t is ContentType => t === "mod" || t === "resourcepack" || t === "shader";
/** Reloads whatever the current tab shows (after switching instance or changing things). */
function refreshActiveTab() {
  if (isContentTab(activeTab)) loadMods();
  else if (activeTab === "worlds") loadWorlds();
  else if (activeTab === "pvp") loadPvp();
}

function showTab(tab: TabName) {
  const switching = tab !== activeTab;
  activeTab = tab;
  document.querySelectorAll<HTMLElement>(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  $("#tab-log").classList.toggle("hidden", tab !== "log");
  $("#tab-mods").classList.toggle("hidden", !isContentTab(tab));
  $("#tab-worlds").classList.toggle("hidden", tab !== "worlds");
  $("#tab-pvp").classList.toggle("hidden", tab !== "pvp");
  if (tab === "worlds") loadWorlds();
  if (tab === "pvp") loadPvp();
  if (isContentTab(tab)) {
    if (switching || mods.type !== tab) {
      mods.type = tab;
      resetMods(false);
    }
    loadMods();
  }
}
document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => {
  tab.onclick = () => showTab(tab.dataset.tab as TabName);
});

// ---------- Content: mods, resource packs, shaders ----------

const mods = {
  type: "mod" as ContentType,
  view: "installed" as "installed" | "browse" | "favs",
  loaded: false,
  installed: [] as InstalledMod[],
  installedProjects: new Set<string>(),
  updates: {} as Record<string, string>,
  hits: [] as ModHit[],
  total: 0,
  next: { offset: 0, cfOffset: 0 }, // each site pages separately
  hasMore: false,
  searching: false,
  searchSeq: 0,
  busy: new Set<string>(), // project ids or file names with an operation in flight
  error: "",
  selecting: false, // "Select" mode in the installed list
  picked: new Set<string>(), // file names ticked in Select mode
};

/** Clears loaded content. `all` also forgets the per-tab counts (used when switching instance). */
function resetMods(all = true) {
  Object.assign(mods, {
    loaded: false, installed: [], installedProjects: new Set(), updates: {}, hits: [], total: 0, error: "", view: mods.view,
    next: { offset: 0, cfOffset: 0 }, hasMore: false,
  });
  mods.busy.clear();
  mods.selecting = false;
  mods.picked.clear();
  ($("#mod-search") as HTMLInputElement).value = "";
  if (all) for (const t of CONTENT_TYPES) $(`#count-${t}`).textContent = "";
}

function errText(err: unknown): string {
  return String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

const compactNum = (n: number) => compact(n);
function compact(n: number): string {
  return Intl.NumberFormat(tLocale(), { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

/** Small badge saying which site a result comes from; for CurseForge it links to the official project page. */
function sourceBadge(source?: "modrinth" | "curseforge", pageUrl?: string): HTMLElement {
  const cf = source === "curseforge";
  if (cf && pageUrl) {
    const a = el("button", "src-badge cf link", "CurseForge ↗") as HTMLButtonElement;
    a.type = "button";
    a.title = pageUrl;
    a.onclick = (e) => {
      e.stopPropagation();
      bridge.openCurseForge(pageUrl);
    };
    return a;
  }
  return el("span", `src-badge ${cf ? "cf" : "mr"}`, cf ? "CurseForge" : "Modrinth");
}

/** "by <author>": for CurseForge, a link to the official project page (attribution). */
function authorLine(author: string | undefined, pageUrl?: string): HTMLElement {
  const text = t("mods.by", { author: author ?? "?" });
  if (!pageUrl) return el("span", "by", text);
  const a = el("button", "by by-link", text) as HTMLButtonElement;
  a.type = "button";
  a.title = pageUrl;
  a.onclick = (e) => {
    e.stopPropagation();
    bridge.openCurseForge(pageUrl);
  };
  return a;
}

/** Files CurseForge authors keep off other launchers: open their official pages and say so. */
function handleManual(manual: { name: string; url: string }[]) {
  if (!manual.length) return;
  for (const m of manual.slice(0, 3)) bridge.openCurseForge(m.url);
  mods.error = t("cf.manual", { names: manual.map((m) => m.name).join(", ") });
}

function modIcon(url: string | null | undefined, title: string): HTMLElement {
  if (url) {
    const img = document.createElement("img");
    img.className = "mod-icon";
    img.src = url;
    img.alt = "";
    img.loading = "lazy";
    img.onerror = () => img.replaceWith(el("div", "mod-icon", title.charAt(0).toUpperCase()));
    return img;
  }
  return el("div", "mod-icon", title.charAt(0).toUpperCase());
}

/** Counts on all three content tabs. */
async function refreshCounts() {
  const inst = current();
  if (!inst) return;
  const lists = await Promise.all(CONTENT_TYPES.map((t) => bridge.listContent(inst.id, t).catch(() => [])));
  if (inst.id !== state.selected) return;
  CONTENT_TYPES.forEach((t, i) => ($(`#count-${t}`).textContent = lists[i].length ? String(lists[i].length) : ""));
}

async function refreshInstalled() {
  const inst = current();
  if (!inst) return;
  const type = mods.type;
  const [list, projects] = await Promise.all([bridge.listContent(inst.id, type), bridge.installedProjects(inst.id, type)]);
  if (inst.id !== state.selected || type !== mods.type) return;
  mods.installed = list;
  mods.installedProjects = new Set(projects);
  $(`#count-${type}`).textContent = list.length ? String(list.length) : "";
}

/** Mods and shaders need a loader; resource packs work on any instance. */
function contentBlocked(inst: UiInstance): boolean {
  return inst.loader === "vanilla" && mods.type !== "resourcepack";
}

async function loadMods() {
  const inst = current();
  if (!inst) return;
  if (!mods.loaded) {
    mods.loaded = true;
    if (contentBlocked(inst)) mods.view = "installed";
    await refreshInstalled().catch((e) => (mods.error = errText(e)));
    if (mods.view === "browse") await runSearch(true);
  }
  renderMods();
  renderShaderBanner();
}

async function runSearch(fresh: boolean) {
  const inst = current();
  if (!inst || contentBlocked(inst)) return;
  const seq = ++mods.searchSeq;
  const type = mods.type;
  mods.searching = true;
  mods.error = "";
  if (fresh) mods.hits = [];
  renderMods();
  try {
    const res = await bridge.searchContent(inst.id, type, {
      query: ($("#mod-search") as HTMLInputElement).value.trim(),
      sort: ($("#mod-sort") as HTMLSelectElement).value,
      category: type === "mod" ? ($("#mod-cat") as HTMLSelectElement).value || undefined : undefined,
      offset: fresh ? 0 : mods.next.offset,
      cfOffset: fresh ? 0 : mods.next.cfOffset,
    });
    if (seq !== mods.searchSeq || type !== mods.type) return;
    mods.hits = fresh ? res.hits : [...mods.hits, ...res.hits];
    mods.total = res.total_hits;
    mods.next = res.next;
    mods.hasMore = res.hasMore;
  } catch (err) {
    if (seq === mods.searchSeq) mods.error = errText(err);
  } finally {
    if (seq === mods.searchSeq) {
      mods.searching = false;
      renderMods();
    }
  }
}

/** Shaders need Iris/Oculus: offer to install it when it's missing. */
let shaderBannerSeq = 0;
async function renderShaderBanner() {
  const banner = $("#shader-banner");
  const inst = current();
  if (!inst || mods.type !== "shader" || inst.loader === "vanilla") {
    banner.classList.add("hidden");
    return;
  }
  const seq = ++shaderBannerSeq;
  const status = await bridge.shaderLoader(inst.id).catch(() => null);
  if (seq !== shaderBannerSeq || mods.type !== "shader" || !status?.slug) return;
  banner.classList.toggle("hidden", status.installed);
  if (status.installed) return;
  $("#shader-banner-text").textContent = t("shaders.needLoader", { name: status.name! });
  const btn = $<HTMLButtonElement>("#shader-banner-btn");
  btn.textContent = t("shaders.installLoader", { name: status.name! });
  btn.disabled = false;
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = t("mods.installing");
    try {
      const res = await bridge.installContent(inst.id, "mod", status.slug!);
      appendLog(inst.id, t("mods.installedWith", { a: res.installed[0], b: res.installed.slice(1).join(", ") || "—" }));
      await refreshCounts();
    } catch (err) {
      mods.error = errText(err);
      renderMods();
    }
    renderShaderBanner();
  };
}

function renderMods() {
  const inst = current();
  if (!inst) return;
  const type = mods.type;
  const browse = mods.view === "browse";
  document.querySelectorAll<HTMLButtonElement>("[data-modview]").forEach((b) =>
    b.classList.toggle("active", b.dataset.modview === mods.view),
  );
  const blocked = contentBlocked(inst);
  $<HTMLInputElement>("#mod-search").placeholder = t(`search.${type}`);
  $("#mod-search").classList.toggle("hidden", !browse || blocked);
  $("#mod-sort").classList.toggle("hidden", !browse || blocked);
  $("#mod-cat").classList.toggle("hidden", !browse || blocked || type !== "mod");
  const favs = mods.view === "favs";
  $("#mod-select").classList.toggle("hidden", browse || favs || !mods.installed.length);
  $("#mod-profiles").classList.toggle("hidden", browse || favs || type !== "mod" || blocked);
  $("#mod-select").textContent = mods.selecting ? t("bulk.done") : t("bulk.select");
  renderBulkBar();
  $("#mod-updates").classList.toggle("hidden", browse || favs || !mods.installed.some((m) => m.meta));
  $("#mod-folder").classList.toggle("hidden", browse || favs);

  const note = $("#mods-note");
  const list = $("#mod-list");
  list.replaceChildren();
  $("#mod-more").classList.add("hidden");

  if (mods.error) note.textContent = mods.error;
  else if (blocked) note.textContent = t(type === "shader" ? "shaders.vanillaNote" : "mods.vanillaNote");
  else if (browse) {
    note.textContent = mods.searching && !mods.hits.length
      ? t("mods.searching")
      : t(`count.${type}`, { n: compact(mods.total), loader: loaderName(inst.loader), mc: inst.mcVersion });
  } else if (!mods.installed.length) {
    note.textContent = t(`none.${type}`);
  } else {
    note.textContent = type === "mod" ? "" : t(`hint.${type}`); // where to turn packs/shaders on in-game
  }

  if (favs) {
    const mine = favList().filter((f) => f.type === type);
    note.textContent = blocked ? note.textContent : mine.length ? t("fav.note", { n: mine.length }) : t("fav.empty");
    if (!blocked) {
      for (const f of mine) {
        const hit: ModHit = { project_id: f.projectId, slug: "", title: f.title, description: "", author: "", downloads: 0, icon_url: f.iconUrl, date_modified: "", source: f.projectId.startsWith("cf:") ? "curseforge" : "modrinth" };
        list.append(renderHit(inst, hit, true));
      }
      const missing = mine.filter((f) => !mods.installedProjects.has(f.projectId));
      if (missing.length > 1) {
        const all = el("button", "btn btn-primary btn-small fav-all", t("fav.installAll", { n: missing.length })) as HTMLButtonElement;
        all.onclick = async () => {
          all.disabled = true;
          for (const f of missing) await installHit(inst, { project_id: f.projectId, slug: "", title: f.title, description: "", author: "", downloads: 0, icon_url: f.iconUrl, date_modified: "" });
        };
        note.append(" ", all);
      }
    }
  } else if (browse && !blocked) {
    for (const hit of mods.hits) list.append(renderHit(inst, hit));
    const more = $<HTMLButtonElement>("#mod-more");
    more.classList.toggle("hidden", !mods.hasMore || mods.hits.length === 0);
    more.disabled = mods.searching;
    more.textContent = mods.searching ? t("mods.loading") : t("mods.more");
  } else if (!browse) {
    for (const mod of mods.installed) list.append(renderInstalled(inst, mod));
  }
}

function renderHit(inst: UiInstance, hit: ModHit, compact = false): HTMLElement {
  const type = mods.type;
  const li = el("li", "mod");
  const body = el("div", "mod-body");
  const title = el("div", "mod-title", hit.title);
  title.append(authorLine(hit.author, hit.source === "curseforge" ? hit.page_url : undefined), sourceBadge(hit.source, hit.page_url));
  if (compact) body.append(title);
  else
    body.append(
      title,
      el("div", "mod-desc", hit.description),
      el("div", "mod-sub", t("mods.stats", { n: compactNum(hit.downloads), date: new Date(hit.date_modified).toLocaleDateString(tLocale()) })),
    );
  const btn = el("button", "btn btn-primary btn-small") as HTMLButtonElement;
  const installed = mods.installedProjects.has(hit.project_id);
  const busy = mods.busy.has(hit.project_id);
  btn.textContent = busy ? t("mods.installing") : installed ? t("mods.isInstalled") : t("mods.install");
  btn.disabled = busy || installed;
  if (installed) btn.className = "btn btn-small btn-installed";
  btn.onclick = () => installHit(inst, hit);
  // Click anywhere else on the row for the details page.
  li.classList.add("clickable");
  li.onclick = (e) => {
    if (!(e.target as HTMLElement).closest("button, a")) openDetails(inst, hit);
  };
  const actions = el("div", "mod-actions");
  actions.append(starButton(hit), btn);
  li.append(modIcon(hit.icon_url, hit.title), body, actions);
  return li;
}

async function installHit(inst: UiInstance, hit: ModHit) {
  const type = mods.type;
  mods.busy.add(hit.project_id);
  renderMods();
  try {
    const res = await bridge.installContent(inst.id, type, hit.project_id);
    if (res.installed.length > 1) appendLog(inst.id, t("mods.installedWith", { a: res.installed[0], b: res.installed.slice(1).join(", ") }));
    await refreshInstalled();
    handleManual(res.manual);
    if (res.installed.length) toast(t("toast.installed", { name: res.installed.join(", ") }));
  } catch (err) {
    mods.error = t("mods.installFail", { name: hit.title, err: errText(err) });
    toast(t("mods.installFail", { name: hit.title, err: errText(err) }), "error");
  } finally {
    mods.busy.delete(hit.project_id);
    renderMods();
  }
}

function renderInstalled(inst: UiInstance, mod: InstalledMod): HTMLElement {
  const type = mods.type;
  const li = el("li", mod.enabled ? "mod" : "mod disabled");
  const name = mod.meta?.title ?? mod.filename.replace(/\.(jar|zip)$/i, "");
  const body = el("div", "mod-body");
  const title = el("div", "mod-title", name);
  if (mod.meta?.dependency) title.append(el("span", "tag", t("mods.tagDep")));
  if (!mod.meta) title.append(el("span", "tag", t("mods.tagManual")));
  if (mod.meta?.source === "curseforge") title.append(authorLine(mod.meta.author, mod.meta.pageUrl), sourceBadge("curseforge", mod.meta.pageUrl));
  const sub = el("div", "mod-sub");
  if (mod.meta) sub.append(el("span", "", mod.meta.versionNumber));
  sub.append(el("span", "", mod.filename));
  body.append(title, sub);

  const actions = el("div", "mod-actions");
  const busy = mods.busy.has(mod.filename);
  const update = mods.updates[mod.filename];
  if (update) {
    const up = el("button", "btn btn-small btn-primary", busy ? t("mods.updating") : t("mods.updateTo", { v: update })) as HTMLButtonElement;
    up.disabled = busy;
    up.onclick = () => modOp(mod.filename, async () => {
      await bridge.updateContent(inst.id, type, mod.filename);
      delete mods.updates[mod.filename];
    });
    actions.append(up);
  }

  const sw = el("label", "switch");
  sw.title = mod.enabled ? t("mods.disable") : t("mods.enable");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = mod.enabled;
  box.disabled = busy || !!inst.running;
  box.setAttribute("aria-label", t("mods.enabledAria", { name }));
  box.onchange = () => modOp(mod.filename, () => bridge.setContentEnabled(inst.id, type, mod.filename, box.checked));
  sw.append(box, el("span"));

  const rm = el("button", "btn btn-small btn-ghost danger", t("mods.remove")) as HTMLButtonElement;
  rm.disabled = busy || !!inst.running;
  rm.onclick = async () => {
    const sure = await askConfirm({ title: t("confirm.removeModTitle", { name }), text: t(`confirm.removeText.${type}`), ok: t("confirm.remove"), danger: true });
    if (!sure) return;
    modOp(mod.filename, () => bridge.removeContent(inst.id, type, mod.filename));
  };
  actions.append(sw, rm);
  if (mods.selecting) {
    const pick = document.createElement("input");
    pick.type = "checkbox";
    pick.className = "pick";
    pick.checked = mods.picked.has(mod.filename);
    pick.setAttribute("aria-label", name);
    pick.onchange = () => {
      if (pick.checked) mods.picked.add(mod.filename);
      else mods.picked.delete(mod.filename);
      li.classList.toggle("picked", pick.checked);
      renderBulkBar();
    };
    li.classList.add("selecting");
    li.classList.toggle("picked", pick.checked);
    li.onclick = (e) => {
      if (!(e.target as HTMLElement).closest("button, .switch, input")) pick.click();
    };
    li.append(pick);
  }
  li.append(modIcon(mod.meta?.iconUrl, name), body, actions);
  return li;
}

async function modOp(key: string, fn: () => Promise<unknown>) {
  mods.busy.add(key);
  mods.error = "";
  renderMods();
  try {
    await fn();
    await refreshInstalled();
  } catch (err) {
    mods.error = errText(err);
  } finally {
    mods.busy.delete(key);
    renderMods();
    if (mods.type === "mod") renderShaderBanner();
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-modview]").forEach((b) => {
  b.onclick = async () => {
    mods.view = b.dataset.modview as "installed" | "browse" | "favs";
    mods.error = "";
    renderMods();
    if (mods.view === "browse" && mods.hits.length === 0) await runSearch(true);
    if (mods.view === "installed" || mods.view === "favs") {
      await refreshInstalled();
      renderMods();
    }
  };
});

let searchTimer: number | undefined;
$("#mod-search").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => runSearch(true), 300);
});
$("#mod-sort").addEventListener("change", () => runSearch(true));
$("#mod-cat").addEventListener("change", () => runSearch(true));
$("#mod-more").onclick = () => runSearch(false);
$("#mod-folder").onclick = () => current() && bridge.openFolder(current()!.id, CONTENT_DIRS[mods.type]);
$("#mod-updates").onclick = async () => {
  const inst = current();
  if (!inst) return;
  const btn = $<HTMLButtonElement>("#mod-updates");
  btn.disabled = true;
  btn.textContent = t("mods.checking");
  try {
    mods.updates = await bridge.checkContentUpdates(inst.id, mods.type);
    const n = Object.keys(mods.updates).length;
    mods.error = "";
    renderMods();
    $("#mods-note").textContent = n ? t("mods.updatesFound", { n }) : t("mods.upToDate");
  } catch (err) {
    mods.error = errText(err);
    renderMods();
  } finally {
    btn.disabled = false;
    btn.textContent = t("mods.checkUpdates");
  }
};

// ---------- Modpacks ----------

const packDialog = $<HTMLDialogElement>("#modpacks-dialog");
const packs = { hits: [] as ModHit[], total: 0, searching: false, seq: 0, installing: null as string | null };

async function packSearch(fresh: boolean) {
  const seq = ++packs.seq;
  packs.searching = true;
  if (fresh) packs.hits = [];
  renderPacks();
  try {
    const res = await bridge.searchModpacks({
      query: $<HTMLInputElement>("#pack-search").value.trim(),
      sort: $<HTMLSelectElement>("#pack-sort").value,
      offset: fresh ? 0 : packs.hits.length,
    });
    if (seq !== packs.seq) return;
    packs.hits = fresh ? res.hits : [...packs.hits, ...res.hits];
    packs.total = res.total_hits;
    $("#pack-note").textContent = "";
  } catch (err) {
    if (seq === packs.seq) $("#pack-note").textContent = errText(err);
  } finally {
    if (seq === packs.seq) {
      packs.searching = false;
      renderPacks();
    }
  }
}

function renderPacks() {
  const list = $("#pack-list");
  list.replaceChildren(
    ...packs.hits.map((hit) => {
      const li = el("li", "mod");
      const body = el("div", "mod-body");
      const title = el("div", "mod-title", hit.title);
      title.append(el("span", "by", t("mods.by", { author: hit.author })));
      body.append(
        title,
        el("div", "mod-desc", hit.description),
        el("div", "mod-sub", t("mods.stats", { n: compact(hit.downloads), date: new Date(hit.date_modified).toLocaleDateString(tLocale()) })),
      );
      const btn = el("button", "btn btn-primary btn-small", packs.installing === hit.project_id ? t("mods.installing") : t("mods.install")) as HTMLButtonElement;
      btn.disabled = !!packs.installing;
      btn.onclick = () => packInstall(hit.project_id, () => bridge.installModpack(hit.project_id));
      const actions = el("div", "mod-actions");
      actions.append(btn);
      li.append(modIcon(hit.icon_url, hit.title), body, actions);
      return li;
    }),
  );
  if (packs.searching && !packs.hits.length) $("#pack-note").textContent = t("mods.searching");
  const more = $<HTMLButtonElement>("#pack-more");
  more.classList.toggle("hidden", packs.hits.length >= packs.total || packs.hits.length === 0);
  more.disabled = packs.searching;
  $<HTMLButtonElement>("#pack-import").disabled = !!packs.installing;
}

async function packInstall(key: string, run: () => Promise<UiInstance | null>) {
  packs.installing = key;
  $("#pack-progress-wrap").classList.remove("hidden");
  $("#pack-stage").textContent = t("packs.starting");
  $("#pack-bar").style.width = "0%";
  renderPacks();
  try {
    const inst = await run();
    if (inst) {
      resetMods();
      state.selected = inst.id;
      await refresh();
      packDialog.close();
      appendLog(inst.id, t("packs.done", { name: inst.name }));
      renderDetail();
    }
  } catch (err) {
    $("#pack-note").textContent = t("packs.failed", { err: errText(err) });
  } finally {
    packs.installing = null;
    $("#pack-progress-wrap").classList.add("hidden");
    renderPacks();
  }
}

bridge.onModpackProgress((p) => {
  for (const which of ["pack", "file"]) {
    $(`#${which}-stage`).textContent = `${stageText(p.stage)}${p.total > 1 ? ` (${p.done}/${p.total})` : ""}`;
    $(`#${which}-bar`).style.width = p.total ? `${(100 * p.done) / p.total}%` : "0%";
  }
});

$("#open-modpacks").onclick = () => {
  packDialog.showModal();
  if (!packs.hits.length) packSearch(true);
};
$("#pack-close").onclick = () => !packs.installing && packDialog.close();
packDialog.addEventListener("cancel", (e) => {
  if (packs.installing) e.preventDefault(); // stay open until the install finishes
});
let packTimer: number | undefined;
$("#pack-search").addEventListener("input", () => {
  clearTimeout(packTimer);
  packTimer = window.setTimeout(() => packSearch(true), 300);
});
$("#pack-sort").addEventListener("change", () => packSearch(true));
$("#pack-more").onclick = () => packSearch(false);
/** Installing modpack files is new: say so and let the player back out. */
function confirmBetaPack(): Promise<boolean> {
  return askConfirm({ title: t("beta.title"), text: t("beta.text"), ok: t("beta.ok") });
}

$("#pack-import").onclick = async () => {
  if (await confirmBetaPack()) packInstall("import", () => bridge.importModpack());
};

// ---------- Servers ----------

const srvDialog = $<HTMLDialogElement>("#servers-dialog");
let serverList: SavedServer[] = [];
const serverStatus = new Map<string, ServerStatus | "pending">();

function pingClass(ms?: number) {
  return ms === undefined ? "" : ms < 80 ? "good" : ms < 200 ? "ok" : "bad";
}

function renderServers() {
  const list = $("#srv-list");
  $("#srv-note").textContent = serverList.length ? "" : t("srv.empty");
  list.replaceChildren(
    ...serverList.map((srv) => {
      const st = serverStatus.get(srv.id);
      const li = el("li", "mod srv");
      const icon = st && st !== "pending" && st.favicon ? (() => {
        const img = document.createElement("img");
        img.className = "mod-icon srv-icon";
        img.src = st.favicon!;
        img.alt = "";
        return img;
      })() : el("div", "mod-icon", srv.name.charAt(0).toUpperCase());

      const body = el("div", "mod-body");
      const title = el("div", "mod-title", srv.name);
      title.append(el("span", "by", srv.address));
      const motd = el("div", "mod-desc srv-motd", st === "pending" ? t("srv.checking") : st?.online ? st.motd ?? "" : st ? t("srv.offline") : "");
      const sub = el("div", "mod-sub");
      if (st && st !== "pending" && st.online) {
        const dot = el("span", `srv-ping ${pingClass(st.latency)}`, t("srv.ping", { ms: st.latency ?? "?" }));
        sub.append(
          el("span", "", t("srv.players", { n: st.players?.online ?? 0, max: st.players?.max ?? 0 })),
          dot,
          ...(st.version ? [el("span", "", st.version)] : []),
        );
      }
      body.append(title, motd, sub);

      // Which instance plays this server
      const pick = document.createElement("select");
      pick.className = "srv-instance";
      pick.title = t("srv.instance");
      for (const inst of state.instances) pick.append(new Option(`${inst.name} · ${inst.mcVersion}`, inst.id));
      pick.value = srv.instanceId && state.instances.some((i) => i.id === srv.instanceId) ? srv.instanceId : state.selected ?? state.instances[0]?.id ?? "";
      pick.onchange = async () => {
        srv.instanceId = pick.value;
        await bridge.saveServer(srv);
      };

      const play = el("button", "btn btn-primary btn-small", t("play.play")) as HTMLButtonElement;
      play.disabled = !state.instances.length;
      play.onclick = async () => {
        const instId = pick.value;
        if (srv.instanceId !== instId) {
          srv.instanceId = instId;
          await bridge.saveServer(srv);
        }
        srvDialog.close();
        select(instId);
        showTab("log");
        startGame(instId, srv.id);
      };
      const rm = el("button", "btn btn-small btn-ghost danger", t("mods.remove")) as HTMLButtonElement;
      rm.onclick = async () => {
        const sure = await askConfirm({ title: t("srv.removeTitle", { name: srv.name }), text: t("srv.removeText"), ok: t("confirm.remove"), danger: true });
        if (!sure) return;
        await bridge.removeServer(srv.id);
        serverList = serverList.filter((x) => x.id !== srv.id);
        renderServers();
      };
      const invite = el("button", "btn btn-small btn-ghost", "🔗") as HTMLButtonElement;
      invite.title = t("inv.copy");
      invite.onclick = async () => {
        await bridge.copyText(inviteLink(srv.address));
        toast(t("inv.copied"));
      };
      const actions = el("div", "mod-actions");
      actions.append(pick, play, invite, rm);
      li.append(icon, body, actions);
      return li;
    }),
  );
}

async function pingAll() {
  await Promise.all(
    serverList.map(async (srv) => {
      serverStatus.set(srv.id, "pending");
      renderServers();
      const st = await bridge.pingServer(srv.address).catch(() => ({ online: false } as ServerStatus));
      serverStatus.set(srv.id, st);
      if (srvDialog.open) renderServers();
    }),
  );
}

$("#open-servers").onclick = async () => {
  serverList = await bridge.listServers();
  renderServers();
  srvDialog.showModal();
  $<HTMLInputElement>("#srv-address").focus();
  pingAll();
};
$("#srv-refresh").onclick = () => pingAll();
$<HTMLFormElement>("#srv-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $<HTMLInputElement>("#srv-name");
  const address = $<HTMLInputElement>("#srv-address");
  try {
    const saved = await bridge.saveServer({ name: name.value.trim(), address: address.value.trim(), instanceId: state.selected ?? undefined });
    serverList.push(saved);
    name.value = address.value = "";
    serverStatus.set(saved.id, "pending");
    renderServers();
    serverStatus.set(saved.id, await bridge.pingServer(saved.address));
    renderServers();
  } catch (err) {
    $("#srv-note").textContent = errText(err);
  }
});

// ---------- Patch notes / What's new ----------

const notesDialog = $<HTMLDialogElement>("#notes-dialog");

function showNotes(entries: ChangelogEntry[], title: string) {
  $("#notes-title").textContent = title;
  $("#notes-list").replaceChildren(
    ...entries.map((e) => {
      const sec = el("section", "notes-entry");
      const head = el("div", "notes-head");
      head.append(el("span", "notes-version", `v${e.version}`), el("span", "notes-date", new Date(e.date).toLocaleDateString(tLocale())));
      const ul = el("ul");
      for (const line of e.notes[LANG] ?? e.notes.en) ul.append(el("li", "", line));
      sec.append(head, ul);
      return sec;
    }),
  );
  notesDialog.showModal();
}

/** After an update, show what changed since the last version the user saw. */
async function maybeShowWhatsNew() {
  const v = appInfo.version;
  const seen = state.settings?.lastSeenVersion;
  // Running from source reports Electron's version, not the launcher's: don't record it.
  if (!appInfo.packaged || !v || seen === v) return;
  // New install (nothing seen, nothing set up yet): just remember the version.
  const isUpdate = !!seen || state.instances.length > 0;
  const entries = CHANGELOG.filter((e) => compareVersions(e.version, v) <= 0 && (!seen || compareVersions(e.version, seen) > 0));
  await saveSetting({ lastSeenVersion: v });
  if (isUpdate && entries.length && CHANGELOG.some((e) => e.version === v)) {
    showNotes(entries.slice(0, 3), t("notes.whatsNew", { v }));
  }
}

$("#set-patch-notes").onclick = () => showNotes(CHANGELOG, t("set.patchNotes"));

// ---------- Events from main ----------

let renderQueued = false;
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderDetail();
  });
}

bridge.onProgress((p) => {
  state.progress.set(p.id, p);
  if (p.id === state.selected) queueRender();
});
bridge.onLog((p) => {
  appendLog(p.id, p.line);
  if (p.id === state.selected) queueRender();
});
bridge.onState(async (p) => {
  if (!p.running) state.progress.delete(p.id);
  await refresh();
});

// ---------- Nickname (sidebar) ----------

const NICK_RE = /^[A-Za-z0-9_]{3,16}$/;
const nickInput = $<HTMLInputElement>("#nickname");
const nickHint = $("#nickname-hint");
let nickTimer: number | undefined;

function showNickname() {
  const name = state.settings?.username ?? "";
  nickInput.value = name;
  nickInput.classList.remove("invalid");
  nickHint.textContent = "";
  nickHint.classList.remove("error");
  renderProfile();
}

async function saveNickname() {
  const name = nickInput.value.trim();
  if (!NICK_RE.test(name) || name === state.settings?.username) return;
  state.settings = await bridge.saveSettings({ username: name });
  nickHint.textContent = t("nick.saved");
  nickHint.classList.remove("error");
  setTimeout(() => {
    if (nickHint.textContent === t("nick.saved")) nickHint.textContent = "";
  }, 1500);
}

nickInput.addEventListener("input", () => {
  const name = nickInput.value.trim();
  const ok = NICK_RE.test(name);
  nickInput.classList.toggle("invalid", !ok);
  nickHint.classList.toggle("error", !ok);
  nickHint.textContent = ok ? "" : t("nick.rule");
  setAvatar($("#avatar"), null, name);
  clearTimeout(nickTimer);
  if (ok) nickTimer = window.setTimeout(saveNickname, 500);
});
nickInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") nickInput.blur();
  if (e.key === "Escape") { showNickname(); nickInput.blur(); }
});
nickInput.addEventListener("blur", () => {
  clearTimeout(nickTimer);
  // Leaving the box with an invalid name puts the saved one back.
  if (!NICK_RE.test(nickInput.value.trim())) showNickname();
  else saveNickname();
});

// ---------- Accounts ----------

let accounts: MsAccount[] = [];

function activeMs(): MsAccount | undefined {
  const id = state.settings?.activeAccount;
  return id && id !== "offline" ? accounts.find((a) => a.uuid === id) : undefined;
}

/** Letter avatar for offline, or the face (plus hat layer) from the Minecraft skin. */
function setAvatar(box: HTMLElement, skinUrl: string | null | undefined, name: string) {
  box.classList.toggle("skin", !!skinUrl);
  if (!skinUrl) {
    box.textContent = (name.charAt(0) || "?").toUpperCase();
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const img = new Image();
  img.onload = () => {
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8);
    ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
  };
  img.onerror = () => setAvatar(box, null, name);
  img.src = skinUrl.replace(/^http:/, "https:");
  box.replaceChildren(canvas);
}

function renderProfile() {
  const ms = activeMs();
  const pill = $("#account-switch");
  pill.textContent = ms ? t("profile.microsoft") : t("profile.offline");
  pill.classList.toggle("ms", !!ms);
  $("#profile-label").textContent = ms ? t("profile.signedIn") : t("profile.nickname");
  nickInput.classList.toggle("hidden", !!ms);
  const msName = $("#ms-name");
  msName.classList.toggle("hidden", !ms);
  msName.textContent = ms?.name ?? "";
  if (ms) nickHint.textContent = "";
  setAvatar($("#avatar"), ms?.skinUrl, ms?.name ?? state.settings?.username ?? "");
}

async function setActive(id: string) {
  state.settings = await bridge.saveSettings({ activeAccount: id });
  renderAccounts();
  renderProfile();
}

function accountRow(id: string, name: string, sub: string, skinUrl?: string, onRemove?: () => void): HTMLElement {
  const li = el("li", "account-row");
  li.tabIndex = 0;
  li.setAttribute("role", "radio");
  const active = (state.settings?.activeAccount || "offline") === id;
  li.classList.toggle("active", active);
  li.setAttribute("aria-checked", String(active));
  const avatar = el("div", "acct-avatar");
  setAvatar(avatar, skinUrl, name);
  const body = el("div", "acct-body");
  body.append(el("div", "acct-name", name), el("div", "acct-sub", sub));
  li.append(avatar, body, el("span", "acct-check", "✓"));
  if (onRemove) {
    const rm = el("button", "btn btn-small btn-ghost danger", t("acc.remove")) as HTMLButtonElement;
    rm.type = "button";
    rm.onclick = (e) => {
      e.stopPropagation();
      onRemove();
    };
    li.append(rm);
  }
  li.onclick = () => setActive(id);
  li.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setActive(id);
    }
  };
  return li;
}

function renderAccounts() {
  const list = $("#account-list");
  list.replaceChildren(
    ...accounts.map((a) =>
      accountRow(a.uuid, a.name, t("acc.msSub"), a.skinUrl, async () => {
        const sure = await askConfirm({
          title: t("confirm.signOutTitle", { name: a.name }),
          text: t("confirm.signOutText"),
          ok: t("confirm.signOut"),
          danger: true,
        });
        if (!sure) return;
        await bridge.removeAccount(a.uuid);
        accounts = await bridge.listAccounts();
        state.settings = await bridge.getSettings();
        renderAccounts();
        renderProfile();
      }),
    ),
    accountRow("offline", state.settings?.username ?? "Player", t("acc.offlineSub")),
  );
  renderMsAvailability();
}

let msInfo: MsSignInInfo = { available: false, builtIn: false, developer: false };

/** Players see either a working button or a short "not available yet" note; only developers see setup. */
function renderMsAvailability() {
  const devId = !!clientIdInput.value.trim();
  const canSignIn = msInfo.builtIn || (msInfo.developer ? devId : msInfo.available);
  const signin = $<HTMLButtonElement>("#ms-signin");
  signin.disabled = !canSignIn;
  signin.title = canSignIn ? "" : t("acc.unavailableTitle");
  $("#ms-unavailable").classList.toggle("hidden", canSignIn || msInfo.developer);
  $("#ms-setup").classList.toggle("hidden", !msInfo.developer || msInfo.builtIn);
}

const accDialog = $<HTMLDialogElement>("#accounts-dialog");
const clientIdInput = $<HTMLInputElement>("#ms-client-id");

$("#account-switch").onclick = async () => {
  [accounts, msInfo] = await Promise.all([bridge.listAccounts(), bridge.msSignInInfo()]);
  clientIdInput.value = state.settings?.msClientId ?? "";
  ($("#ms-setup") as HTMLDetailsElement).open = !clientIdInput.value;
  $("#accounts-error").textContent = "";
  renderAccounts();
  accDialog.showModal();
};

clientIdInput.addEventListener("change", async () => {
  state.settings = await bridge.saveSettings({ msClientId: clientIdInput.value.trim() });
  renderAccounts();
});
clientIdInput.addEventListener("input", renderMsAvailability);

// The redirect address is a value to paste into Azure, so it's copy-only (never a link).
$("#copy-redirect").onclick = async () => {
  const btn = $<HTMLButtonElement>("#copy-redirect");
  await navigator.clipboard.writeText($("#redirect-uri").textContent ?? "");
  btn.textContent = "Copied";
  setTimeout(() => (btn.textContent = "Copy"), 1500);
};

$("#ms-signin").onclick = async () => {
  const btn = $<HTMLButtonElement>("#ms-signin");
  const err = $("#accounts-error");
  err.textContent = "";
  if (msInfo.developer && clientIdInput.value.trim() !== (state.settings?.msClientId ?? "")) {
    state.settings = await bridge.saveSettings({ msClientId: clientIdInput.value.trim() });
  }
  btn.disabled = true;
  try {
    await bridge.signIn();
    accounts = await bridge.listAccounts();
    state.settings = await bridge.getSettings();
    renderAccounts();
    renderProfile();
  } catch (e) {
    err.textContent = errText(e);
  } finally {
    renderMsAvailability();
  }
};

// ---------- Launcher update popup ----------

const updDialog = $<HTMLDialogElement>("#update-dialog");
let updBusy = false;

function updState(opts: { status?: string; progress?: number | null; busy?: boolean; error?: boolean }) {
  if (opts.busy !== undefined) updBusy = opts.busy;
  const status = $("#update-status");
  status.textContent = opts.status ?? "";
  status.classList.toggle("error", !!opts.error);
  $("#update-progress").classList.toggle("hidden", opts.progress === undefined || opts.progress === null);
  if (typeof opts.progress === "number") $("#update-bar").style.width = `${opts.progress}%`;
  const install = $<HTMLButtonElement>("#update-install");
  install.disabled = updBusy;
  $<HTMLButtonElement>("#update-later").disabled = updBusy;
}

bridge.onUpdate((e) => {
  switch (e.type) {
    case "available":
      $("#update-text").textContent = t("upd.text", { v: e.version, cur: e.current });
      $("#update-notes").textContent = e.notes ?? "";
      $("#update-notes").classList.toggle("hidden", !e.notes);
      $("#update-install").textContent = t("upd.install");
      updState({ busy: false, progress: null });
      if (!updDialog.open) updDialog.showModal();
      break;
    case "progress":
      updState({ status: t("upd.downloading", { p: e.percent }), progress: e.percent, busy: true });
      break;
    case "downloaded":
      updState({ status: t("upd.installing"), progress: 100, busy: true });
      break;
    case "error":
      $("#update-install").textContent = t("upd.retry");
      updState({ status: t("upd.failed", { msg: e.message }), progress: null, busy: false, error: true });
      break;
  }
});

$("#update-install").onclick = async () => {
  updState({ status: t("upd.starting"), progress: 0, busy: true });
  try {
    await bridge.installUpdate();
  } catch (err) {
    updState({ status: t("upd.failed", { msg: errText(err) }), progress: null, busy: false, error: true });
  }
};
$("#update-later").onclick = () => updDialog.close();
// Esc means "Not now", except while the update is downloading.
updDialog.addEventListener("cancel", (e) => {
  if (updBusy) e.preventDefault();
});

// Account changes made from Settings → Manage… show up when the accounts dialog closes.
document.getElementById("accounts-dialog")!.addEventListener("close", () => {
  if (setDialog.open) renderSettings();
});

// ---------- Files opened with the launcher ("Open with → Liquid Launcher") ----------

const FILE_ICONS: Record<OpenedFile["kind"], string> = { mod: "🧩", resourcepack: "🎨", shader: "✨", modpack: "📦", cfmodpack: "📦", unknown: "❔" };
const fileQueue: string[] = [];
let fileBusy = false;

async function pullOpenedFiles() {
  fileQueue.push(...(await bridge.takeOpenedFiles().catch(() => [] as string[])));
  if (!fileBusy) void nextFile();
}
bridge.onFilesOpened(() => void pullOpenedFiles());

async function nextFile() {
  const file = fileQueue.shift();
  if (!file) return;
  fileBusy = true;
  try {
    await showFileDialog(file);
  } finally {
    fileBusy = false;
    void nextFile();
  }
}

function loaderList(loaders: string[]): string {
  const shown = loaders.includes("fabric") ? loaders.filter((l) => l !== "quilt") : loaders; // Fabric mods run on Quilt too
  return shown.map((l) => loaderName(l as Loader)).join(" / ");
}

function fitText(fit: Fit, file: OpenedFile): string {
  if (fit === "loader") return t("file.fit.loader", { loader: loaderList(file.mod?.loaders ?? []) });
  if (fit === "version") return t("file.fit.version", { mc: (file.mod?.mc ?? "").match(/\d+\.\d+(\.\d+)?/)?.[0] ?? "?" });
  if (fit === "noloader") return t("file.fit.noloader");
  return t("file.fit.ok");
}

function showFileDialog(file: string): Promise<void> {
  const dlg = $<HTMLDialogElement>("#file-dialog");
  const ok = $<HTMLButtonElement>("#file-ok");
  const cancel = $<HTMLButtonElement>("#file-cancel");
  const list = $("#file-list");
  const msg = $("#file-msg");
  const say = (text: string, tone: "" | "error" | "good" = "") => {
    msg.textContent = text;
    msg.className = `file-msg${tone ? ` ${tone}` : ""}`;
    msg.classList.toggle("hidden", !text);
  };
  return new Promise(async (resolve) => {
    let info: OpenedFile;
    try {
      info = await bridge.inspectFile(file);
    } catch (err) {
      resolve();
      return;
    }
    let chosen: string | null = null;
    let busy = false;
    const kind = info.kind;
    const fileName = file.split(/[\\/]/).pop() ?? file;

    $("#file-icon").textContent = FILE_ICONS[kind];
    $("#file-title").textContent = info.mod?.name || info.name;
    const sub = [t(`file.kind.${kind}`)];
    if (info.mod) {
      if (info.mod.loaders.length) sub[0] = t("file.modFor", { loaders: loaderList(info.mod.loaders) });
      const mc = info.mod.mc?.match(/\d+\.\d+(\.\d+)?/)?.[0];
      if (mc) sub.push(t("meta.minecraft", { v: mc }));
      if (info.mod.name) sub.push(fileName);
    }
    $("#file-sub").textContent = sub.join(" · ");
    $("#file-progress-wrap").classList.add("hidden");
    say("");
    list.replaceChildren();
    ok.disabled = cancel.disabled = false;
    ok.classList.remove("hidden");
    cancel.textContent = t("common.cancel");
    ok.textContent = t("file.install");

    const canAdd = kind === "mod" || kind === "resourcepack" || kind === "shader";
    const isPack = kind === "modpack" || kind === "cfmodpack";
    const ask = $("#file-ask");
    ask.classList.remove("hidden");
    if (isPack) ask.textContent = t("file.askModpack");
    else if (canAdd && state.instances.length) ask.textContent = t("file.ask");
    else {
      ask.classList.add("hidden");
      ok.classList.add("hidden");
      cancel.textContent = t("file.close");
      say(kind === "unknown" ? t("file.unknown") : t("file.noInstances"), kind === "unknown" ? "error" : "");
    }

    const renderRows = () => {
      list.replaceChildren();
      if (!canAdd) return;
      const rank = (f: Fit) => (f === "ok" || f === null ? 0 : 1);
      const rows = [...state.instances].sort((a, b) => rank(info.fits[a.id]) - rank(info.fits[b.id]));
      for (const inst of rows) {
        const fit = info.fits[inst.id];
        const row = el("button", `file-row${inst.id === chosen ? " selected" : ""}`) as HTMLButtonElement;
        row.type = "button";
        row.setAttribute("role", "radio");
        row.setAttribute("aria-checked", String(inst.id === chosen));
        const text = el("div", "grow");
        text.append(el("div", "name", inst.name), el("div", "sub", `${inst.mcVersion} · ${loaderName(inst.loader)}`));
        row.append(el("span", "radio"), text);
        if (kind === "mod") row.append(el("span", `fit ${fit === "ok" || fit === null ? "ok" : "bad"}`, fitText(fit, info)));
        row.onclick = () => {
          if (busy) return;
          chosen = inst.id;
          renderRows();
        };
        list.append(row);
      }
      const fit = chosen ? info.fits[chosen] : null;
      ok.textContent = fit && fit !== "ok" ? t("file.installAnyway") : t("file.install");
      ok.disabled = busy || !chosen;
    };
    if (canAdd) {
      const good = (id: string) => info.fits[id] === "ok" || info.fits[id] === null;
      const sel = state.selected && good(state.selected) ? state.selected : state.instances.find((i) => good(i.id))?.id;
      chosen = sel ?? state.selected ?? state.instances[0]?.id ?? null;
      renderRows();
    }

    const finish = () => {
      ok.onclick = cancel.onclick = null;
      dlg.oncancel = null;
      dlg.close();
      resolve();
    };
    cancel.onclick = finish;
    dlg.oncancel = (e) => {
      e.preventDefault();
      if (!busy) finish();
    };
    ok.onclick = async () => {
      if (isPack) {
        dlg.close(); // one dialog at a time
        const go = await confirmBetaPack();
        dlg.showModal();
        if (!go) return;
      }
      busy = true;
      ok.disabled = cancel.disabled = true;
      say(t("file.installing"));
      if (isPack) {
        $("#file-progress-wrap").classList.remove("hidden");
        $("#file-stage").textContent = t("packs.starting");
        $("#file-bar").style.width = "0%";
      }
      try {
        const res = await bridge.installFile(file, isPack ? null : chosen);
        const target = res.instance?.id ?? chosen;
        resetMods();
        if (target) state.selected = target;
        await refresh();
        refreshCounts();
        const instName = state.instances.find((i) => i.id === target)?.name ?? "";
        list.replaceChildren();
        $("#file-ask").classList.add("hidden");
        $("#file-progress-wrap").classList.add("hidden");
        let text = isPack ? t("file.packDone", { instance: instName }) : t("file.done", { name: res.name ?? info.name, instance: instName });
        if (res.replaced?.length) text += " " + t("file.replaced");
        if (kind === "mod" && target && info.fits[target] !== "ok" && info.fits[target] !== null) text += " " + t("file.mightFail");
        say(text, "good");
        ok.classList.add("hidden");
        cancel.textContent = t("file.close");
        cancel.disabled = false;
        if (!isPack && res.kind) showTab(res.kind);
        if (res.manual) finish(); // the "download these by hand" window takes over
      } catch (err) {
        $("#file-progress-wrap").classList.add("hidden");
        say(t("file.failed", { msg: errText(err) }), "error");
        ok.disabled = cancel.disabled = false;
      } finally {
        busy = false;
      }
    };
    applyI18n(dlg);
    if (!dlg.open) dlg.showModal();
  });
}

// ---------- Screenshots gallery ----------

const shotsDialog = $<HTMLDialogElement>("#shots-dialog");
let shots: Awaited<ReturnType<Api["listShots"]>> = [];

function renderShots() {
  const filter = $<HTMLSelectElement>("#shots-filter").value;
  const shown = shots.filter((s) => !filter || s.instanceId === filter);
  $("#shots-empty").classList.toggle("hidden", shown.length > 0);
  $("#shots-grid").replaceChildren(
    ...shown.map((s) => {
      const b = el("button", "shot") as HTMLButtonElement;
      b.type = "button";
      const img = document.createElement("img");
      img.src = s.thumb;
      img.alt = "";
      img.loading = "lazy";
      b.append(img, el("span", "", `${s.instance} · ${new Date(s.time).toLocaleString(tLocale())}`));
      b.onclick = () => openShot(s);
      return b;
    }),
  );
}

async function loadShots() {
  shots = await bridge.listShots().catch(() => []);
  const sel = $<HTMLSelectElement>("#shots-filter");
  const keep = sel.value;
  const ids = [...new Map(shots.map((s) => [s.instanceId, s.instance])).entries()];
  sel.replaceChildren(new Option(t("shots.all"), ""), ...ids.map(([id, name]) => new Option(name, id)));
  sel.value = ids.some(([id]) => id === keep) ? keep : "";
  sel.classList.toggle("hidden", ids.length < 2);
  renderShots();
}

function openShot(s: (typeof shots)[number]) {
  const view = $<HTMLDialogElement>("#shot-view");
  const img = $<HTMLImageElement>("#shot-img");
  img.src = s.thumb;
  bridge.viewShot(s.instanceId, s.file).then((full) => (img.src = full)).catch(() => {});
  $("#shot-name").textContent = `${s.instance} · ${s.file}`;
  $("#shot-copy").onclick = async () => {
    await bridge.copyShot(s.instanceId, s.file);
    $("#shot-copy").textContent = t("shots.copied");
    setTimeout(() => ($("#shot-copy").textContent = t("shots.copy")), 1500);
  };
  $("#shot-show").onclick = () => bridge.showShot(s.instanceId, s.file);
  $("#shot-delete").onclick = async () => {
    view.close();
    if (!(await askConfirm({ title: t("shots.deleteTitle"), text: t("shots.deleteText"), ok: t("shots.delete"), danger: true }))) return view.showModal();
    await bridge.deleteShot(s.instanceId, s.file).catch(() => {});
    await loadShots();
  };
  $("#shot-close").onclick = () => view.close();
  applyI18n(view);
  view.showModal();
}

$("#open-shots").onclick = async () => {
  applyI18n(shotsDialog);
  shotsDialog.showModal();
  $("#shots-grid").replaceChildren();
  await loadShots();
};
$("#shots-filter").onchange = renderShots;
$("#shots-close").onclick = () => shotsDialog.close();

// ---------- Skin viewer (3D, plain CSS transforms) ----------

const PX = 9; // screen pixels per skin pixel
let skinUrl: string | null = null;
let skinLegacy = false; // old 64×32 skins: no separate left arm/leg, no second layers except the hat
let skinSpin = 25;
let skinDrag: { x: number; spin: number } | null = null;

/** A plain placeholder skin (blue shirt, brown hair) drawn in code, so no Mojang art ships with the launcher. */
function placeholderSkin(): string {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const box = (x: number, y: number, w: number, h: number, col: string) => ((g.fillStyle = col), g.fillRect(x, y, w, h));
  box(0, 0, 32, 16, "#c8946a"); // head
  box(8, 0, 16, 8, "#4a2f1c"); box(0, 8, 32, 3, "#4a2f1c"); // hair
  box(9, 12, 2, 1, "#fff"); box(13, 12, 2, 1, "#fff"); box(10, 12, 1, 1, "#334"); box(13, 12, 1, 1, "#334");
  box(16, 16, 24, 16, "#3a8fd8"); box(32, 48, 16, 16, "#3a8fd8"); box(40, 16, 16, 16, "#3a8fd8"); // shirt + arms
  box(44, 20, 4, 12, "#3a8fd8"); box(40, 28, 16, 4, "#c8946a"); box(32, 60, 16, 4, "#c8946a"); // hands
  box(0, 16, 16, 16, "#2d3e6e"); box(16, 48, 16, 16, "#2d3e6e"); // legs
  box(0, 28, 16, 4, "#555"); box(16, 60, 16, 4, "#555"); // shoes
  return c.toDataURL();
}

function cuboid(u: number, v: number, w: number, h: number, d: number, x: number, y: number, z: number, grow = 0, mirror = false): HTMLElement {
  const part = el("div", "part");
  const k = 1 + grow;
  part.style.transform = `translate3d(${x * PX}px, ${y * PX}px, ${z * PX}px) scale3d(${mirror ? -k : k}, ${k}, ${k})`;
  const H = skinLegacy ? 32 : 64;
  // [face u, face v, face width, face height, transform]
  const faces: [number, number, number, number, string][] = [
    [u + d, v + d, w, h, `translateZ(${(d * PX) / 2}px)`], // front
    [u + 2 * d + w, v + d, w, h, `rotateY(180deg) translateZ(${(d * PX) / 2}px)`], // back
    [u, v + d, d, h, `rotateY(-90deg) translateZ(${(w * PX) / 2}px)`], // right side (viewer's left)
    [u + d + w, v + d, d, h, `rotateY(90deg) translateZ(${(w * PX) / 2}px)`], // left side
    [u + d, v, w, d, `rotateX(90deg) translateZ(${(h * PX) / 2}px)`], // top
    [u + d + w, v, w, d, `rotateX(-90deg) translateZ(${(h * PX) / 2}px) scaleY(-1)`], // bottom
  ];
  for (const [fu, fv, fw, fh, tf] of faces) {
    const f = el("div", "face");
    f.style.cssText = `width:${fw * PX}px;height:${fh * PX}px;left:${(-fw * PX) / 2}px;top:${(-fh * PX) / 2}px;` +
      `background-image:url("${skinUrl}");background-size:${64 * PX}px ${H * PX}px;background-position:${-fu * PX}px ${-fv * PX}px;transform:${tf}`;
    part.append(f);
  }
  return part;
}

function renderSkin() {
  const model = $("#skin-model");
  const slim = !!state.settings?.skinSlim;
  const aw = slim ? 3 : 4;
  const ax = 4 + aw / 2;
  const L = skinLegacy;
  const parts = [
    cuboid(0, 0, 8, 8, 8, 0, -10, 0), cuboid(32, 0, 8, 8, 8, 0, -10, 0, 0.12), // head + hat
    cuboid(16, 16, 8, 12, 4, 0, 0, 0), // body
    cuboid(40, 16, aw, 12, 4, -ax, 0, 0), // right arm
    L ? cuboid(40, 16, aw, 12, 4, ax, 0, 0, 0, true) : cuboid(32, 48, aw, 12, 4, ax, 0, 0), // left arm
    cuboid(0, 16, 4, 12, 4, -2, 12, 0), // right leg
    L ? cuboid(0, 16, 4, 12, 4, 2, 12, 0, 0, true) : cuboid(16, 48, 4, 12, 4, 2, 12, 0), // left leg
  ];
  if (!L) {
    parts.push(
      cuboid(16, 32, 8, 12, 4, 0, 0, 0, 0.06), cuboid(40, 32, aw, 12, 4, -ax, 0, 0, 0.08), cuboid(48, 48, aw, 12, 4, ax, 0, 0, 0.08),
      cuboid(0, 32, 4, 12, 4, -2, 12, 0, 0.08), cuboid(0, 48, 4, 12, 4, 2, 12, 0, 0.08),
    );
  }
  model.replaceChildren(...parts);
  $("#skin-classic").classList.toggle("btn-primary", !slim);
  $("#skin-slim").classList.toggle("btn-primary", slim);
  spinSkin();
}

function spinSkin() {
  $("#skin-model").style.transform = `translateY(${-1 * PX}px) rotateX(-12deg) rotateY(${skinSpin}deg)`;
}

async function setSkin(url: string | null) {
  skinUrl = url ?? placeholderSkin();
  const img = new Image();
  await new Promise((r) => ((img.onload = img.onerror = r), (img.src = skinUrl!)));
  skinLegacy = img.naturalHeight === 32;
  renderSkin();
}

const skinStage = $("#skin-stage");
skinStage.onpointerdown = (e) => {
  skinDrag = { x: e.clientX, spin: skinSpin };
  skinStage.setPointerCapture(e.pointerId);
};
skinStage.onpointermove = (e) => {
  if (!skinDrag) return;
  skinSpin = skinDrag.spin + (e.clientX - skinDrag.x) * 0.6;
  spinSkin();
};
skinStage.onpointerup = () => (skinDrag = null);
// Slow turn while nobody is dragging.
setInterval(() => {
  if (!skinDrag && $<HTMLDialogElement>("#skin-dialog").open) {
    skinSpin += 0.4;
    spinSkin();
  }
}, 30);

function skinSay(text: string, tone: "" | "error" | "good" = "") {
  const m = $("#skin-msg");
  m.textContent = text;
  m.className = `file-msg${tone ? ` ${tone}` : ""}`;
}

$("#open-skin").onclick = async () => {
  const dlg = $<HTMLDialogElement>("#skin-dialog");
  applyI18n(dlg);
  dlg.showModal();
  await setSkin(await bridge.getSkin().catch(() => null));
};
$("#skin-classic").onclick = async () => ((state.settings = await bridge.saveSettings({ skinSlim: false })), renderSkin());
$("#skin-slim").onclick = async () => ((state.settings = await bridge.saveSettings({ skinSlim: true })), renderSkin());
$("#skin-close").onclick = () => $<HTMLDialogElement>("#skin-dialog").close();
$("#skin-file").onclick = async () => {
  try {
    const url = await bridge.pickSkin();
    if (url) {
      await setSkin(url);
      skinSay(t("skin.saved"), "good");
    }
  } catch (err) {
    skinSay(errText(err), "error");
  }
};
$("#skin-get").onclick = async () => {
  const name = $<HTMLInputElement>("#skin-name").value.trim();
  if (!name) return;
  const btn = $<HTMLButtonElement>("#skin-get");
  btn.disabled = true;
  skinSay(t("skin.loading"));
  try {
    const r = await bridge.skinFromPlayer(name);
    state.settings = await bridge.saveSettings({ skinSlim: r.slim });
    await setSkin(r.skin);
    skinSay(t("skin.copied", { name }), "good");
  } catch (err) {
    skinSay(errText(err), "error");
  } finally {
    btn.disabled = false;
  }
};
$("#skin-name").addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && $("#skin-get").click());

// ---------- Safe mode and Copy ----------

$("#d-safe").onclick = async () => {
  const inst = current();
  if (!inst) return;
  if (await askConfirm({ title: t("safe.title"), text: t("safe.text"), ok: t("safe.ok") })) startGame(inst.id, undefined, true);
};

$("#d-copy").onclick = async () => {
  const inst = current();
  if (!inst) return;
  const go = await askConfirm({ title: t("copy.title", { name: inst.name }), text: t("copy.text"), ok: t("copy.ok"), check: t("copy.worlds") });
  if (!go) return;
  try {
    const copy = await bridge.copyInstance(inst.id, confirmChecked);
    toast(t("toast.copied", { name: copy.name }));
    resetMods();
    state.selected = copy.id;
    await refresh();
    refreshCounts();
  } catch (err) {
    appendLog(inst.id, t("file.failed", { msg: errText(err) }));
    renderDetail();
  }
};

// ---------- Home: recently played + Minecraft news ----------

let homeView = true;
let homeSeen: string | null | undefined;
let news: Awaited<ReturnType<Api["listNews"]>> | null = null;
let newsError = "";

$("#home-btn").onclick = () => {
  homeView = true;
  homeSeen = state.selected;
  render();
};

function renderHome() {
  const recent = [...state.instances].filter((i) => i.lastPlayed).sort((a, b) => b.lastPlayed!.localeCompare(a.lastPlayed!)).slice(0, 3);
  const pool = recent.length ? recent : state.instances.slice(0, 3);
  $("#recent-wrap").classList.toggle("hidden", !pool.length);
  $("#recent").replaceChildren(
    ...pool.map((inst) => {
      const card = el("div", "recent-card");
      const text = el("div", "grow");
      text.append(
        el("div", "name", inst.name),
        el("div", "sub", `${inst.mcVersion} · ${loaderName(inst.loader)}`),
        el("div", "sub faint", inst.lastPlayed ? t("meta.lastPlayed", { date: new Date(inst.lastPlayed).toLocaleDateString(tLocale()) }) : t("meta.never")),
      );
      const play = el("button", "btn btn-primary btn-small", inst.running ? t("play.running") : `▶ ${t("play.play")}`) as HTMLButtonElement;
      play.disabled = !!inst.running || state.busy.has(inst.id);
      play.onclick = (e) => {
        e.stopPropagation();
        select(inst.id);
        startGame(inst.id);
      };
      card.onclick = () => select(inst.id);
      card.append(text, play);
      return card;
    }),
  );
  $("#news-note").textContent = news ? "" : newsError || t("home.loading");
  if (!news) {
    if (!newsError) loadNews();
    return;
  }
  $("#news").replaceChildren(
    ...news.map((n) => {
      const card = el("button", "news-card") as HTMLButtonElement;
      card.type = "button";
      if (n.image) {
        // The picture slides in once it has loaded; a card whose picture fails simply has none.
        const img = document.createElement("img");
        img.alt = "";
        img.onload = () => img.classList.add("loaded");
        img.onerror = () => img.remove();
        img.src = n.image;
        card.append(img);
      }
      const body = el("div", "news-body");
      body.append(el("div", "news-date", new Date(n.date).toLocaleDateString(tLocale(), { day: "numeric", month: "long" })), el("div", "news-title", n.title), el("div", "news-text", n.text));
      card.append(body);
      card.onclick = () => n.link && bridge.openLink(n.link);
      return card;
    }),
  );
}

let newsLoading = false;
async function loadNews() {
  if (newsLoading) return;
  newsLoading = true;
  try {
    news = await bridge.listNews();
  } catch (err) {
    newsError = t("home.newsFail");
  } finally {
    newsLoading = false;
    if (homeView) renderHome();
  }
}

// ---------- Mod details page ----------

async function openDetails(inst: UiInstance, hit: ModHit) {
  const dlg = $<HTMLDialogElement>("#details-dialog");
  const type = mods.type;
  $("#det-icon").replaceChildren(modIcon(hit.icon_url, hit.title));
  $("#det-title").textContent = hit.title;
  $("#det-sub").textContent = `${hit.author ? t("det.by", { name: hit.author }) + " · " : ""}${t("mods.stats", { n: compact(hit.downloads), date: new Date(hit.date_modified).toLocaleDateString(tLocale()) })}`;
  $("#det-summary").textContent = hit.description;
  $("#det-gallery").replaceChildren();
  $("#det-text").textContent = t("home.loading");
  const install = $<HTMLButtonElement>("#det-install");
  const installed = mods.installedProjects.has(hit.project_id);
  install.textContent = installed ? t("mods.isInstalled") : t("mods.install");
  install.disabled = installed || mods.busy.has(hit.project_id);
  install.onclick = async () => {
    install.disabled = true;
    install.textContent = t("mods.installing");
    await installHit(inst, hit);
    install.textContent = mods.installedProjects.has(hit.project_id) ? t("mods.isInstalled") : t("mods.install");
  };
  const page = $<HTMLButtonElement>("#det-page");
  page.classList.add("hidden");
  $("#det-x").onclick = () => dlg.close();
  applyI18n(dlg);
  dlg.showModal();
  try {
    const d = await bridge.projectDetails(hit.project_id, type);
    if (d.author) $("#det-sub").textContent = `${t("det.by", { name: d.author })} · ${t("mods.stats", { n: compact(d.downloads), date: new Date(hit.date_modified).toLocaleDateString(tLocale()) })}`;
    $("#det-gallery").replaceChildren(
      ...d.gallery.map((url) => {
        const img = document.createElement("img");
        img.src = url;
        img.alt = "";
        img.loading = "lazy";
        return img;
      }),
    );
    $("#det-text").textContent = d.body || "";
    page.classList.remove("hidden");
    page.textContent = d.source === "curseforge" ? t("det.cfPage") : t("det.page");
    page.onclick = () => bridge.openLink(d.pageUrl);
  } catch (err) {
    $("#det-text").textContent = errText(err);
  }
}

// ---------- Select many (installed list) ----------

function renderBulkBar() {
  const on = mods.selecting && mods.view === "installed";
  $("#bulk-bar").classList.toggle("hidden", !on);
  if (!on) return;
  const n = mods.picked.size;
  $("#bulk-count").textContent = t("bulk.count", { n });
  $<HTMLInputElement>("#bulk-all").checked = n > 0 && n === mods.installed.length;
  for (const id of ["bulk-on", "bulk-off", "bulk-update", "bulk-remove"]) $<HTMLButtonElement>(`#${id}`).disabled = n === 0 || !!current()?.running;
}
$("#mod-select").onclick = () => {
  mods.selecting = !mods.selecting;
  mods.picked.clear();
  renderMods();
};
$<HTMLInputElement>("#bulk-all").onchange = (e) => {
  mods.picked = (e.target as HTMLInputElement).checked ? new Set(mods.installed.map((m) => m.filename)) : new Set();
  renderMods();
};
async function bulk(kind: "on" | "off" | "update" | "remove") {
  const inst = current();
  if (!inst || !mods.picked.size) return;
  const files = [...mods.picked];
  const type = mods.type;
  if (kind === "remove" && !(await askConfirm({ title: t("bulk.removeTitle", { n: files.length }), text: t(`confirm.removeText.${type}`), ok: t("confirm.remove"), danger: true }))) return;
  let done = 0;
  for (const f of files) {
    try {
      if (kind === "on" || kind === "off") await bridge.setContentEnabled(inst.id, type, f, kind === "on");
      if (kind === "remove") await bridge.removeContent(inst.id, type, f);
      if (kind === "update") {
        if (mods.updates[f] === undefined) Object.assign(mods.updates, await bridge.checkContentUpdates(inst.id, type));
        if (mods.updates[f] === undefined) continue;
        await bridge.updateContent(inst.id, type, f);
        delete mods.updates[f];
      }
      done++;
    } catch {
      /* counted as not done */
    }
  }
  mods.picked.clear();
  if (kind === "remove") mods.selecting = false;
  await refreshInstalled();
  renderMods();
  toast(t(`bulk.done.${kind}`, { n: done }));
}
$("#bulk-on").onclick = () => bulk("on");
$("#bulk-off").onclick = () => bulk("off");
$("#bulk-update").onclick = () => bulk("update");
$("#bulk-remove").onclick = () => bulk("remove");

// ---------- Toasts ----------

function toast(text: string, kind: "good" | "error" = "good") {
  const box = el("div", `toast ${kind}`);
  box.append(el("span", "toast-ico", kind === "good" ? "✓" : "!"), el("span", "", text));
  $("#toasts").append(box);
  setTimeout(() => box.classList.add("out"), 3200);
  setTimeout(() => box.remove(), 3600);
}

// ---------- Right-click menu on instances ----------

const ctx = $("#ctx-menu");
function openInstanceMenu(inst: UiInstance, x: number, y: number) {
  const items: [string, () => void, string?][] = [
    [`▶  ${t("play.play")}`, () => (select(inst.id), startGame(inst.id))],
    ...(inst.loader !== "vanilla" ? ([[`🛟  ${t("safe.button")}`, () => (select(inst.id), $("#d-safe").click())]] as [string, () => void][]) : []),
    [`🥔  ${t("detail.boost").replace(/^🥔\s*/, "")}`, () => (select(inst.id), $("#d-boost").click())],
    [`⧉  ${t("detail.copy")}`, () => (select(inst.id), $("#d-copy").click())],
    [`📤  ${t("detail.share")}`, () => (select(inst.id), $("#d-share").click())],
    [`✎  ${t("detail.edit")}`, () => (select(inst.id), openInstanceDialog(state.instances.find((i) => i.id === inst.id)!))],
    [`📁  ${t("detail.folder")}`, () => bridge.openFolder(inst.id)],
    [`🗑  ${t("detail.delete")}`, () => (select(inst.id), $("#d-delete").click()), "danger"],
  ];
  openMenu(items.map(([label, fn, cls]) => ({ label, fn, cls, disabled: !!inst.running && !label.includes("📁") })), x, y);
}

/** A glass pop-up menu at (x, y). Also used for profiles, backups, nicknames and LAN joins. */
function openMenu(items: { label: string; fn: () => void; cls?: string; disabled?: boolean; note?: boolean }[], x: number, y: number) {
  ctx.replaceChildren(
    ...items.map((it) => {
      if (it.note) return el("div", "ctx-note", it.label);
      const b = el("button", `ctx-item${it.cls ? " " + it.cls : ""}`, it.label) as HTMLButtonElement;
      b.type = "button";
      b.disabled = !!it.disabled;
      b.onclick = () => {
        closeMenu();
        it.fn();
      };
      return b;
    }),
  );
  ctx.classList.remove("hidden");
  const r = ctx.getBoundingClientRect();
  ctx.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  ctx.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
}
const menuAt = (btn: HTMLElement) => {
  const r = btn.getBoundingClientRect();
  return [r.left, r.bottom + 6] as const;
};
function closeMenu() {
  ctx.classList.add("hidden");
}
document.addEventListener("pointerdown", (e) => {
  if (!ctx.classList.contains("hidden") && !ctx.contains(e.target as Node)) closeMenu();
});
document.addEventListener("keydown", (e) => e.key === "Escape" && closeMenu());
window.addEventListener("blur", closeMenu);

// ---------- Smooth closing: dialogs slide away before they close ----------

const realClose = HTMLDialogElement.prototype.close;
const realShowModal = HTMLDialogElement.prototype.showModal;
const closing = new WeakMap<HTMLDialogElement, number>();
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, rv?: string) {
  if (!this.open || closing.has(this) || matchMedia("(prefers-reduced-motion: reduce)").matches) return realClose.call(this, rv);
  this.classList.add("closing");
  closing.set(this, window.setTimeout(() => {
    closing.delete(this);
    this.classList.remove("closing");
    realClose.call(this, rv);
  }, 200));
};
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  const timer = closing.get(this);
  if (timer !== undefined) {
    // Re-opened while sliding away: stay open.
    clearTimeout(timer);
    closing.delete(this);
    this.classList.remove("closing");
    return;
  }
  if (!this.open) realShowModal.call(this);
};

// ---------- Share ----------

$("#d-share").onclick = async () => {
  const inst = current();
  if (!inst) return;
  try {
    const r = await bridge.shareInstance(inst.id);
    if (!r) return;
    toast(t("share.done", { name: inst.name }));
    if (r.skippedCurseForge.length) toast(t("share.skipped", { names: r.skippedCurseForge.slice(0, 4).join(", ") + (r.skippedCurseForge.length > 4 ? "…" : "") }), "error");
  } catch (err) {
    toast(t("file.failed", { msg: errText(err) }), "error");
  }
};

// ---------- Crash helper ----------

const crashDialog = $<HTMLDialogElement>("#crash-dialog");
bridge.onCrash(({ id, info }) => {
  const inst = state.instances.find((i) => i.id === id);
  if (!inst) return;
  $("#crash-text").textContent = t(`crash.${info.cause}`, { mod: info.mod ?? "" });
  $("#crash-log").textContent = info.tail;
  const msg = $("#crash-msg");
  msg.classList.add("hidden");
  const play = $<HTMLButtonElement>("#crash-play");
  play.classList.add("hidden");
  play.onclick = () => {
    crashDialog.close();
    select(id);
    startGame(id);
  };
  const say = (text: string) => {
    msg.textContent = text;
    msg.className = "file-msg good";
  };
  const gb = (mb: number) => `${+(mb / 1024).toFixed(1)} GB`;
  $("#crash-fixes").replaceChildren(
    ...info.fixes.map((fix) => {
      const label =
        fix.kind === "memory" ? t("crash.fix.memory", { gb: gb(fix.mb) }) :
        fix.kind === "lessMemory" ? t("crash.fix.lessMemory", { gb: gb(fix.mb) }) :
        fix.kind === "disable" ? t("crash.fix.disable", { name: fix.name }) :
        t(`crash.fix.${fix.kind}`);
      const b = el("button", "btn", label) as HTMLButtonElement;
      b.type = "button";
      b.onclick = async () => {
        if (fix.kind === "safe") {
          crashDialog.close();
          select(id);
          startGame(id, undefined, true);
          return;
        }
        if (fix.kind === "modcheck") {
          crashDialog.close();
          select(id);
          const issues = await bridge.checkMods(id).catch(() => [] as ModIssue[]);
          if (!issues.length) toast(t("crash.noModIssues"));
          else if (await showCheckDialog(inst, issues)) startGame(id);
          return;
        }
        b.disabled = true;
        try {
          if (fix.kind === "repair") await bridge.repairInstance(id);
          else await bridge.crashFix(id, fix);
          say(t("crash.fixed"));
          play.classList.remove("hidden");
          await refresh();
        } catch (err) {
          msg.textContent = errText(err);
          msg.className = "file-msg error";
          b.disabled = false;
        }
      };
      return b;
    }),
  );
  $("#crash-close").onclick = () => crashDialog.close();
  applyI18n(crashDialog);
  crashDialog.showModal();
});

// ---------- Favourite mods ----------

const favList = () => state.settings?.favourites ?? [];
function starButton(hit: ModHit): HTMLElement {
  const on = favList().some((f) => f.projectId === hit.project_id);
  const b = el("button", `btn btn-small btn-ghost star${on ? " on" : ""}`, on ? "★" : "☆") as HTMLButtonElement;
  b.type = "button";
  b.title = on ? t("fav.remove") : t("fav.add");
  b.onclick = async (e) => {
    e.stopPropagation();
    const list = favList().filter((f) => f.projectId !== hit.project_id);
    if (!on) list.push({ projectId: hit.project_id, title: hit.title, iconUrl: hit.icon_url ?? null, type: mods.type });
    state.settings = await bridge.saveSettings({ favourites: list });
    if (!on) toast(t("fav.added", { name: hit.title }));
    renderMods();
  };
  return b;
}

// ---------- Mod profiles ----------

$("#mod-profiles").onclick = async (e) => {
  const inst = current();
  if (!inst) return;
  const profiles = await bridge.listProfiles(inst.id).catch(() => ({} as Record<string, string[]>));
  const names = Object.keys(profiles);
  const [x, y] = menuAt(e.currentTarget as HTMLElement);
  openMenu(
    [
      ...(names.length ? [] : [{ label: t("prof.none"), fn: () => {}, note: true }]),
      ...names.map((n) => ({
        label: `▶  ${n}  ·  ${t("prof.mods", { n: profiles[n].length })}`,
        disabled: !!inst.running,
        fn: async () => {
          await bridge.applyProfile(inst.id, n);
          toast(t("prof.applied", { name: n }));
          await refreshInstalled();
          renderMods();
        },
      })),
      {
        label: `＋  ${t("prof.save")}`,
        fn: async () => {
          if (!(await askConfirm({ title: t("prof.saveTitle"), text: t("prof.saveText"), ok: t("common.save"), input: t("prof.namePh") })) || !confirmValue) return;
          await bridge.saveProfile(inst.id, confirmValue);
          toast(t("prof.saved", { name: confirmValue }));
        },
      },
      ...names.map((n) => ({
        label: `🗑  ${t("prof.delete", { name: n })}`,
        cls: "danger",
        fn: async () => {
          await bridge.deleteProfile(inst.id, n);
          toast(t("prof.deleted", { name: n }));
        },
      })),
    ],
    x,
    y,
  );
};

// ---------- PvP tab ----------

let pvpSeq = 0;
async function loadPvp() {
  const inst = current();
  if (!inst) return;
  const seq = ++pvpSeq;
  const box = $("#pvp-packs");
  if (inst.loader === "vanilla") {
    $("#pvp-note").textContent = t("pvp.vanilla");
    box.replaceChildren();
    return;
  }
  $("#pvp-note").textContent = t("pvp.loading");
  try {
    const packs = await bridge.pvpPacks(inst.id);
    if (seq !== pvpSeq || current()?.id !== inst.id) return;
    $("#pvp-note").textContent = t("pvp.note");
    box.replaceChildren(
      ...packs.map((p) => {
        const card = el("div", "pvp-card");
        const head = el("div", "pvp-head");
        const text = el("div", "grow");
        text.append(el("div", "pvp-title", `${p.icon} ${t(`pvp.${p.id}`)}`), el("div", "pvp-desc", t(`pvp.${p.id}Desc`)));
        const fit = p.mods.filter((m) => m.fits);
        const missing = fit.filter((m) => !m.installed);
        const btn = el("button", `btn btn-small ${missing.length ? "btn-primary" : "btn-installed"}`, missing.length ? t("pvp.install", { n: missing.length }) : t("pvp.allIn")) as HTMLButtonElement;
        btn.disabled = !missing.length || !!inst.running;
        btn.onclick = async () => {
          btn.disabled = true;
          btn.textContent = t("mods.installing");
          try {
            const r = await bridge.pvpInstall(inst.id, p.id);
            toast(t("pvp.done", { n: r.added.length, pack: t(`pvp.${p.id}`) }));
            if (r.failed.length) toast(t("check.failed", { names: r.failed.join(", ") }), "error");
          } catch (err) {
            toast(t("file.failed", { msg: errText(err) }), "error");
          }
          refreshCounts();
          loadPvp();
        };
        head.append(text, btn);
        const chips = el("div", "pvp-chips");
        for (const m of p.mods) {
          const chip = el("span", `pvp-chip${m.installed ? " in" : ""}${m.fits ? "" : " off"}`);
          if (m.icon) {
            const img = document.createElement("img");
            img.src = m.icon;
            img.alt = "";
            chip.append(img);
          }
          chip.append(document.createTextNode(m.installed ? `✓ ${m.title}` : m.title));
          if (!m.fits) chip.title = t("pvp.noFit");
          chips.append(chip);
        }
        card.append(head, chips);
        return card;
      }),
    );
  } catch (err) {
    $("#pvp-note").textContent = errText(err);
  }
}

// ---------- Worlds tab: backups + maps ----------

const fmtSize = (b: number) => (b > 1 << 30 ? `${(b / (1 << 30)).toFixed(1)} GB` : `${Math.max(1, Math.round(b / (1 << 20)))} MB`);
let worldsSeq = 0;
async function loadWorlds() {
  const inst = current();
  if (!inst) return;
  const seq = ++worldsSeq;
  $<HTMLInputElement>("#worlds-auto").checked = !!inst.autoBackup;
  const list = await bridge.listWorlds(inst.id).catch(() => []);
  if (seq !== worldsSeq || current()?.id !== inst.id) return;
  $("#worlds-note").textContent = list.length ? "" : t("worlds.none");
  $("#worlds-list").replaceChildren(
    ...list.map((w) => {
      const li = el("li", "mod");
      const icon = w.icon ? Object.assign(document.createElement("img"), { src: w.icon, className: "mod-icon world-icon", alt: "" }) : el("div", "mod-icon", "🌍");
      const body = el("div", "mod-body");
      body.append(el("div", "mod-title", w.name), el("div", "mod-sub", `${t("meta.lastPlayed", { date: new Date(w.lastPlayed).toLocaleString(tLocale()) })} · ${fmtSize(w.size)}${w.backups ? ` · ${t("worlds.nBackups", { n: w.backups })}` : ""}`));
      const backup = el("button", "btn btn-small btn-primary", t("worlds.backup")) as HTMLButtonElement;
      backup.disabled = !!inst.running;
      backup.onclick = async () => {
        backup.disabled = true;
        backup.textContent = t("worlds.backingUp");
        try {
          await bridge.backupWorld(inst.id, w.name);
          toast(t("worlds.backedUp", { name: w.name }));
        } catch (err) {
          toast(t("file.failed", { msg: errText(err) }), "error");
        }
        loadWorlds();
      };
      const more = el("button", "btn btn-small", `${t("worlds.backups")} ▾`) as HTMLButtonElement;
      more.onclick = async () => {
        const backups = await bridge.listBackups(inst.id, w.name);
        const [x, y] = menuAt(more);
        openMenu(
          [
            ...(backups.length ? [] : [{ label: t("worlds.noBackups"), fn: () => {}, note: true }]),
            ...backups.slice(0, 12).map((b) => ({
              label: `↩  ${new Date(b.time).toLocaleString(tLocale())}  ·  ${fmtSize(b.size)}${b.file.includes("-auto") ? `  · ${t("worlds.autoTag")}` : ""}`,
              disabled: !!inst.running,
              fn: async () => {
                if (!(await askConfirm({ title: t("worlds.restoreTitle", { name: w.name }), text: t("worlds.restoreText"), ok: t("worlds.restore") }))) return;
                try {
                  await bridge.restoreWorld(inst.id, w.name, b.file);
                  toast(t("worlds.restored", { name: w.name }));
                } catch (err) {
                  toast(t("file.failed", { msg: errText(err) }), "error");
                }
                loadWorlds();
              },
            })),
            { label: `📁  ${t("worlds.openBackups")}`, fn: () => bridge.openBackups(inst.id, w.name) },
          ],
          x,
          y,
        );
      };
      const actions = el("div", "mod-actions");
      actions.append(backup, more);
      li.append(icon, body, actions);
      return li;
    }),
  );
  if (!mapsLoaded) searchMaps();
}
$<HTMLInputElement>("#worlds-auto").onchange = async (e) => {
  const inst = current();
  if (!inst) return;
  await bridge.updateInstance(inst.id, { autoBackup: (e.target as HTMLInputElement).checked || undefined });
  await refresh();
};
$("#worlds-folder").onclick = () => current() && bridge.openSaves(current()!.id);

let mapsLoaded = false;
let mapsSeq = 0;
async function searchMaps() {
  mapsLoaded = true;
  const seq = ++mapsSeq;
  $("#maps-note").textContent = t("mods.searching");
  try {
    const r = await bridge.searchMaps($<HTMLInputElement>("#maps-search").value.trim());
    if (seq !== mapsSeq) return;
    $("#maps-note").textContent = r.hits.length ? (r.limited ? t("maps.limited") : "") : t("maps.none");
    $("#maps-list").replaceChildren(
      ...r.hits.map((m) => {
        const li = el("li", "mod");
        const body = el("div", "mod-body");
        const title = el("div", "mod-title", m.name);
        title.append(authorLine(m.author, m.pageUrl), sourceBadge("curseforge", m.pageUrl));
        body.append(title, el("div", "mod-desc", m.summary), el("div", "mod-sub", t("maps.downloads", { n: compactNum(m.downloads) })));
        const btn = el("button", "btn btn-small btn-primary", t("mods.install")) as HTMLButtonElement;
        btn.onclick = async () => {
          const inst = current();
          if (!inst) return;
          btn.disabled = true;
          btn.textContent = t("mods.installing");
          try {
            const res = await bridge.installMap(inst.id, m.id);
            if (res.installed) toast(t("maps.installed", { name: res.installed }));
            else toast(t("maps.manual"), "error");
            loadWorlds();
          } catch (err) {
            toast(t("file.failed", { msg: errText(err) }), "error");
          }
          btn.disabled = false;
          btn.textContent = t("mods.install");
        };
        const actions = el("div", "mod-actions");
        actions.append(btn);
        li.append(modIcon(m.icon, m.name), body, actions);
        return li;
      }),
    );
  } catch (err) {
    $("#maps-note").textContent = errText(err);
  }
}
let mapsTimer: number | undefined;
$("#maps-search").addEventListener("input", () => {
  clearTimeout(mapsTimer);
  mapsTimer = window.setTimeout(searchMaps, 400);
});

// ---------- LAN games on Home ----------

let lanGames: { motd: string; host: string; port: number }[] = [];
async function pollLan() {
  if (homeView && !document.hidden) {
    lanGames = await bridge.listLan().catch(() => []);
    renderLan();
  }
}
setInterval(pollLan, 3000);
function joinPicker(address: string, x: number, y: number) {
  if (!state.instances.length) return toast(t("file.noInstances"), "error");
  openMenu(
    [{ label: t("inv.ask"), fn: () => {}, note: true }, ...state.instances.map((i) => ({
      label: `▶  ${i.name}  ·  ${i.mcVersion} ${loaderName(i.loader)}`,
      disabled: !!i.running || state.busy.has(i.id),
      fn: () => {
        select(i.id);
        showTab("log");
        startGame(i.id, undefined, false, address);
      },
    }))],
    x,
    y,
  );
}
function renderLan() {
  $("#lan-wrap").classList.toggle("hidden", !lanGames.length);
  $("#lan").replaceChildren(
    ...lanGames.map((g) => {
      const card = el("div", "recent-card");
      const text = el("div", "grow");
      text.append(el("div", "name", g.motd || t("lan.world")), el("div", "sub", `${g.host}:${g.port}`));
      const join = el("button", "btn btn-primary btn-small", `▶ ${t("inv.join")}`) as HTMLButtonElement;
      join.onclick = (e) => {
        e.stopPropagation();
        const [x, y] = menuAt(join);
        joinPicker(`${g.host}:${g.port}`, x, y);
      };
      card.append(text, join);
      return card;
    }),
  );
}

// ---------- Invite links ----------

async function takeInvite() {
  const address = await bridge.takeInvite().catch(() => null);
  if (!address) return;
  const dlg = $<HTMLDialogElement>("#invite-dialog");
  $("#invite-sub").textContent = address;
  let chosen = state.selected ?? state.instances[0]?.id ?? null;
  const render = () => {
    $("#invite-list").replaceChildren(
      ...state.instances.map((i) => {
        const row = el("button", `file-row${i.id === chosen ? " selected" : ""}`) as HTMLButtonElement;
        row.type = "button";
        const text = el("div", "grow");
        text.append(el("div", "name", i.name), el("div", "sub", `${i.mcVersion} · ${loaderName(i.loader)}`));
        row.append(el("span", "radio"), text);
        row.onclick = () => ((chosen = i.id), render());
        return row;
      }),
    );
  };
  render();
  $<HTMLButtonElement>("#invite-ok").disabled = !state.instances.length;
  $("#invite-ok").onclick = () => {
    dlg.close();
    if (!chosen) return;
    select(chosen);
    showTab("log");
    startGame(chosen, undefined, false, address);
  };
  $("#invite-cancel").onclick = () => dlg.close();
  applyI18n(dlg);
  dlg.showModal();
}
bridge.onInvite(() => void takeInvite());
function inviteLink(address: string) {
  return `liquidlauncher://join/${address.trim()}`;
}

// ---------- Saved nicknames ----------

$("#nick-saved").onclick = (e) => {
  const saved = state.settings?.nicknames ?? [];
  const cur = state.settings?.username ?? "";
  const [x, y] = menuAt(e.currentTarget as HTMLElement);
  openMenu(
    [
      ...(saved.length ? [] : [{ label: t("nick.none"), fn: () => {}, note: true }]),
      ...saved.map((n) => ({
        label: `${n === cur ? "✓" : "  "}  ${n}`,
        fn: async () => {
          state.settings = await bridge.saveSettings({ username: n });
          showNickname();
          toast(t("nick.switched", { name: n }));
        },
      })),
      ...(cur && !saved.includes(cur)
        ? [{ label: `＋  ${t("nick.save", { name: cur })}`, fn: async () => {
            state.settings = await bridge.saveSettings({ nicknames: [...saved, cur].slice(0, 12) });
            toast(t("nick.savedToast", { name: cur }));
          } }]
        : []),
      ...(saved.includes(cur)
        ? [{ label: `🗑  ${t("nick.remove", { name: cur })}`, cls: "danger", fn: async () => {
            state.settings = await bridge.saveSettings({ nicknames: saved.filter((n) => n !== cur) });
          } }]
        : []),
    ],
    x,
    y,
  );
};

// ---------- Profile page ----------

$("#avatar").onclick = async () => {
  const dlg = $<HTMLDialogElement>("#profile-dialog");
  const ms = activeMs();
  $("#pp-name").textContent = ms?.name ?? state.settings?.username ?? "";
  // Face from the skin in the Skin window (head + hat layer), or the letter avatar look.
  const canvas = $<HTMLCanvasElement>("#pp-face");
  const g = canvas.getContext("2d")!;
  g.clearRect(0, 0, 8, 8);
  const skin = await bridge.getSkin().catch(() => null);
  const img = new Image();
  await new Promise((r) => ((img.onload = img.onerror = r), (img.src = skin ?? placeholderSkin())));
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8);
  g.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
  const s = await bridge.profileStats().catch(() => null);
  $("#pp-since").textContent = s?.since ? t("pp.since", { date: new Date(s.since).toLocaleDateString(tLocale(), { day: "numeric", month: "long", year: "numeric" }) }) : "";
  const tile = (n: string, label: string) => {
    const d = el("div", "pp-stat");
    d.append(el("div", "pp-num", n), el("div", "pp-label", label));
    return d;
  };
  $("#pp-stats").replaceChildren(
    ...(s
      ? [
          tile(s.playTimeMs ? playTime(s.playTimeMs) : "0", t("pp.played")),
          tile(String(s.instances), t("pp.instances")),
          tile(String(s.mods), t("pp.mods")),
          tile(String(s.worlds), t("pp.worlds")),
          tile(String(s.screenshots), t("pp.shots")),
          tile(s.topVersion ?? "—", t("pp.version")),
          ...(s.topInstance ? [tile(s.topInstance.name, t("pp.top"))] : []),
        ]
      : []),
  );
  $("#pp-x").onclick = () => dlg.close();
  applyI18n(dlg);
  dlg.showModal();
};

// ---------- Performance boost ----------

const gbText = (mb: number) => `${+(mb / 1024).toFixed(1)} GB`;

$("#d-boost").onclick = async () => {
  const inst = current();
  if (!inst) return;
  const dlg = $<HTMLDialogElement>("#boost-dialog");
  const ok = $<HTMLButtonElement>("#boost-ok");
  const cancel = $<HTMLButtonElement>("#boost-cancel");
  const list = $("#boost-list");
  const msg = $("#boost-msg");
  const wait = $("#boost-progress-wrap");
  const say = (text: string, tone: "" | "error" | "good" = "") => {
    msg.textContent = text;
    msg.className = `file-msg${tone ? ` ${tone}` : ""}`;
    msg.classList.toggle("hidden", !text);
  };
  list.replaceChildren();
  say("");
  $("#boost-text").textContent = t("boost.checking");
  wait.classList.remove("hidden");
  ok.classList.remove("hidden");
  ok.disabled = true;
  cancel.disabled = false;
  cancel.textContent = t("common.cancel");
  cancel.onclick = () => dlg.close();
  applyI18n(dlg);
  dlg.showModal();

  let plan: Awaited<ReturnType<Api["boostPlan"]>>;
  try {
    plan = await bridge.boostPlan(inst.id);
  } catch (err) {
    wait.classList.add("hidden");
    say(t("file.failed", { msg: errText(err) }), "error");
    return;
  }
  wait.classList.add("hidden");
  const row = (ico: string, what: string, why: string) => {
    const li = el("li");
    const body = el("div", "grow");
    body.append(el("div", "what", what), el("div", "why", why));
    li.append(el("span", "ico", ico), body);
    return li;
  };
  const memChange = plan.memoryMb !== plan.currentMemoryMb;
  if (memChange) list.append(row("🧠", t("boost.memory", { from: gbText(plan.currentMemoryMb), to: gbText(plan.memoryMb) }), t("boost.memoryWhy")));
  for (const m of plan.mods) list.append(row("⚡", m.title, t(`boost.why.${m.slug}`) === `boost.why.${m.slug}` ? m.why : t(`boost.why.${m.slug}`)));
  if (plan.vanilla) $("#boost-text").textContent = t("boost.vanilla");
  else $("#boost-text").textContent = plan.mods.length || memChange ? t("boost.text") : t("boost.nothing");
  if (!plan.mods.length && !memChange) {
    ok.classList.add("hidden");
    cancel.textContent = t("file.close");
    return;
  }
  ok.disabled = false;
  ok.onclick = async () => {
    ok.disabled = cancel.disabled = true;
    wait.classList.remove("hidden");
    say(t("boost.working"));
    try {
      const r = await bridge.boostApply(inst.id);
      let text = r.installed.length ? t("boost.done", { names: r.installed.join(", ") }) : "";
      text += (text ? " " : "") + t("boost.memSet", { mem: gbText(r.memoryMb) });
      if (r.failed.length) text += " " + t("check.failed", { names: r.failed.join(", ") });
      say(text, "good");
      ok.classList.add("hidden");
      cancel.textContent = t("file.close");
      resetMods();
      await refresh();
      refreshCounts();
      refreshActiveTab();
    } catch (err) {
      say(t("file.failed", { msg: errText(err) }), "error");
      ok.disabled = false;
    } finally {
      wait.classList.add("hidden");
      cancel.disabled = false;
    }
  };
};

// ---------- CurseForge files to download by hand (the launcher sorts them in) ----------

const manualDialog = $<HTMLDialogElement>("#manual-dialog");
let manualItems: { name: string; url: string; fileName: string; done: boolean }[] = [];
let manualInstance = "";

function renderManual() {
  const left = manualItems.filter((m) => !m.done).length;
  $("#manual-text").textContent = left ? t("manual.text", { n: left, instance: $("#manual-title").dataset.instance ?? "" }) : t("manual.allDone");
  $("#manual-text").className = `check-text${left ? "" : " good"}`;
  $("#manual-list").replaceChildren(
    ...manualItems.map((m) => {
      const li = el("li");
      const body = el("div", "grow");
      body.append(el("div", "what", m.name), el("div", "why", m.done ? t("manual.added") : m.fileName));
      li.append(el("span", "ico", m.done ? "✅" : "⏳"), body);
      if (!m.done) {
        const b = el("button", "btn btn-small", t("manual.open")) as HTMLButtonElement;
        b.type = "button";
        b.onclick = () => bridge.openCurseForge(m.url);
        li.append(b);
      }
      return li;
    }),
  );
  $("#manual-all").classList.toggle("hidden", !left);
}

bridge.onManualList((p) => {
  manualInstance = p.instanceId;
  manualItems = p.items.map((i) => ({ ...i, done: false }));
  $("#manual-title").dataset.instance = p.instance;
  applyI18n(manualDialog);
  renderManual();
  if (!manualDialog.open) manualDialog.showModal();
});
bridge.onManualFound((p) => {
  if (p.instanceId !== manualInstance) return;
  const item = manualItems.find((m) => m.name === p.name && !m.done);
  if (item) item.done = true;
  renderManual();
  if (state.selected === p.instanceId) {
    refreshCounts();
    if (isContentTab(activeTab)) {
      resetMods();
      loadMods();
    }
  }
});
$("#manual-all").onclick = async () => {
  for (const m of manualItems.filter((x) => !x.done)) {
    await bridge.openCurseForge(m.url);
    await new Promise((r) => setTimeout(r, 400)); // let the browser keep up
  }
};
$("#manual-close").onclick = () => manualDialog.close();

// ---------- Pre-launch mod check ----------

/** Resolves true to go ahead with launching, false to cancel. */
async function preLaunchCheck(inst: UiInstance): Promise<boolean> {
  let issues: ModIssue[];
  try {
    issues = await bridge.checkMods(inst.id);
  } catch {
    return true; // the check never blocks playing
  }
  if (!issues.length) return true;
  return showCheckDialog(inst, issues);
}

function issueRow(issue: ModIssue, inst: UiInstance): HTMLElement {
  const li = el("li");
  const body = el("div", "grow");
  let ico = "⚠️";
  if (issue.kind === "noloader") {
    body.append(el("div", "what", t("check.noloader.what")), el("div", "why", t("check.noloader.why", { n: issue.count })));
  } else if (issue.kind === "loader") {
    body.append(el("div", "what", issue.name), el("div", "why", t("check.loader.why", { loaders: loaderList(issue.loaders), loader: loaderName(inst.loader) })));
  } else if (issue.kind === "version") {
    body.append(el("div", "what", issue.name), el("div", "why", t("check.version.why", { wants: issue.wants, mc: inst.mcVersion })));
  } else {
    ico = "➕";
    const why = t("check.missing.why", { mods: issue.neededBy.slice(0, 3).join(", ") + (issue.neededBy.length > 3 ? "…" : "") });
    body.append(el("div", "what", t("check.missing.what", { name: issue.name })), el("div", "why", issue.fixable ? why : `${why}. ${t("check.missing.cant")}`));
  }
  li.append(el("span", "ico", ico), body);
  return li;
}

function showCheckDialog(inst: UiInstance, first: ModIssue[]): Promise<boolean> {
  const dlg = $<HTMLDialogElement>("#check-dialog");
  const fix = $<HTMLButtonElement>("#check-fix");
  const anyway = $<HTMLButtonElement>("#check-anyway");
  const cancel = $<HTMLButtonElement>("#check-cancel");
  const msg = $("#check-msg");
  const say = (text: string, tone: "" | "error" | "good" = "") => {
    msg.textContent = text;
    msg.className = `file-msg${tone ? ` ${tone}` : ""}`;
    msg.classList.toggle("hidden", !text);
  };
  const render = (issues: ModIssue[], canFix: boolean) => {
    $("#check-text").textContent = t(issues.length === 1 ? "check.text1" : "check.text", { n: issues.length, name: inst.name });
    $("#check-list").replaceChildren(...issues.map((i) => issueRow(i, inst)));
    const fixable = issues.some((i) => i.kind === "loader" || i.kind === "version" || (i.kind === "missing" && i.fixable));
    fix.classList.toggle("hidden", !canFix || !fixable);
  };
  render(first, true);
  say(first.some((i) => i.kind !== "noloader") ? t("check.hint") : "");
  fix.disabled = anyway.disabled = cancel.disabled = false;

  return new Promise((resolve) => {
    let busy = false;
    const finish = (go: boolean) => {
      fix.onclick = anyway.onclick = cancel.onclick = null;
      dlg.oncancel = null;
      dlg.close();
      resolve(go);
    };
    cancel.onclick = () => finish(false);
    anyway.onclick = () => finish(true);
    dlg.oncancel = (e) => {
      e.preventDefault();
      if (!busy) finish(false);
    };
    fix.onclick = async () => {
      busy = true;
      fix.disabled = anyway.disabled = cancel.disabled = true;
      say(t("check.fixing"));
      try {
        const r = await bridge.fixMods(inst.id);
        for (const m of r.manual.slice(0, 3)) bridge.openCurseForge(m.url);
        const parts: string[] = [];
        if (r.fixed.length) parts.push(t("check.fixed", { names: r.fixed.join(", ") }));
        if (r.disabled.length) parts.push(t("check.disabled", { names: r.disabled.join(", ") }));
        if (r.failed.length) parts.push(t("check.failed", { names: r.failed.join(", ") }));
        if (r.manual.length) parts.push(t("cf.manual", { names: r.manual.map((m) => m.name).join(", ") }));
        resetMods();
        refreshCounts();
        refreshActiveTab();
        const left = await bridge.checkMods(inst.id).catch(() => [] as ModIssue[]);
        if (!left.length && !r.manual.length) {
          appendLog(inst.id, parts.join(" "));
          finish(true);
          return;
        }
        render(left, false);
        say(parts.join(" ") || t("check.nothing"), left.length ? "error" : "good");
      } catch (err) {
        say(t("file.failed", { msg: errText(err) }), "error");
      } finally {
        busy = false;
        fix.disabled = anyway.disabled = cancel.disabled = false;
      }
    };
    applyI18n(dlg);
    dlg.showModal();
  });
}

(async () => {
  state.settings = await bridge.getSettings();
  appInfo = await bridge.appInfo().catch(() => appInfo);
  discordOk = await bridge.discordAvailable().catch(() => false);
  setLanguage(resolveLanguage(state.settings.language, appInfo.systemLocale));
  applyLook(state.settings);
  accounts = await bridge.listAccounts().catch(() => []);
  showNickname();
  await refresh();
  refreshCounts();
  await pullOpenedFiles(); // the launcher was started by opening a mod/pack file
  void takeInvite(); // or by an invite link
  void pollLan();
  if (!fileBusy) maybeShowWhatsNew();
})();

/* ---------- Foldable button groups ---------- */
/** Each [data-fold-for] button opens/closes its [data-fold] group; the choice is remembered. */
function setupFolds(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-fold-for]").forEach((btn) => {
    const key = btn.dataset.foldFor!;
    const box = document.querySelector<HTMLElement>(`[data-fold="${key}"]`);
    if (!box) return;
    const set = (open: boolean): void => {
      box.classList.toggle("open", open);
      btn.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      box.inert = !open;
      localStorage.setItem(`fold:${key}`, open ? "1" : "0");
    };
    set(localStorage.getItem(`fold:${key}`) === "1");
    btn.addEventListener("click", () => set(!box.classList.contains("open")));
  });
  // Turn transitions on only after the first paint, so saved states don't animate at startup.
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add("motion")));
}
setupFolds();
