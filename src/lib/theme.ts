import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

const listeners = new Set<() => void>();
let observerInstalled = false;

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function ensureObserver() {
  if (observerInstalled || typeof document === "undefined") {
    return;
  }
  observerInstalled = true;
  const observer = new MutationObserver(() => {
    notify();
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
}

function subscribe(callback: () => void) {
  ensureObserver();
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): Theme {
  if (typeof document === "undefined") {
    return "light";
  }
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function getServerSnapshot(): Theme {
  return "light";
}

export function setDocumentTheme(next: Theme) {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("hsa-theme", next);
  } catch {
    // ignore storage errors
  }
  notify();
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
