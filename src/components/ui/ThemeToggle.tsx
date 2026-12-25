import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "./Button";

type Theme = "light" | "dark";

const listeners = new Set<() => void>();

function subscribe(callback: () => void) {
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

function setDocumentTheme(next: Theme) {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("hsa-theme", next);
  } catch {
    // ignore storage errors
  }
  for (const listener of listeners) {
    listener();
  }
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function toggle() {
    setDocumentTheme(theme === "dark" ? "light" : "dark");
  }

  return (
    <Button
      variant="ghost"
      iconOnly
      onClick={toggle}
      aria-label={theme === "dark" ? "ライトテーマに切替" : "ダークテーマに切替"}
      title={theme === "dark" ? "ライトテーマ" : "ダークテーマ"}
    >
      {theme === "dark" ? (
        <Sun size={16} strokeWidth={1.8} aria-hidden="true" />
      ) : (
        <Moon size={16} strokeWidth={1.8} aria-hidden="true" />
      )}
    </Button>
  );
}
