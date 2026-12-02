(function () {
  var G = document.gameContext;
  var bot = G.__fkszwBot;
  if (!bot || typeof bot.stop !== "function") {
    return JSON.stringify({ ok: false, err: "bot not installed" });
  }
  return JSON.stringify(bot.stop());
})();
