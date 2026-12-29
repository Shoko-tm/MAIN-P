import { Download, Paperclip } from 'lucide-react';
import type { TaskAttachment } from '../types/api';
import { formatFileSize } from '../utils/subjectMeta';

interface TaskAttachmentsBarProps {
  attachments?: TaskAttachment[];
}

export function TaskAttachmentsBar({ attachments }: TaskAttachmentsBarProps) {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div
      className="mb-4 rounded-2xl border border-indigo-500/25 bg-indigo-500/10 px-4 py-3 dark:border-indigo-400/25 dark:bg-indigo-400/10"
      aria-label="Файлы к заданию"
    >
      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-indigo-900 dark:text-indigo-200">
        <Paperclip className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
        <span>Файлы к заданию (офлайн)</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {attachments.map((file, idx) => {
          const sizeLabel = formatFileSize(file.size_bytes);
          return (
            <a
              key={`${file.url}-${idx}`}
              href={file.url}
              download={file.name}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-indigo-500/25 bg-surface-lowest px-3.5 py-1.5 text-xs font-semibold text-indigo-800 shadow-sm transition-colors hover:border-indigo-500/50 hover:bg-surface-low dark:border-indigo-400/30 dark:text-indigo-200"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" />
              <span className="font-mono">{file.name}</span>
              {sizeLabel && <span className="text-[11px] font-normal text-ink-muted">({sizeLabel})</span>}
            </a>
          );
        })}
      </div>
    </div>
  );
}
