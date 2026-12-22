// ==WebSpeak3Plugin==
// @name        Würfel / Dice
// @version     1.0
// @author      Möpchi
// @description Write !roll in any chat and get a dice roll, e.g. "!roll", "!roll 2d6" or "!roll d20+3".
// @permissions chat.read, chat.send
// ==/WebSpeak3Plugin==

// Only your own !roll: if everyone in the channel has the plugin, one roll
// should still get exactly one answer.
ws3.on("chat", ({ target, clientId, from, message, self }) => {
  if (!self) return;
  const m = /^!roll(?:\s+(\d{0,2})d(\d{1,3})([+-]\d{1,3})?)?\s*$/i.exec(message.trim());
  if (!m) return;
  const count = Math.min(Number(m[1] || 1), 20);
  const sides = Number(m[2] || 6);
  const bonus = Number(m[3] || 0);
  if (count < 1 || sides < 2) return;
  const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
  const total = rolls.reduce((a, b) => a + b, 0) + bonus;
  const detail = count > 1 || bonus ? ` (${rolls.join(" + ")}${bonus ? (bonus > 0 ? ` + ${bonus}` : ` - ${-bonus}`) : ""})` : "";
  ws3.sendChat(target === "private" ? clientId : target, `🎲 ${from}: [b]${total}[/b]${detail}`);
});
