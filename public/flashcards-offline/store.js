const DB = "caderno-flashcards-offline";
const OWNER = "caderno.flashcards.offline.active";
let connection;

function open() {
  connection ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      for (const name of ["decks", "reviews"]) {
        const store = req.result.createObjectStore(name, { keyPath: ["owner", "id"] });
        store.createIndex("owner", "owner");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("Feche as outras abas do Caderno e tente novamente."));
  }).catch((error) => { connection = undefined; throw error; });
  return connection;
}

async function run(name, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const req = fn(tx.objectStore(name));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error ?? req.error ?? new Error("O navegador não salvou a alteração."));
    tx.onerror = () => reject(tx.error ?? req.error);
  });
}

export function activeOwner() {
  try { return localStorage.getItem(OWNER); } catch { return null; }
}
export function setActiveOwner(owner) {
  if (owner) localStorage.setItem(OWNER, owner);
  else localStorage.removeItem(OWNER);
}
export const saveDeck = (deck) => run("decks", "readwrite", (s) => s.put(deck));
export const listDecks = (owner) => run("decks", "readonly", (s) => s.index("owner").getAll(owner));
export const removeDeck = (owner, id) => run("decks", "readwrite", (s) => s.delete([owner, id]));
export const saveReview = (review) => run("reviews", "readwrite", (s) => s.add(review));
export const listReviews = async (owner) => (await run("reviews", "readonly", (s) => s.index("owner").getAll(owner)))
  .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
export const removeReview = (owner, id) => run("reviews", "readwrite", (s) => s.delete([owner, id]));
