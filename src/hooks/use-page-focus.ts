import { useRef, useEffect } from "react";
export function usePageFocus(path: string) {
  const previous = useRef(path);
  useEffect(() => {
    if (previous.current === path) return;
    previous.current = path;
    const frame = requestAnimationFrame(() => {
      const main = document.getElementById("conteudo");
      if (!main || document.querySelector('[role="dialog"]')) return;
      const heading = main.querySelector("h1") ?? main;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [path]);
}
