import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

export const MAX_EXPENSE_PROOF_BYTES = 8 * 1024 * 1024;

export type ExpenseProofMimeType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

export interface UploadedExpenseProof {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

export interface ValidatedExpenseProof {
  data: Buffer;
  fileName: string;
  mimeType: ExpenseProofMimeType;
  sizeBytes: number;
}

function detectedType(data: Buffer): ExpenseProofMimeType | null {
  const prefix = data.subarray(0, 12);
  if (/^%PDF-[12]\.\d$/.test(data.subarray(0, 8).toString('ascii'))) return 'application/pdf';
  if (prefix.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (prefix.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (
    prefix.subarray(0, 4).toString('ascii') === 'RIFF' &&
    prefix.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** Multipart filenames may arrive in Latin-1 although the browser submitted UTF-8. */
function decodeName(name: string): string {
  if (/[^\u0000-\u00ff]/.test(name)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\ufffd') ? name : decoded;
}

export function validateExpenseProofFile(file?: UploadedExpenseProof): ValidatedExpenseProof {
  if (!file?.buffer?.length) throw new BadRequestException('Sélectionnez un justificatif de dépense.');
  if (file.buffer.length > MAX_EXPENSE_PROOF_BYTES)
    throw new PayloadTooLargeException('Le justificatif ne doit pas dépasser 8 Mo.');

  const mimeType = detectedType(file.buffer);
  if (!mimeType) throw new BadRequestException('Le justificatif doit être un PDF, JPEG, PNG ou WebP valide.');
  if (mimeType === 'application/pdf') {
    const trailer = file.buffer.subarray(Math.max(0, file.buffer.length - 2048)).toString('latin1');
    if (!trailer.includes('%%EOF')) throw new BadRequestException('Le fichier PDF est incomplet.');
  }
  if (mimeType === 'image/jpeg' && !file.buffer.subarray(-2).equals(Buffer.from([0xff, 0xd9])))
    throw new BadRequestException('L’image JPEG est incomplète.');
  if (
    mimeType === 'image/png' &&
    (file.buffer.length < 20 || file.buffer.subarray(-8, -4).toString('ascii') !== 'IEND')
  )
    throw new BadRequestException('L’image PNG est incomplète.');
  if (mimeType === 'image/webp' && file.buffer.readUInt32LE(4) + 8 !== file.buffer.length)
    throw new BadRequestException('L’image WebP est incomplète.');

  const declared = file.mimetype.trim().toLowerCase();
  const normalizedDeclared = declared === 'image/jpg' ? 'image/jpeg' : declared;
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    normalizedDeclared !== mimeType
  )
    throw new BadRequestException('Le type réel du fichier ne correspond pas à son type déclaré.');

  const basename = decodeName(file.originalname).replace(/^.*[\\/]/, '');
  const fileName = basename
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .trim()
    .slice(0, 255);
  if (!fileName) throw new BadRequestException('Nom de fichier invalide.');
  return { data: file.buffer, fileName, mimeType, sizeBytes: file.buffer.length };
}
