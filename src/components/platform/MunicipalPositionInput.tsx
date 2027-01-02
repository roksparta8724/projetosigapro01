import { useId, useRef, useState } from "react";
import { PencilLine, ListFilter } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { municipalPositionTitles } from "@/lib/municipalPositionTitles";

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options?: readonly string[];
  disabled?: boolean;
  className?: string;
  required?: boolean;
  minLength?: number;
};

/** Suggestions are optional: the exact local title is always stored as text. */
export function MunicipalPositionInput({ id, value, onChange, options = municipalPositionTitles, disabled, className, required = true, minLength = 2 }: Props) {
  const generated = useId();
  const inputId = id || generated;
  const inputRef = useRef<HTMLInputElement>(null);
  const [freeEntry, setFreeEntry] = useState(false);

  return <div className="min-w-0 space-y-2">
    <Input
      ref={inputRef}
      id={inputId}
      value={value}
      onChange={event => onChange(event.target.value)}
      list={freeEntry ? undefined : inputId + "-options"}
      aria-describedby={inputId + "-description"}
      placeholder={freeEntry ? "Digite a nomenclatura oficial do cargo ou função" : "Ex.: Assessor Governamental"}
      required={required}
      minLength={minLength}
      maxLength={120}
      disabled={disabled}
      className={className}
    />
    <datalist id={inputId + "-options"}>{options.map(option => <option key={option} value={option} />)}</datalist>
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <p id={inputId + "-description"} className="min-w-0 flex-1 basis-52 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {freeEntry ? "Digite o cargo completo, conforme a nomenclatura da Prefeitura." : "Escolha uma sugestão ou digite livremente a nomenclatura do município."}
      </p>
      <Button type="button" variant="outline" size="sm" disabled={disabled}
        className="h-auto min-h-9 whitespace-normal text-left text-xs"
        onClick={() => { setFreeEntry(previous => !previous); inputRef.current?.focus(); }}>
        {freeEntry ? <ListFilter className="mr-1.5 h-3.5 w-3.5 shrink-0" /> : <PencilLine className="mr-1.5 h-3.5 w-3.5 shrink-0" />}
        {freeEntry ? "Ver sugestões" : "Escrever outro cargo ou função"}
      </Button>
    </div>
  </div>;
}
