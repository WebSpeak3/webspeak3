// ==WebSpeak3Plugin==
// @name        Notizzettel / Notes
// @version     1.1
// @author      Möpchi
// @description A small notepad window, one note per server, opened with the 📝 button in the toolbar. Saved in your browser only.
// @permissions panel
// ==/WebSpeak3Plugin==

const keyFor = (server) => `note:${server || "-"}`;
let server = ws3.self.server;

function render() {
  const text = ws3.storage.get(keyFor(server)) || "";
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  ws3.panel(`
    <div style="font-size:12px;opacity:.7;margin-bottom:6px">${(server || "Kein Server / no server").replace(/</g, "&lt;")}</div>
    <textarea name="note" rows="14" placeholder="Notizen… / Notes…">${escaped}</textarea>
  `);
}

ws3.on("panel", ({ type, name, value }) => {
  if (type === "input" && name === "note") ws3.storage.set(keyFor(server), value);
});

ws3.on("self", (self) => {
  if (self.server === server) return;
  server = self.server;
  ws3.button({ icon: "📝", title: "Notizen / Notes" });
ws3.on("button", () => ws3.showPanel());

render();
});

ws3.button({ icon: "📝", title: "Notizen / Notes" });
ws3.on("button", () => ws3.showPanel());

render();
