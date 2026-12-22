// Pokes and messages while the tab is in the background: a "(n)" counter in
// the tab title and/or a system notification, both switchable in
// Options -> Chat. Through the service worker where there is one, since
// Android Chrome refuses `new Notification()`.

const baseTitle = document.title;
let unseen = 0;

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  unseen = 0;
  document.title = baseTitle;
});

export const desktopNotifySupported = typeof Notification !== "undefined";

/** Strips BBCode tags so the notification shows plain text. */
const plain = (s: string) => s.replace(/\[\/?[a-z*]+(=[^\]]*)?\]/gi, "").trim();

export async function desktopNotify(
  settings: { desktopNotify: boolean; titleCounter: boolean },
  title: string,
  body: string
): Promise<void> {
  if (!document.hidden) return;
  if (settings.titleCounter) document.title = `(${++unseen}) ${baseTitle}`;
  if (!settings.desktopNotify || !desktopNotifySupported || Notification.permission !== "granted") return;
  const options: NotificationOptions = { body: plain(body).slice(0, 200), icon: `${import.meta.env.BASE_URL}favicon-192.png` };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) return void (await registration.showNotification(title, options));
  } catch {
    /* fall through to the page notification */
  }
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* not allowed here, the title counter still works */
  }
}
