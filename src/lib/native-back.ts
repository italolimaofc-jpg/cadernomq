/** Latest mounted overlay handles Android Back first. */
const handlers: (() => void)[] = [];
export function registerNativeBack(handler: () => void): () => void {
  handlers.push(handler);
  return () => {
    const index = handlers.lastIndexOf(handler);
    if (index >= 0) handlers.splice(index, 1);
  };
}
export function handleNativeBack(): boolean {
  const handler = handlers.at(-1);
  if (!handler) return false;
  handler();
  return true;
}