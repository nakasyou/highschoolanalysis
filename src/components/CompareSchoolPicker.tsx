import { Content, Portal, Root, Trigger } from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { type SchoolSearchOption, SchoolSearchPanel } from "./SchoolSearchPanel";

export type CompareSchoolOption = SchoolSearchOption;

interface CompareSchoolPickerProps {
  initialSchools: ReadonlyArray<CompareSchoolOption>;
  selectedCodes: ReadonlyArray<string>;
  onSelect: (schoolCode: string) => void;
  disabled?: boolean;
  defaultOpen?: boolean;
}

export function CompareSchoolPicker({
  initialSchools,
  selectedCodes,
  onSelect,
  disabled,
  defaultOpen = false,
}: CompareSchoolPickerProps) {
  const [open, setOpen] = useState(defaultOpen);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Root open={open} onOpenChange={setOpen}>
      <Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label="比較する学校を追加"
          className="ui-select-trigger"
          data-placeholder=""
        >
          <span>学校を追加...</span>
          <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </Trigger>
      <Portal>
        <Content
          className="compare-picker-content"
          align="end"
          sideOffset={4}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <SchoolSearchPanel
            open={open}
            variant="popover"
            limit={30}
            analyzedOnly
            keepFocusOnSelect
            initialSchools={initialSchools}
            excludeCodes={selectedCodes}
            inputRef={inputRef}
            inputAriaLabel="追加する学校を検索"
            listAriaLabel="追加可能な学校"
            onSelect={(school) => {
              onSelect(school.schoolCode);
            }}
          />
        </Content>
      </Portal>
    </Root>
  );
}
