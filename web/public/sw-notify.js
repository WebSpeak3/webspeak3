// Imported by the generated service worker: clicking a notification brings
// the WebSpeak3 tab back instead of doing nothing.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) =>
      list.length ? list[0].focus() : self.clients.openWindow(self.registration.scope)
    )
  );
});
