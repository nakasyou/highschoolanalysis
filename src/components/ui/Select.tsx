import {
  Content,
  Icon,
  Item,
  ItemIndicator,
  ItemText,
  Portal,
  Root,
  Trigger,
  Value,
  Viewport,
} from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ReadonlyArray<SelectOption>;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function Select({
  value,
  onValueChange,
  options,
  placeholder = "選択",
  ariaLabel,
  id,
  disabled,
  className = "",
}: SelectProps) {
  return (
    <Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <Trigger id={id} aria-label={ariaLabel} className={`ui-select-trigger ${className}`.trim()}>
        <Value placeholder={placeholder} />
        <Icon asChild>
          <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" />
        </Icon>
      </Trigger>
      <Portal>
        <Content className="ui-select-content" position="popper" sideOffset={4}>
          <Viewport className="ui-select-viewport">
            {options.map((opt) => (
              <Item key={opt.value} value={opt.value} className="ui-select-item">
                <ItemText>{opt.label}</ItemText>
                <ItemIndicator>
                  <Check size={14} strokeWidth={2} aria-hidden="true" />
                </ItemIndicator>
              </Item>
            ))}
          </Viewport>
        </Content>
      </Portal>
    </Root>
  );
}
