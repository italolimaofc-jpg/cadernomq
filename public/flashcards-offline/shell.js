import { activeOwner } from "./store.js";
import { mountOfflineDecks } from "./viewer.js";

const labels = {
  "/": "Meu Banco",
  "/painel": "Painel",
  "/banco-publico": "Banco Público",
  "/caderno": "Caderno",
  "/area-estudo": "Área de Estudo",
  "/erros": "Revisar erros",
  "/simulado": "Simulado",
  "/comunidade": "Comunidade",
  "/flashcards": "Flashcards",
  "/admins": "Admins",
  "/relatos": "Erros reportados",
  "/adicionar": "Adicionar questão",
};
const main = document.querySelector("#conteudo");
const decks = document.querySelector("#decks");
const reconnect = document.querySelector("#reconnect");
const entry = location.pathname;
const nativePath =
  entry.startsWith("/_caderno_native_offline/") && location.hash
    ? decodeURIComponent(location.hash.slice(1))
    : "/";
const initialPath = entry.startsWith("/_caderno_native_offline/")
  ? nativePath.startsWith("/") && !nativePath.startsWith("//")
    ? nativePath
    : "/"
  : entry.startsWith("/flashcards-offline")
    ? "/flashcards"
    : entry;
if (initialPath !== entry) history.replaceState(null, "", initialPath);

let dispose;
let owner;
function render() {
  const current = location.pathname.replace(/\/$/, "") || "/";
  const area = Object.hasOwn(labels, current)
    ? current
    : current.startsWith("/flashcards/")
      ? "/flashcards"
      : current.startsWith("/caderno/")
        ? "/caderno"
        : "/";
  dispose?.();
  dispose = undefined;
  owner = activeOwner();
  reconnect.href = area;
  document.title = labels[area] + " · Caderno de Questões";
  document.querySelector("#area-title").textContent = labels[area];
  document.querySelector("#network-only").hidden = area === "/flashcards";
  decks.hidden = area !== "/flashcards";
  if (area === "/flashcards") dispose = mountOfflineDecks(decks, owner);
  for (const link of document.querySelectorAll("nav a")) {
    if (!link.classList.contains("offline-brand") && link.getAttribute("href") === area) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}
function checkOwner() {
  if (owner !== activeOwner()) render();
}
document.addEventListener("click", (event) => {
  const link = event.target.closest("nav a");
  if (
    !link ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  history.pushState(null, "", link.getAttribute("href"));
  document.querySelector("details").open = false;
  render();
  main.focus();
});
window.addEventListener("popstate", render);
window.addEventListener("storage", checkOwner);
window.addEventListener("pageshow", checkOwner);
window.addEventListener("online", () => {
  document.querySelector(".offline-status").textContent = "Conexão restabelecida";
  reconnect.textContent = "Voltar ao Caderno online e sincronizar";
  if (!decks.querySelector("[data-studying]")) location.replace(reconnect.href);
});
window.addEventListener("offline", () => {
  document.querySelector(".offline-status").textContent = "Você está offline";
});
render();
