import { DragEvent, useEffect, useRef, useState } from "react";
import { Download, FileImage, FileText, RefreshCcw, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface UploadedFileItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeLabel: string;
  previewUrl?: string;
  file?: File;
  storagePath?: string;
  persistentRef?: string;
  fileSizeBytes?: number;
  fileHash?: string;
}

interface FileDropZoneProps {
  title: string;
  description: string;
  accept?: string;
  multiple?: boolean;
  /** Opt-in to additive document wording without altering legacy upload surfaces. */
  appendMode?: boolean;
  /** Opt-in: replace exactly one file while preserving its siblings. */
  replaceIndividual?: boolean;
  allowPreview?: boolean;
  preparePreviewUrl?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Consultation is not a disabled uploader: keep PDF downloads but hide edit controls. */
  readOnly?: boolean;
  files: UploadedFileItem[];
  onFilesSelected: (files: UploadedFileItem[]) => void | Promise<void>;
  onFilesRemoved?: (files: UploadedFileItem[]) => void | Promise<void>;
  savedLabel?: string;
  /** Stack the copy and picker when the upload is inside a narrow dashboard card. */
  stacked?: boolean;
  /** Dedicated municipal legislation appearance: only affects inverse/dark main themes. */
  appearance?: "default" | "legal";
  /** Long official PDFs stay collapsed until deliberately opened, avoiding giant white sheets. */
  previewInitiallyCollapsed?: boolean;
}

function sizeLabel(size: number) {
  if (size >= 1024 * 1024) {
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (size >= 1024) {
    return `${Math.round(size / 1024)} KB`;
  }
  return `${size} B`;
}

function canPreview(mimeType: string) {
  return mimeType.startsWith("image/") || mimeType === "application/pdf";
}

function buildPdfPreviewUrl(url: string) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  const clean = raw.split("#")[0];
  return `${clean}#page=1&toolbar=0&navpanes=0&scrollbar=0&view=FitH`;
}

export function FileDropZone({
  title,
  description,
  accept,
  multiple = true,
  appendMode = false,
  replaceIndividual = false,
  allowPreview = false,
  preparePreviewUrl = false,
  busy = false,
  disabled = false,
  readOnly = false,
  files,
  onFilesSelected,
  onFilesRemoved,
  savedLabel = "Salvo no rascunho",
  stacked = false,
  appearance = "default",
  previewInitiallyCollapsed = false,
}: FileDropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const replacementIdRef = useRef<string | null>(null);
  const ownedPreviewUrlsRef = useRef<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const interactionLocked = busy || disabled || readOnly;

  useEffect(
    () => () => {
      ownedPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      ownedPreviewUrlsRef.current.clear();
    },
    [],
  );

  const createLocalPreview = (file: File) => {
    if ((!allowPreview && !preparePreviewUrl) || !canPreview(file.type || "")) return undefined;
    const url = URL.createObjectURL(file);
    ownedPreviewUrlsRef.current.add(url);
    return url;
  };

  const processFiles = async (selectedFiles: FileList | null, replaceId: string | null = null) => {
    if (interactionLocked) return;

    const selected = selectedFiles ? Array.from(selectedFiles) : [];
    if (selected.length === 0) {
      return;
    }

    const nextFiles = (replaceId ? selected.slice(0, 1) : selected).map((file) => ({
      id: `upload-${crypto.randomUUID()}`,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      sizeLabel: sizeLabel(file.size),
      previewUrl: createLocalPreview(file),
      file,
      fileSizeBytes: file.size,
    }));

    if (replaceId) {
      if (!files.some(file => file.id === replaceId)) return;
      await onFilesSelected(files.map(file => file.id === replaceId ? nextFiles[0] : file));
    } else {
      await onFilesSelected(multiple ? [...files, ...nextFiles] : nextFiles.slice(0, 1));
    }

    // Permite selecionar novamente o mesmo arquivo e garante que "Substituir"
    // sempre dispare um novo change no navegador.
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const openFilePicker = (replaceId: string | null = null) => {
    if (interactionLocked || !inputRef.current) return;
    replacementIdRef.current = replaceId;
    inputRef.current.multiple = multiple && !replaceId;
    inputRef.current.value = "";
    inputRef.current.click();
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    await processFiles(event.dataTransfer.files);
  };

  const removeFile = (fileId: string) => {
    const next = files.filter((file) => file.id !== fileId);
    if (onFilesRemoved) {
      void onFilesRemoved(next);
      return;
    }
    void onFilesSelected(next);
  };

  return (
    <div className="min-w-0 space-y-4" data-upload-appearance={appearance} data-upload-layout={stacked ? "stacked" : "auto"} data-upload-busy={busy ? "true" : "false"} data-upload-read-only={readOnly ? "true" : "false"}>
      <div
        aria-busy={busy}
        data-upload-zone
        className={cn(
          "min-w-0 overflow-hidden rounded-[24px] border border-dashed p-4 transition-colors duration-150 sm:p-5 lg:p-6",
          dragging
            ? "border-sky-500 bg-sky-50/80 dark:border-sky-300 dark:bg-sky-400/10"
            : "border-slate-300 bg-white dark:border-white/12 dark:bg-white/[0.03]",
        )}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!interactionLocked) setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!interactionLocked) setDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <div className={cn("flex min-w-0 flex-col gap-4", !stacked && "xl:flex-row xl:items-start xl:justify-between")}>
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-semibold leading-6 text-slate-900 dark:text-white sm:text-base">{title}</p>
            <p className="mt-1 max-w-2xl break-words text-sm leading-6 text-slate-500 dark:text-slate-300">{description}</p>
          </div>
          {readOnly ? (
            <span data-upload-consultation="true"
              className="inline-flex min-h-10 max-w-full items-center justify-center rounded-full border border-slate-300 bg-slate-100 px-4 py-2 text-center text-xs font-bold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
              {appearance === "legal" ? "Somente consulta — edição pela Prefeitura" : "Somente consulta"}
            </span>
          ) : (
          <div className={cn("flex w-full flex-col gap-3", !stacked && "sm:flex-row sm:flex-wrap xl:w-auto xl:max-w-[240px] xl:justify-end")}>
            <Button
              type="button"
              variant="outline"
              className={cn("min-h-[44px] w-full max-w-full rounded-full border-slate-200 px-4 py-2.5 text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 dark:border-white/12 dark:bg-white/[0.02] dark:text-slate-100 dark:hover:bg-white/[0.06]", !stacked && "sm:w-auto")}
              onClick={() => openFilePicker()}
              disabled={interactionLocked}
            >
              <UploadCloud className="mr-2 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-200" />
              <span className="whitespace-normal text-center sm:whitespace-nowrap">{appendMode && multiple ? "Adicionar arquivos" : "Selecionar arquivo"}</span>
            </Button>
          </div>
          )}
        </div>

        {!readOnly ? <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={(event) => {
            const selectedFiles = event.currentTarget.files;
            const replaceId = replacementIdRef.current;
            replacementIdRef.current = null;
            void processFiles(selectedFiles, replaceId);
          }}
        /> : null}
      </div>

      {readOnly && files.length === 0 ? (
        <p data-upload-empty-read-only="true"
          className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs font-medium leading-5 text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200">
          Nenhum PDF vinculado a este campo. {appearance === "legal" ? "O administrador da Prefeitura pode cadastrar este documento." : "Solicite o cadastro à equipe responsável."} Esta conta possui acesso de consulta.
        </p>
      ) : null}
      {files.length > 0 ? (
        <div className="grid gap-4">
          {files.map((file) => (
            <div key={file.id} data-upload-file-card="true" className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 p-4 [overflow-wrap:anywhere] dark:border-white/12 dark:bg-white/[0.03]">
              <div className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  {file.mimeType.startsWith("image/") ? (
                    <FileImage className="mt-0.5 h-5 w-5 shrink-0 text-sky-600 dark:text-sky-200" />
                  ) : (
                    <FileText className="mt-0.5 h-5 w-5 shrink-0 text-sky-600 dark:text-sky-200" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="max-w-full break-words text-sm font-medium leading-6 text-slate-900 dark:text-white">{file.fileName}</p>
                    <p className="break-words text-sm text-slate-500 dark:text-slate-300">
                      {file.mimeType} - {file.sizeLabel}
                    </p>
                    <p
                      className={cn(
                        "mt-1 min-h-[18px] text-xs font-medium leading-[18px]",
                        busy
                          ? "text-sky-700 dark:text-sky-200"
                          : file.storagePath
                            ? "text-emerald-700 dark:text-emerald-300"
                            : "text-slate-500 dark:text-slate-400",
                      )}
                    >
                      {busy ? "Salvando arquivo..." : file.storagePath ? savedLabel : "Arquivo selecionado"}
                    </p>
                  </div>
                </div>

                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap xl:max-w-[360px] xl:justify-end">
                  {file.previewUrl ? (
                    <a
                      href={file.previewUrl}
                      download={file.fileName}
                      className="inline-flex min-h-[42px] w-full items-center justify-center rounded-full border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 dark:border-white/12 dark:text-slate-100 dark:hover:bg-white/[0.06] sm:w-auto"
                    >
                      <Download className="mr-2 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-200" />
                      <span className="whitespace-normal text-center sm:whitespace-nowrap">{replaceIndividual ? "Baixar" : "Download"}</span>
                    </a>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[42px] w-full rounded-full text-slate-400 transition-colors duration-150 dark:border-white/12 dark:text-slate-500 sm:w-auto"
                      disabled
                    >
                      <Download className="mr-2 h-4 w-4 shrink-0" />
                      <span className="whitespace-normal text-center sm:whitespace-nowrap">{replaceIndividual ? "Baixar" : "Download"}</span>
                    </Button>
                  )}
                  {!readOnly && (replaceIndividual || !(appendMode && multiple)) ? <Button
                    type="button"
                    variant="outline"
                    className="min-h-[42px] w-full rounded-full text-slate-700 transition-colors duration-150 dark:border-white/12 dark:text-slate-100 dark:hover:bg-white/[0.06] sm:w-auto"
                    onClick={() => openFilePicker(replaceIndividual ? file.id : null)}
                    aria-label={replaceIndividual ? `Substituir ${file.fileName}` : undefined}
                    disabled={interactionLocked}
                  >
                    <RefreshCcw className="mr-2 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-200" />
                    <span className="whitespace-normal text-center sm:whitespace-nowrap">Substituir</span>
                  </Button> : null}
                  {!readOnly ? <Button
                    type="button"
                    variant="outline"
                    className="min-h-[42px] w-full rounded-full text-red-600 transition-colors duration-150 dark:border-white/12 dark:text-red-300 dark:hover:bg-white/[0.06] sm:w-auto"
                    onClick={() => removeFile(file.id)}
                    disabled={interactionLocked}
                  >
                    <Trash2 className="mr-2 h-4 w-4 shrink-0" />
                    <span className="whitespace-normal text-center sm:whitespace-nowrap">Excluir</span>
                  </Button> : null}
                </div>
              </div>

              {allowPreview ? (
                <details
                  data-file-preview="true"
                  open={!previewInitiallyCollapsed}
                  className="mt-4 min-w-0 overflow-hidden rounded-[20px] border border-slate-200 bg-white shadow-[0_10px_28px_rgba(15,23,42,0.06)] dark:border-white/12 dark:bg-slate-950"
                >
                  {previewInitiallyCollapsed ? (
                    <summary data-file-preview-toggle="true"
                      className="cursor-pointer select-none px-4 py-3 text-xs font-bold leading-5 text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-slate-100">
                      Pré-visualizar {file.fileName} (abrir apenas quando necessário)
                    </summary>
                  ) : null}
                  {file.previewUrl ? (
                    file.mimeType === "application/pdf" ? (
                      <>
                        <div data-file-preview-header="true" className="flex min-w-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-slate-900">
                          <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-sky-700 dark:text-sky-300">
                              Pré-visualização do documento anexado
                            </p>
                            <p className="mt-1 truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                              {file.fileName}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-slate-600 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200">
                            PDF
                          </span>
                        </div>

                        <div data-file-preview-paper="true" className="relative h-72 overflow-hidden bg-[#eef2f6] sm:h-[360px] dark:bg-slate-900">
                          <iframe
                            src={buildPdfPreviewUrl(file.previewUrl)}
                            title={`Pré-visualização de ${file.fileName}`}
                            className="pointer-events-none h-full w-full border-0 bg-white"
                            loading="eager"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-slate-950/35 to-transparent"
                          />
                        </div>

                        <div data-file-preview-footer="true" className="flex flex-col gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-white/10 dark:bg-slate-950">
                          <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                            Confira o documento anexado aqui. Para leitura completa, abra o PDF.
                          </p>
                          <a
                            href={file.previewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-full border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-bold text-sky-800 shadow-sm transition-colors duration-150 hover:border-sky-300 hover:bg-sky-100 dark:border-sky-400/25 dark:bg-sky-400/10 dark:text-sky-200 dark:hover:bg-sky-400/15"
                          >
                            <FileText className="mr-2 h-4 w-4" />
                            Abrir PDF em nova guia
                          </a>
                        </div>
                      </>
                    ) : (
                      <div className="bg-slate-50 p-3 dark:bg-slate-900/60">
                        <img
                          src={file.previewUrl}
                          alt={file.fileName}
                          className="mx-auto max-h-[420px] w-full rounded-xl bg-white object-contain shadow-sm"
                          decoding="async"
                        />
                      </div>
                    )
                  ) : (
                    <div className="flex h-56 w-full items-center justify-center px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                      Pré-visualização indisponível para este arquivo.
                    </div>
                  )}
                </details>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
