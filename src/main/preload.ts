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
  launch: (id: string) => ipcRenderer.invoke("game:launch", id),
  kill: (id: string) => ipcRenderer.invoke("game:kill", id),
  searchMods: (id: string, params: unknown) => ipcRenderer.invoke("mods:search", id, params),
  listMods: (id: string) => ipcRenderer.invoke("mods:list", id),
  installedProjects: (id: string) => ipcRenderer.invoke("mods:installedProjects", id),
  installMod: (id: string, projectId: string) => ipcRenderer.invoke("mods:install", id, projectId),
  setModEnabled: (id: string, file: string, on: boolean) => ipcRenderer.invoke("mods:setEnabled", id, file, on),
  removeMod: (id: string, file: string) => ipcRenderer.invoke("mods:remove", id, file),
  checkModUpdates: (id: string) => ipcRenderer.invoke("mods:checkUpdates", id),
  updateMod: (id: string, file: string) => ipcRenderer.invoke("mods:update", id, file),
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
