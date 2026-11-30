import * as Select from "@radix-ui/react-select";

export type Choice = { value: string; label: string };
const EMPTY_VALUE = "__frequency_empty__";

export function ChoiceSelect({
  id,
  value,
  onValueChange,
  options,
  label,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: Choice[];
  label: string;
}) {
  return (
    <Select.Root
      value={value === "" ? EMPTY_VALUE : value}
      onValueChange={(next) => onValueChange(next === EMPTY_VALUE ? "" : next)}
    >
      <Select.Trigger className="choice-trigger" id={id} aria-label={label}>
        <Select.Value />
        <Select.Icon className="choice-chevron" aria-hidden="true">
          ▾
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="choice-content"
          position="popper"
          sideOffset={6}
        >
          <Select.Viewport className="choice-viewport">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value === "" ? EMPTY_VALUE : option.value}
                className="choice-item"
              >
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator className="choice-indicator">
                  ✓
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
