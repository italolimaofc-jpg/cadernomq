import { useSyncExternalStore } from "react";
const key = "caderno.exam";
function subscribe(cb: () => void) {
  window.addEventListener(key, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(key, cb);
    window.removeEventListener("storage", cb);
  };
}
let transient: boolean | undefined;
function current() {
  try {
    return transient ?? localStorage.getItem(key) === "1";
  } catch {
    return !!transient;
  }
}
export function setExamMode(value: boolean) {
  try {
    localStorage.setItem(key, value ? "1" : "0");
    transient = undefined;
  } catch {
    transient = value;
  }
  window.dispatchEvent(new Event(key));
}
export function useExamMode() {
  return useSyncExternalStore(subscribe, current, () => false);
}
