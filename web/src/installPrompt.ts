import { useSyncExternalStore } from "react";

// Chromium fires beforeinstallprompt once, early; keep it for the
// "Install app" button in Options -> Application. Safari/Firefox never fire
// it, so the button simply stays hidden there.
type InstallEvent = Event & { prompt: () => Promise<void> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
  emit();
});
window.addEventListener("appinstalled", () => {
  deferred = null;
  emit();
});

export function useInstallPrompt(): (() => void) | null {
  const event = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => deferred
  );
  if (!event) return null;
  return () => {
    deferred = null;
    emit();
    void event.prompt();
  };
}
