// "Already installed" window, shown when the setup is run again for the same version.
// Wrapped in a function so its names don't clash with renderer.ts (both are plain scripts).
(() => {
  const api = (window as unknown as { api: { installedChoice(c: "run" | "close"): Promise<void> } }).api;
  const params = new URLSearchParams(location.search);
  if (params.has("acrylic")) document.documentElement.classList.add("acrylic");
  const version = params.get("version");
  setLanguage(resolveLanguage(params.get("lang") ?? "system", params.get("locale") ?? undefined));
  (document.getElementById("prompt-text") as HTMLElement).textContent = t("installed.text", { v: version ? `v${version}` : "" });

  const run = document.getElementById("prompt-run") as HTMLButtonElement;
  const close = document.getElementById("prompt-close") as HTMLButtonElement;
  run.onclick = () => api.installedChoice("run");
  close.onclick = () => api.installedChoice("close");
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") api.installedChoice("close");
  });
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
  let holdBtn: HTMLElement | null = null;
  let holdTimer: number | undefined;
  const holdEnd = () => {
    clearTimeout(holdTimer);
    holdBtn?.classList.remove("held");
    holdBtn = null;
  };
  document.addEventListener("pointerdown", (e) => {
    const btn = (e.target as Element | null)?.closest?.(".btn") as HTMLElement | null;
    if (!btn) return;
    holdEnd();
    holdBtn = btn;
    holdTimer = window.setTimeout(() => btn.classList.add("held"), 180);
  });
  document.addEventListener("pointerup", holdEnd);
  document.addEventListener("pointercancel", holdEnd);
  run.focus();
})();
