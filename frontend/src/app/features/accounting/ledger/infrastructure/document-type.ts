const types = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;
export type DocumentFormat = keyof typeof types;

/** Refuse tout téléchargement qui n'est pas le document demandé. */
export function expectDocument(blob: Blob, format: DocumentFormat): Blob {
  if (!blob.type.toLowerCase().startsWith(types[format]))
    throw new Error('Le document comptable téléchargé est invalide.');
  return blob;
}
