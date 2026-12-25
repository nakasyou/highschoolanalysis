import { Indicator, Root } from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";

export interface CheckboxProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}

export function Checkbox({ checked, onCheckedChange, ariaLabel, disabled }: CheckboxProps) {
  return (
    <Root
      className="ui-checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onCheckedChange={(next) => onCheckedChange(next === true)}
    >
      <Indicator>
        <Check size={12} strokeWidth={2.6} aria-hidden="true" />
      </Indicator>
    </Root>
  );
}
