import * as Dialog from "@radix-ui/react-dialog";
import { Link, useRouter } from "@void/react";
import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";

interface SchoolHit {
  schoolCode: string;
  name: string;
  prefectureName: string;
}

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SearchDialog({ open, onOpenChange }: SearchDialogProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<SchoolHit>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ limit: "8" });
        if (query.trim()) {
          params.set("q", query.trim());
        }
        const res = await fetch(`/api/schools/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as { schools?: Array<SchoolHit> };
        setResults(data.schools ?? []);
      } catch {
        // ignore abort/network errors
      } finally {
        setLoading(false);
      }
    }, 100);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    onOpenChange(false);
    if (trimmed) {
      void router.visit({ pathname: "/", query: { q: trimmed } });
    } else {
      void router.visit({ pathname: "/" });
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="search-dialog-overlay" />
        <Dialog.Content className="search-dialog-content" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Search schools</Dialog.Title>
          <form onSubmit={handleSubmit} className="search-dialog-form">
            <Search size={16} strokeWidth={1.9} className="search-dialog-icon" aria-hidden="true" />
            <input
              type="search"
              className="search-dialog-input"
              placeholder="Search schools by name, prefecture, or code..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            <Dialog.Close asChild>
              <button type="button" className="search-dialog-close" aria-label="Close search">
                <X size={15} strokeWidth={1.9} />
              </button>
            </Dialog.Close>
          </form>

          <div className="search-dialog-list">
            {loading && results.length === 0 ? (
              <div className="search-dialog-empty">Searching...</div>
            ) : results.length === 0 ? (
              <div className="search-dialog-empty">No matching schools found.</div>
            ) : (
              results.map((school) => (
                <Link
                  key={school.schoolCode}
                  href={`/schools/${school.schoolCode}`}
                  className="search-dialog-item"
                  onClick={() => onOpenChange(false)}
                  prefetch
                >
                  <span className="search-dialog-item-name">{school.name}</span>
                  <span className="search-dialog-item-meta">{school.prefectureName}</span>
                </Link>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
