import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "@void/react";
import { X } from "lucide-react";
import { useEffect } from "react";
import { SchoolSearchPanel } from "./SchoolSearchPanel";

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SearchDialog({ open, onOpenChange }: SearchDialogProps) {
  const router = useRouter();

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

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="search-dialog-overlay" />
        <Dialog.Content className="search-dialog-content" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">学校を検索</Dialog.Title>
          <SchoolSearchPanel
            open={open}
            variant="dialog"
            limit={8}
            autoFocus
            onSelect={(school) => {
              onOpenChange(false);
              void router.visit(`/schools/${school.schoolCode}`);
            }}
            onSubmitQuery={(trimmed) => {
              onOpenChange(false);
              if (trimmed) {
                void router.visit({ pathname: "/", query: { q: trimmed } });
              } else {
                void router.visit({ pathname: "/" });
              }
            }}
            trailingSlot={
              <Dialog.Close asChild>
                <button type="button" className="search-dialog-close" aria-label="検索を閉じる">
                  <X size={15} strokeWidth={1.9} />
                </button>
              </Dialog.Close>
            }
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
