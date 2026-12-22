import { useState } from "react";
import { useT } from "./i18n";

// "What's new" toast: one short, translated line per client feature, shown
// once. The client deploys on every push, independent of gateway releases,
// so this follows the client's own features rather than release notes.
// Add new entries at the end; the text lives in the locales as whatsNew.<id>.
const ENTRIES = ["desktopNotify", "plugins"];
const SEEN_KEY = "webspeak3:whats-new-seen";

function unseen(): string[] {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (raw === null) {
      // First visit ever: nothing is "new" yet. Anyone who used the client
      // before this existed has other webspeak3 keys and sees the entries.
      const returning = Object.keys(localStorage).some((k) => k.startsWith("webspeak3"));
      if (!returning) {
        localStorage.setItem(SEEN_KEY, JSON.stringify(ENTRIES));
        return [];
      }
    }
    const seen: string[] = JSON.parse(raw ?? "[]");
    return ENTRIES.filter((id) => !seen.includes(id));
  } catch {
    return [];
  }
}

export function WhatsNew() {
  const t = useT();
  const [items, setItems] = useState(unseen);
  if (!items.length) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(ENTRIES));
    } catch {
      /* private mode: shows again next visit */
    }
    setItems([]);
  };
  return (
    <div className="ts-update-toast ts-whats-new" role="status">
      <span>
        <strong>{t("whatsNew.title")}</strong> {items.map((id) => t(`whatsNew.${id}`)).join(" · ")}
      </span>
      <button type="button" className="ts-update-toast-dismiss" onClick={dismiss} aria-label={t("whatsNew.dismiss")}>
        ✕
      </button>
    </div>
  );
}
