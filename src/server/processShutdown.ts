type ShutdownHandler = () => void;

const HANDLERS_KEY = "__mixchatShutdownHandlers";
const INSTALLED_KEY = "__mixchatShutdownHandlersInstalled";

type ShutdownGlobal = typeof globalThis & {
  __mixchatShutdownHandlers?: Set<ShutdownHandler>;
  __mixchatShutdownHandlersInstalled?: boolean;
};

/**
 * Registers a process shutdown handler once per process, even when Astro HMR
 * reloads a route module. Every registered handler runs on SIGTERM/SIGINT.
 */
export function onProcessShutdown(handler: ShutdownHandler): void {
  const scope = globalThis as ShutdownGlobal;
  const handlers = (scope[HANDLERS_KEY] ??= new Set<ShutdownHandler>());
  handlers.add(handler);

  if (scope[INSTALLED_KEY]) return;
  scope[INSTALLED_KEY] = true;

  const run = () => {
    for (const fn of handlers) {
      try {
        fn();
      } catch {}
    }
  };

  process.on("SIGTERM", run);
  process.on("SIGINT", run);
}
