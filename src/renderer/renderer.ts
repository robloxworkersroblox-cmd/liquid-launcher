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
}

interface UiSettings {
  username: string;
  memoryMb: number;
  javaPath: string;
  jvmArgs: string;
  showSnapshots: boolean;
  closeOnLaunch: boolean;
  activeAccount: string;
  msClientId: string;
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
}

interface InstalledMod {
  filename: string;
  enabled: boolean;
  size: number;
  meta?: { projectId: string; versionId: string; title: string; versionNumber: string; iconUrl?: string | null; dependency?: boolean };
}

type UpdateEvent =
  | { type: "available"; version: string; current: string; notes?: string }
  | { type: "progress"; percent: number }
  | { type: "downloaded" }
  | { type: "error"; message: string };

interface Api {
  listVersions(includeSnapshots: boolean): Promise<{ id: string; type: string }[]>;
  listLoaderVersions(loader: Loader, mc: string): Promise<{ version: string; stable: boolean }[]>;
  listInstances(): Promise<UiInstance[]>;
  createInstance(input: Partial<UiInstance>): Promise<UiInstance>;
  updateInstance(id: string, patch: Partial<UiInstance>): Promise<UiInstance>;
  deleteInstance(id: string): Promise<void>;
  openFolder(id: string, sub?: "mods"): Promise<string>;
  searchMods(id: string, params: { query: string; sort: string; offset: number }): Promise<{ hits: ModHit[]; total_hits: number }>;
  listMods(id: string): Promise<InstalledMod[]>;
  installedProjects(id: string): Promise<string[]>;
  installMod(id: string, projectId: string): Promise<string[]>;
  setModEnabled(id: string, file: string, on: boolean): Promise<void>;
  removeMod(id: string, file: string): Promise<void>;
  checkModUpdates(id: string): Promise<Record<string, string>>;
  updateMod(id: string, file: string): Promise<void>;
  listAccounts(): Promise<MsAccount[]>;
  signIn(): Promise<MsAccount>;
  removeAccount(uuid: string): Promise<void>;
  msSignInInfo(): Promise<MsSignInInfo>;
  installUpdate(): Promise<void>;
  onUpdate(cb: (e: UpdateEvent) => void): void;
  getSettings(): Promise<UiSettings>;
  saveSettings(patch: Partial<UiSettings>): Promise<UiSettings>;
  launch(id: string): Promise<void>;
  kill(id: string): Promise<void>;
  onProgress(cb: (p: { id: string; stage: string; done: number; total: number }) => void): void;
  onLog(cb: (p: { id: string; line: string }) => void): void;
  onState(cb: (p: { id: string; running: boolean; code?: number }) => void): void;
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

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

const LOADER_NAMES: Record<Loader, string> = {
  vanilla: "Vanilla", fabric: "Fabric", quilt: "Quilt", forge: "Forge", neoforge: "NeoForge",
};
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

function renderList() {
  const list = $("#instance-list");
  list.replaceChildren();
  for (const inst of state.instances) {
    const li = el("li");
    if (inst.id === state.selected) li.classList.add("active");
    const name = el("div", "name");
    if (inst.running) name.append(el("span", "dot"));
    name.append(document.createTextNode(inst.name));
    li.append(name, el("div", "sub", `${inst.mcVersion} · ${LOADER_NAMES[inst.loader]}`));
    li.onclick = () => select(inst.id);
    list.append(li);
  }
}

function renderDetail() {
  const inst = current();
  $("#empty-state").classList.toggle("hidden", state.instances.length > 0);
  $("#detail").classList.toggle("hidden", !inst);
  if (!inst) return;

  $("#d-name").textContent = inst.name;
  const meta = $("#d-meta");
  meta.replaceChildren(
    el("span", "badge", `Minecraft ${inst.mcVersion}`),
    el("span", "badge", inst.loader === "vanilla" ? "Vanilla" : `${LOADER_NAMES[inst.loader]} ${inst.loaderVersion ?? "(latest)"}`),
    el("span", "", inst.lastPlayed ? `Last played ${new Date(inst.lastPlayed).toLocaleString()}` : "Never played"),
  );

  const busy = state.busy.has(inst.id);
  const play = $<HTMLButtonElement>("#d-play");
  play.textContent = inst.running ? "Stop" : busy ? "Preparing…" : "Play";
  play.classList.toggle("stop", !!inst.running);
  play.disabled = busy && !inst.running;
  $<HTMLButtonElement>("#d-delete").disabled = !!inst.running || busy;

  const p = state.progress.get(inst.id);
  $("#d-stage").textContent = inst.running ? "Running" : p ? `${p.stage}${p.total > 1 ? ` (${p.done}/${p.total})` : ""}` : "Ready";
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
  if (state.selected !== id) resetMods();
  state.selected = id;
  render();
  if (activeTab === "mods") loadMods();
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
  select.replaceChildren(new Option("Loading…", ""));
  try {
    const versions = await bridge.listVersions(field(instForm, "snapshots").checked);
    select.replaceChildren(...versions.map((v) => new Option(v.type === "snapshot" ? `${v.id} (snapshot)` : v.id, v.id)));
    if (keep && versions.some((v) => v.id === keep)) select.value = keep;
    else if (keep) {
      select.prepend(new Option(keep, keep));
      select.value = keep;
    }
  } catch (err) {
    select.replaceChildren(new Option("Could not load versions (offline?)", ""));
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
  select.replaceChildren(new Option("Loading…", ""));
  try {
    const versions = await bridge.listLoaderVersions(loader, mc);
    if (req !== loaderRequest) return;
    if (versions.length === 0) {
      select.replaceChildren(new Option("None available", ""));
      $("#instance-error").textContent = `${LOADER_NAMES[loader]} has no release for Minecraft ${mc}.`;
      submit.disabled = true;
      return;
    }
    select.replaceChildren(
      new Option("Latest stable (recommended)", ""),
      ...versions.map((v) => new Option(v.stable ? v.version : `${v.version} (unstable)`, v.version)),
    );
    if (keep) select.value = keep;
  } catch {
    if (req === loaderRequest) select.replaceChildren(new Option("Could not load versions", ""));
  }
}

function openInstanceDialog(inst: UiInstance | null) {
  state.editing = inst;
  instForm.reset();
  $("#instance-title").textContent = inst ? `Edit ${inst.name}` : "New instance";
  $("#instance-submit").textContent = inst ? "Save" : "Create";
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
  }
  $("#loader-version-label").classList.toggle("hidden", selectedLoader() === "vanilla");
  fillVersions(inst?.mcVersion);
  instDialog.showModal();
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
  };
  if (!data.mcVersion) {
    $("#instance-error").textContent = "Pick a Minecraft version.";
    return;
  }
  try {
    const saved = state.editing ? await bridge.updateInstance(state.editing.id, data) : await bridge.createInstance(data);
    instDialog.close();
    resetMods(); // game or loader version may have changed
    state.selected = saved.id;
    await refresh();
    if (activeTab === "mods") loadMods();
  } catch (err) {
    $("#instance-error").textContent = String((err as Error).message ?? err);
  }
});

// ---------- Settings dialog ----------

const setDialog = $<HTMLDialogElement>("#settings-dialog");
const setForm = $<HTMLFormElement>("#settings-form");

function openSettings() {
  const s = state.settings!;
  field(setForm, "username").value = s.username;
  field(setForm, "memoryMb").value = String(s.memoryMb);
  field(setForm, "javaPath").value = s.javaPath;
  field(setForm, "jvmArgs").value = s.jvmArgs;
  field(setForm, "showSnapshots").checked = s.showSnapshots;
  field(setForm, "closeOnLaunch").checked = s.closeOnLaunch;
  setDialog.showModal();
}

setForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  state.settings = await bridge.saveSettings({
    username: field(setForm, "username").value.trim(),
    memoryMb: Number(field(setForm, "memoryMb").value),
    javaPath: field(setForm, "javaPath").value.trim(),
    jvmArgs: field(setForm, "jvmArgs").value.trim(),
    showSnapshots: field(setForm, "showSnapshots").checked,
    closeOnLaunch: field(setForm, "closeOnLaunch").checked,
  });
  showNickname();
  setDialog.close();
});

document.querySelectorAll<HTMLButtonElement>("[data-close]").forEach((b) => {
  b.onclick = () => b.closest("dialog")?.close();
});

// ---------- Actions ----------

$("#new-instance").onclick = () => openInstanceDialog(null);
$("#empty-create").onclick = () => openInstanceDialog(null);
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
  if (!confirm(`Delete "${inst.name}"? Its worlds, mods and settings will be removed permanently.`)) return;
  await bridge.deleteInstance(inst.id);
  await refresh();
};
$("#d-play").onclick = async () => {
  const inst = current();
  if (!inst) return;
  if (inst.running) {
    await bridge.kill(inst.id);
    return;
  }
  state.busy.add(inst.id);
  state.logs.set(inst.id, []);
  renderDetail();
  try {
    await bridge.launch(inst.id);
  } catch (err) {
    const msg = String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
    appendLog(inst.id, `Launch failed: ${msg}`);
    state.progress.set(inst.id, { stage: "Launch failed", done: 0, total: 0 });
  } finally {
    state.busy.delete(inst.id);
    await refresh();
  }
};

// ---------- Tabs ----------

let activeTab: "log" | "mods" = "log";
document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => {
  tab.onclick = () => {
    activeTab = tab.dataset.tab as "log" | "mods";
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    $("#tab-log").classList.toggle("hidden", activeTab !== "log");
    $("#tab-mods").classList.toggle("hidden", activeTab !== "mods");
    if (activeTab === "mods") loadMods();
  };
});

// ---------- Mods ----------

const mods = {
  view: "installed" as "installed" | "browse",
  loaded: false,
  installed: [] as InstalledMod[],
  installedProjects: new Set<string>(),
  updates: {} as Record<string, string>,
  hits: [] as ModHit[],
  total: 0,
  searching: false,
  searchSeq: 0,
  busy: new Set<string>(), // project ids or file names with an operation in flight
  error: "",
};

function resetMods() {
  Object.assign(mods, {
    loaded: false, installed: [], installedProjects: new Set(), updates: {}, hits: [], total: 0, error: "",
  });
  mods.busy.clear();
  ($("#mod-search") as HTMLInputElement).value = "";
  $("#mods-count").textContent = "";
}

function errText(err: unknown): string {
  return String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

function compact(n: number): string {
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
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

async function refreshInstalled() {
  const inst = current();
  if (!inst) return;
  const [list, projects] = await Promise.all([bridge.listMods(inst.id), bridge.installedProjects(inst.id)]);
  if (inst.id !== state.selected) return;
  mods.installed = list;
  mods.installedProjects = new Set(projects);
  $("#mods-count").textContent = list.length ? String(list.length) : "";
}

async function loadMods() {
  const inst = current();
  if (!inst) return;
  if (!mods.loaded) {
    mods.loaded = true;
    // Vanilla instances can't run mods: go straight to the explanation.
    if (inst.loader === "vanilla") mods.view = "installed";
    await refreshInstalled().catch((e) => (mods.error = errText(e)));
    if (mods.view === "browse") await runSearch(true);
  }
  renderMods();
}

async function runSearch(fresh: boolean) {
  const inst = current();
  if (!inst || inst.loader === "vanilla") return;
  const seq = ++mods.searchSeq;
  mods.searching = true;
  mods.error = "";
  if (fresh) mods.hits = [];
  renderMods();
  try {
    const res = await bridge.searchMods(inst.id, {
      query: ($("#mod-search") as HTMLInputElement).value.trim(),
      sort: ($("#mod-sort") as HTMLSelectElement).value,
      offset: fresh ? 0 : mods.hits.length,
    });
    if (seq !== mods.searchSeq) return;
    mods.hits = fresh ? res.hits : [...mods.hits, ...res.hits];
    mods.total = res.total_hits;
  } catch (err) {
    if (seq === mods.searchSeq) mods.error = errText(err);
  } finally {
    if (seq === mods.searchSeq) {
      mods.searching = false;
      renderMods();
    }
  }
}

function renderMods() {
  const inst = current();
  if (!inst) return;
  const browse = mods.view === "browse";
  document.querySelectorAll<HTMLButtonElement>("[data-modview]").forEach((b) =>
    b.classList.toggle("active", b.dataset.modview === mods.view),
  );
  const vanilla = inst.loader === "vanilla";
  $("#mod-search").classList.toggle("hidden", !browse || vanilla);
  $("#mod-sort").classList.toggle("hidden", !browse || vanilla);
  $("#mod-updates").classList.toggle("hidden", browse || !mods.installed.some((m) => m.meta));
  $("#mod-folder").classList.toggle("hidden", browse);

  const note = $("#mods-note");
  const list = $("#mod-list");
  list.replaceChildren();
  $("#mod-more").classList.add("hidden");

  if (mods.error) note.textContent = mods.error;
  else if (vanilla) note.textContent = "This is a vanilla instance. Edit it and pick Fabric, Quilt, Forge or NeoForge to use mods.";
  else if (browse) {
    note.textContent = mods.searching && !mods.hits.length
      ? "Searching…"
      : `${compact(mods.total)} mods for ${LOADER_NAMES[inst.loader]} ${inst.mcVersion}`;
  } else {
    note.textContent = mods.installed.length ? "" : "No mods installed yet. Use Browse Modrinth to add some.";
  }

  if (browse && !vanilla) {
    for (const hit of mods.hits) list.append(renderHit(inst, hit));
    const more = $<HTMLButtonElement>("#mod-more");
    more.classList.toggle("hidden", mods.hits.length >= mods.total || mods.hits.length === 0);
    more.disabled = mods.searching;
    more.textContent = mods.searching ? "Loading…" : "Load more";
  } else if (!browse) {
    for (const mod of mods.installed) list.append(renderInstalled(inst, mod));
  }
}

function renderHit(inst: UiInstance, hit: ModHit): HTMLElement {
  const li = el("li", "mod");
  const body = el("div", "mod-body");
  const title = el("div", "mod-title", hit.title);
  title.append(el("span", "by", `by ${hit.author}`));
  body.append(
    title,
    el("div", "mod-desc", hit.description),
    el("div", "mod-sub", `${compact(hit.downloads)} downloads · updated ${new Date(hit.date_modified).toLocaleDateString()}`),
  );
  const btn = el("button", "btn btn-primary btn-small") as HTMLButtonElement;
  const installed = mods.installedProjects.has(hit.project_id);
  const busy = mods.busy.has(hit.project_id);
  btn.textContent = busy ? "Installing…" : installed ? "Installed" : "Install";
  btn.disabled = busy || installed;
  if (installed) btn.className = "btn btn-small btn-installed";
  btn.onclick = async () => {
    mods.busy.add(hit.project_id);
    renderMods();
    try {
      const titles = await bridge.installMod(inst.id, hit.project_id);
      if (titles.length > 1) appendLog(inst.id, `[mods] Installed ${titles[0]} with ${titles.slice(1).join(", ")}`);
      await refreshInstalled();
    } catch (err) {
      mods.error = `Couldn't install ${hit.title}: ${errText(err)}`;
    } finally {
      mods.busy.delete(hit.project_id);
      renderMods();
    }
  };
  const actions = el("div", "mod-actions");
  actions.append(btn);
  li.append(modIcon(hit.icon_url, hit.title), body, actions);
  return li;
}

function renderInstalled(inst: UiInstance, mod: InstalledMod): HTMLElement {
  const li = el("li", mod.enabled ? "mod" : "mod disabled");
  const name = mod.meta?.title ?? mod.filename.replace(/\.jar$/, "");
  const body = el("div", "mod-body");
  const title = el("div", "mod-title", name);
  if (mod.meta?.dependency) title.append(el("span", "tag", "dependency"));
  if (!mod.meta) title.append(el("span", "tag", "manual"));
  const sub = el("div", "mod-sub");
  if (mod.meta) sub.append(el("span", "", mod.meta.versionNumber));
  sub.append(el("span", "", mod.filename));
  body.append(title, sub);

  const actions = el("div", "mod-actions");
  const busy = mods.busy.has(mod.filename);
  const update = mods.updates[mod.filename];
  if (update) {
    const up = el("button", "btn btn-small btn-primary", busy ? "Updating…" : `Update to ${update}`) as HTMLButtonElement;
    up.disabled = busy;
    up.onclick = () => modOp(mod.filename, async () => {
      await bridge.updateMod(inst.id, mod.filename);
      delete mods.updates[mod.filename];
    });
    actions.append(up);
  }

  const sw = el("label", "switch");
  sw.title = mod.enabled ? "Disable" : "Enable";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = mod.enabled;
  box.disabled = busy || !!inst.running;
  box.setAttribute("aria-label", `${name} enabled`);
  box.onchange = () => modOp(mod.filename, () => bridge.setModEnabled(inst.id, mod.filename, box.checked));
  sw.append(box, el("span"));

  const rm = el("button", "btn btn-small btn-ghost danger", "Remove") as HTMLButtonElement;
  rm.disabled = busy || !!inst.running;
  rm.onclick = () => {
    if (!confirm(`Remove ${name} from this instance?`)) return;
    modOp(mod.filename, () => bridge.removeMod(inst.id, mod.filename));
  };
  actions.append(sw, rm);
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
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-modview]").forEach((b) => {
  b.onclick = async () => {
    mods.view = b.dataset.modview as "installed" | "browse";
    mods.error = "";
    renderMods();
    if (mods.view === "browse" && mods.hits.length === 0) await runSearch(true);
    if (mods.view === "installed") {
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
$("#mod-more").onclick = () => runSearch(false);
$("#mod-folder").onclick = () => current() && bridge.openFolder(current()!.id, "mods");
$("#mod-updates").onclick = async () => {
  const inst = current();
  if (!inst) return;
  const btn = $<HTMLButtonElement>("#mod-updates");
  btn.disabled = true;
  btn.textContent = "Checking…";
  try {
    mods.updates = await bridge.checkModUpdates(inst.id);
    const n = Object.keys(mods.updates).length;
    mods.error = "";
    renderMods();
    $("#mods-note").textContent = n ? `${n} update${n > 1 ? "s" : ""} available.` : "All mods from Modrinth are up to date.";
  } catch (err) {
    mods.error = errText(err);
    renderMods();
  } finally {
    btn.disabled = false;
    btn.textContent = "Check for updates";
  }
};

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
  nickHint.textContent = "Saved";
  nickHint.classList.remove("error");
  setTimeout(() => {
    if (nickHint.textContent === "Saved") nickHint.textContent = "";
  }, 1500);
}

nickInput.addEventListener("input", () => {
  const name = nickInput.value.trim();
  const ok = NICK_RE.test(name);
  nickInput.classList.toggle("invalid", !ok);
  nickHint.classList.toggle("error", !ok);
  nickHint.textContent = ok ? "" : "3–16 letters, numbers or _";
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
  pill.textContent = ms ? "Microsoft ▾" : "Offline ▾";
  pill.classList.toggle("ms", !!ms);
  $("#profile-label").textContent = ms ? "Signed in" : "Nickname";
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
    const rm = el("button", "btn btn-small btn-ghost danger", "Remove") as HTMLButtonElement;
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
      accountRow(a.uuid, a.name, "Microsoft account · online play", a.skinUrl, async () => {
        if (!confirm(`Sign out ${a.name} and remove it from this launcher?`)) return;
        await bridge.removeAccount(a.uuid);
        accounts = await bridge.listAccounts();
        state.settings = await bridge.getSettings();
        renderAccounts();
        renderProfile();
      }),
    ),
    accountRow("offline", state.settings?.username ?? "Player", "Offline · single-player only"),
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
  signin.title = canSignIn ? "" : "Microsoft sign-in isn't available yet";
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
      $("#update-text").textContent = `Liquid Launcher v${e.version} is ready to install. You have v${e.current}.`;
      $("#update-notes").textContent = e.notes ?? "";
      $("#update-notes").classList.toggle("hidden", !e.notes);
      $("#update-install").textContent = "Install now";
      updState({ busy: false, progress: null });
      if (!updDialog.open) updDialog.showModal();
      break;
    case "progress":
      updState({ status: `Downloading… ${e.percent}%`, progress: e.percent, busy: true });
      break;
    case "downloaded":
      updState({ status: "Installing and restarting…", progress: 100, busy: true });
      break;
    case "error":
      $("#update-install").textContent = "Try again";
      updState({ status: `Update failed: ${e.message}`, progress: null, busy: false, error: true });
      break;
  }
});

$("#update-install").onclick = async () => {
  updState({ status: "Starting download…", progress: 0, busy: true });
  try {
    await bridge.installUpdate();
  } catch (err) {
    updState({ status: `Update failed: ${errText(err)}`, progress: null, busy: false, error: true });
  }
};
$("#update-later").onclick = () => updDialog.close();
// Esc means "Not now", except while the update is downloading.
updDialog.addEventListener("cancel", (e) => {
  if (updBusy) e.preventDefault();
});

(async () => {
  state.settings = await bridge.getSettings();
  accounts = await bridge.listAccounts().catch(() => []);
  showNickname();
  await refresh();
})();
