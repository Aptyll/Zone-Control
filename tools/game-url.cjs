/**
 * The address of the game on a server. The game is at /play, and the bare address is the landing page, so every tool that
 * opens the game passes the address it was given through this: "http://localhost:5173/" becomes "http://localhost:5173/play".
 */
module.exports = function gameUrl(address = 'http://localhost:5173/') {
  const url = new URL(address);
  if (url.pathname.endsWith('/')) url.pathname += 'play';
  return url.href;
};
