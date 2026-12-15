const STORAGE_KEY = "menaheriya-demo-state-v1";
const errorListeners = new Set<() => void>();
let lastStorageError: string | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readDemoState(): unknown | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;

  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || parsed.version !== 1 || !("state" in parsed)) {
    throw new Error("Saved demo data has an unsupported format.");
  }
  return parsed.state;
}

export function writeDemoState(state: unknown): void {
  const serialized = JSON.stringify({ version: 1, state });
  if (window.localStorage.getItem(STORAGE_KEY) === serialized) return;
  window.localStorage.setItem(STORAGE_KEY, serialized);
}

export function reportDemoStorageError(error: string | null) {
  if (lastStorageError === error) return;
  lastStorageError = error;
  errorListeners.forEach((listener) => listener());
}

export function subscribeToDemoStorageError(listener: () => void) {
  errorListeners.add(listener);
  return () => errorListeners.delete(listener);
}

export function getDemoStorageErrorSnapshot() {
  return lastStorageError;
}

export function getDemoStorageErrorServerSnapshot() {
  return null;
}

export function subscribeToDemoState(listener: (state: unknown | null) => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    if (event.newValue === null) {
      listener(null);
      return;
    }

    try {
      const parsed: unknown = JSON.parse(event.newValue);
      if (!isRecord(parsed) || parsed.version !== 1 || !("state" in parsed)) {
        throw new Error("Saved demo data has an unsupported format.");
      }
      listener(parsed.state);
    } catch (error) {
      console.error("Could not read updated demo data from another tab.", error);
      reportDemoStorageError("Could not read updated demo data from another tab.");
    }
  };

  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
