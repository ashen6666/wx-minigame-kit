(function () {
  var G = document.gameContext;
  var bot = G.__fkszwBot;
  if (!bot || typeof bot.snapshot !== "function") {
    return JSON.stringify({ ok: false, err: "bot not installed" });
  }
  return JSON.stringify(bot.snapshot());
})();
