import { contextBridge, ipcRenderer } from "electron";

function on(channel: string, cb: (payload: any) => void) {
  const listener = (_e: unknown, payload: any) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("api", {
  listVersions: (includeSnapshots: boolean) => ipcRenderer.invoke("versions:list", includeSnapshots),
  listLoaderVersions: (loader: string, mc: string) => ipcRenderer.invoke("loaders:versions", loader, mc),
  listInstances: () => ipcRenderer.invoke("instances:list"),
  createInstance: (input: unknown) => ipcRenderer.invoke("instances:create", input),
  updateInstance: (id: string, patch: unknown) => ipcRenderer.invoke("instances:update", id, patch),
  deleteInstance: (id: string) => ipcRenderer.invoke("instances:delete", id),
  openFolder: (id: string, sub?: string) => ipcRenderer.invoke("instances:openFolder", id, sub),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (patch: unknown) => ipcRenderer.invoke("settings:set", patch),
  launch: (id: string, serverId?: string) => ipcRenderer.invoke("game:launch", id, serverId),
  listServers: () => ipcRenderer.invoke("servers:list"),
  saveServer: (server: unknown) => ipcRenderer.invoke("servers:save", server),
  removeServer: (id: string) => ipcRenderer.invoke("servers:remove", id),
  pingServer: (address: string) => ipcRenderer.invoke("servers:ping", address),
  discordAvailable: () => ipcRenderer.invoke("discord:available"),
  kill: (id: string) => ipcRenderer.invoke("game:kill", id),
  searchContent: (id: string, type: string, params: unknown) => ipcRenderer.invoke("content:search", id, type, params),
  listContent: (id: string, type: string) => ipcRenderer.invoke("content:list", id, type),
  installedProjects: (id: string, type: string) => ipcRenderer.invoke("content:installedProjects", id, type),
  installContent: (id: string, type: string, projectId: string) => ipcRenderer.invoke("content:install", id, type, projectId),
  setContentEnabled: (id: string, type: string, file: string, on: boolean) => ipcRenderer.invoke("content:setEnabled", id, type, file, on),
  removeContent: (id: string, type: string, file: string) => ipcRenderer.invoke("content:remove", id, type, file),
  checkContentUpdates: (id: string, type: string) => ipcRenderer.invoke("content:checkUpdates", id, type),
  updateContent: (id: string, type: string, file: string) => ipcRenderer.invoke("content:update", id, type, file),
  shaderLoader: (id: string) => ipcRenderer.invoke("content:shaderLoader", id),
  searchModpacks: (params: unknown) => ipcRenderer.invoke("modpacks:search", params),
  installModpack: (projectId: string) => ipcRenderer.invoke("modpacks:install", projectId),
  importModpack: () => ipcRenderer.invoke("modpacks:import"),
  onModpackProgress: (cb: (p: any) => void) => on("modpack:progress", cb),
  msSignInInfo: () => ipcRenderer.invoke("app:msSignIn"),
  appInfo: () => ipcRenderer.invoke("app:info"),
  pickJava: () => ipcRenderer.invoke("app:pickJava"),
  openDataFolder: () => ipcRenderer.invoke("app:openDataFolder"),
  openRepo: () => ipcRenderer.invoke("app:openRepo"),
  checkUpdateNow: () => ipcRenderer.invoke("update:check"),
  listAccounts: () => ipcRenderer.invoke("accounts:list"),
  signIn: () => ipcRenderer.invoke("accounts:signIn"),
  removeAccount: (uuid: string) => ipcRenderer.invoke("accounts:remove", uuid),
  installedChoice: (choice: "run" | "close") => ipcRenderer.invoke("installed:choice", choice),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  onUpdate: (cb: (e: any) => void) => on("update:event", cb),
  onProgress: (cb: (p: any) => void) => on("game:progress", cb),
  onLog: (cb: (p: any) => void) => on("game:log", cb),
  onState: (cb: (p: any) => void) => on("game:state", cb),
});
