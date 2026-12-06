import { CheckIcon, ChevronsUpDownIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { formatTimeZoneName } from '@/lib/format';
import { listTimeZones } from '@/lib/time-zones';
import { cn } from '@/lib/utils';

interface TimeZoneComboboxProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  invalid?: boolean;
  describedBy?: string;
  ref?: React.Ref<HTMLButtonElement>;
}

export function TimeZoneCombobox({
  id,
  value,
  onChange,
  onBlur,
  invalid,
  describedBy,
  ref,
}: TimeZoneComboboxProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const zones = useMemo(
    () =>
      open
        ? listTimeZones().map((zone) => ({
            zone,
            name: formatTimeZoneName(zone),
          }))
        : [],
    [open],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={ref}
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onBlur={onBlur}
          className="w-full justify-between font-normal"
        >
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate">
              {value ? formatTimeZoneName(value) : 'Escolha um fuso…'}
            </span>
            {value && (
              <span
                translate="no"
                className="truncate font-mono text-xs text-muted-foreground"
              >
                {value}
              </span>
            )}
          </span>
          <ChevronsUpDownIcon className="opacity-60" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        id={listId}
        className="w-(--radix-popover-trigger-width) min-w-72 overscroll-contain p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder="Buscar fuso, ex.: São Paulo…" />
          <CommandList>
            <CommandEmpty>Nenhum fuso encontrado.</CommandEmpty>
            <CommandGroup>
              {zones.map(({ zone, name }) => (
                <CommandItem
                  key={zone}
                  value={zone}
                  // ~400 fusos: o navegador só pinta os itens visíveis.
                  className="[contain-intrinsic-size:auto_3rem] [content-visibility:auto]"
                  keywords={[name, zone.replaceAll('_', ' ')]}
                  onSelect={() => {
                    onChange(zone);
                    setOpen(false);
                  }}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={cn(zone === value ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{name}</span>
                    <span
                      translate="no"
                      className="truncate font-mono text-xs text-muted-foreground"
                    >
                      {zone}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
