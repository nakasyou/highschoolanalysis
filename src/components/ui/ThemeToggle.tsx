import { Moon, Sun } from "lucide-react";
import { setDocumentTheme, useTheme } from "../../lib/theme";
import { Button } from "./Button";

export function ThemeToggle() {
  const theme = useTheme();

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
