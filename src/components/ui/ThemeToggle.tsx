import { Moon, Sun } from "lucide-react";
import { setDocumentTheme, useTheme } from "../../lib/theme";

export function ThemeToggle() {
  const theme = useTheme();

  function toggle() {
    setDocumentTheme(theme === "dark" ? "light" : "dark");
  }

  return (
    <button
      type="button"
      className="header-icon-btn"
      onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={theme === "dark" ? "Light mode" : "Dark mode"}
    >
      {theme === "dark" ? (
        <Sun size={16} strokeWidth={1.9} aria-hidden="true" />
      ) : (
        <Moon size={16} strokeWidth={1.9} aria-hidden="true" />
      )}
    </button>
  );
}
