// "Already installed" window, shown when the setup is run again for the same version.
// Wrapped in a function so its names don't clash with renderer.ts (both are plain scripts).
(() => {
  const api = (window as unknown as { api: { installedChoice(c: "run" | "close"): Promise<void> } }).api;
  const params = new URLSearchParams(location.search);
  if (params.has("acrylic")) document.documentElement.classList.add("acrylic");
  const version = params.get("version");
  (document.getElementById("prompt-version") as HTMLElement).textContent = version ? `v${version}` : "";

  const run = document.getElementById("prompt-run") as HTMLButtonElement;
  const close = document.getElementById("prompt-close") as HTMLButtonElement;
  run.onclick = () => api.installedChoice("run");
  close.onclick = () => api.installedChoice("close");
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") api.installedChoice("close");
  });
  // Liquid glass: move each button's specular highlight to follow the cursor.
  document.addEventListener("pointermove", (e) => {
    const btn = (e.target as Element | null)?.closest?.(".btn") as HTMLElement | null;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    btn.style.setProperty("--mx", `${e.clientX - r.left}px`);
    btn.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
  run.focus();
})();
