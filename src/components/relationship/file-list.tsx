"use client";

import { formatFileSize } from "@/services/browser-material-service";

export function FileList({
  files,
  emptyText,
  onRemove,
}: {
  files: File[];
  emptyText: string;
  onRemove?: (index: number) => void;
}) {
  if (!files.length) {
    return <p className="fileEmpty">{emptyText}</p>;
  }

  return (
    <ul className="fileList">
      {files.map((file, index) => (
        <li key={`${file.name}-${index}`}>
          <div className="fileInfo">
            <span>{file.name}</span>
            <small>{formatFileSize(file.size)}</small>
          </div>
          {onRemove ? (
            <button
              aria-label={`移除 ${file.name}`}
              className="fileRemoveButton"
              onClick={() => onRemove(index)}
              title="移除"
              type="button"
            >
              ×
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
