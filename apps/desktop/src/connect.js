// The page for when her address doesn't answer.
const bridge = /** @type {any} */ (window).alitaDesktop;
const input = /** @type {HTMLInputElement} */ (document.getElementById("server"));
void bridge.about().then((/** @type {{ server: string }} */ now) => {
  input.value = now.server;
});
document.querySelector("form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  void bridge.connect(input.value).then((/** @type {string | null} */ wrong) => {
    const place = document.getElementById("wrong");
    if (place) place.textContent = wrong;
  });
});
