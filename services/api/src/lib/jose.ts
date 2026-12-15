let josePromise: Promise<typeof import('jose')> | null = null;

export function loadJose(): Promise<typeof import('jose')> {
  if (!josePromise) {
    josePromise = (Function('return import("jose")') as () => Promise<typeof import('jose')>)();
  }
  return josePromise;
}
