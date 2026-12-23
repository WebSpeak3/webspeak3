# WebSpeak3 plugins

A plugin is a single `.js` file. Install one from **Options → Addons → Plugin Store**, or load your own file with **Load from file** while you work on it.

## Header

Every plugin starts with this block:

```js
// ==WebSpeak3Plugin==
// @name        My plugin
// @version     1.0
// @author      Your name
// @description One sentence about what it does.
// @permissions chat.read, chat.send
// ==/WebSpeak3Plugin==
```

`@name` is required. `@permissions` lists what the plugin may do. Users see the list before they install, so only ask for what you use.

| Permission  | Allows |
|-------------|--------|
| `chat.read` | receive `chat` and `poke` events |
| `chat.send` | `ws3.sendChat()` (max. 5 messages per 10 s, 1024 characters each) |
| `notify`    | `ws3.notify()`: a small notice, or a system notification while the tab is in the background |
| `panel`     | `ws3.panel()`: a small window of its own, plus a toolbar button with `ws3.button()` |

## Where it runs

The plugin runs in a Web Worker inside a sandboxed iframe. It has no network access (`fetch`, WebSocket and `importScripts` are blocked), no access to the page, the user's identities or their storage, and no DOM. Everything goes through the `ws3` object. Events and `sendChat` always refer to the server tab that is currently active.

## API

```js
ws3.self              // { nickname, server }, empty while not connected
ws3.permissions       // what the user granted

ws3.on("chat", (e) => {})
// e = { target: "channel" | "server" | "private", from, message, self, clientId?, partner? }
// clientId/partner only for private messages. self = sent by the user.
// Messages are raw BBCode as TeamSpeak sends them.

ws3.on("poke", (e) => {})   // e = { from, message }
ws3.on("self", (self) => {}) // connected, disconnected, renamed or switched server

ws3.sendChat("channel" | "server" | clientId, "text")
ws3.notify("text")

ws3.storage.get(key)        // saved per plugin in the browser, max. 100 KB in total
ws3.storage.set(key, value) // value must be JSON-serialisable
```

### Panel

`ws3.panel(html)` shows a window and replaces its content. The HTML is sanitised: no scripts, links or external images (`data:` images are fine), basic tags and `style` attributes only. Interaction comes back as `panel` events:

```js
ws3.panel(`<button data-action="hello" data-value="1">Hi</button> <input name="nick">`);
ws3.on("panel", ({ type, name, value }) => {
  // click on [data-action]:  { type: "click", name: "hello", value: "1" }
  // typing into [name]:      { type: "input" | "change", name: "nick", value }
});
```

Users open the window from the plugin's entry in Options → Addons, or the plugin opens it itself:

```js
ws3.showPanel()       // toggle; showPanel(true) / showPanel(false) to open or close
ws3.button({ icon: "📝", title: "Notes" }) // a button in the main toolbar, null removes it
ws3.on("button", () => ws3.showPanel())
```

Both need the `panel` permission. One button per plugin; the icon is an emoji (max. 2 characters).

## Good manners

- If everyone in a channel might run your plugin, react to `self` messages only. Otherwise one `!command` gets an answer from every user who has it.
- Don't ask for `chat.read` unless you need it. A plugin that reads chat gets a closer look in review.

## Examples

[`plugins/dice.js`](../plugins/dice.js) answers `!roll 2d6`, and [`plugins/notes.js`](../plugins/notes.js) is a notepad window with one note per server.

## Submitting

Upload the file under **Plugin Store → Submit a plugin**. Each plugin is reviewed before it goes live. To publish an update, raise `@version` and submit again.
