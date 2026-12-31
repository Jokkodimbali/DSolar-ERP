import { validateImage, validateSheet, MAX_IMAGE_BYTES, MAX_SHEET_BYTES } from './image-validation';

describe('Validation des fichiers image', () => {
  it('accepte un PNG de 1 pixel', () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DQAAAEgQGALFXOsAAAAABJRU5ErkJggg==',
      'base64',
    );
    expect(validateImage(png)).toBe('image/png');
  });
  it('refuse un fichier texte ou SVG', () => {
    expect(() => validateImage(Buffer.from('<svg onload="alert(1)"/>'))).toThrow('Image invalide');
  });
  it('refuse les fichiers trop volumineux', () => {
    expect(() => validateImage(Buffer.alloc(MAX_IMAGE_BYTES + 1))).toThrow('2 Mo');
  });
  it('refuse les fichiers absents', () => {
    expect(() => validateImage(undefined)).toThrow('Sélectionnez une image');
  });
});

describe('Validation d’une fiche technique', () => {
  it('accepte un PDF', () => {
    expect(validateSheet(Buffer.from('%PDF-1.4\ntrailer<<>>\n%%EOF\n'))).toBe('application/pdf');
  });
  it('refuse un autre fichier ou un PDF tronqué', () => {
    expect(() => validateSheet(Buffer.from('<html></html>'))).toThrow('PDF');
    expect(() => validateSheet(Buffer.from('%PDF-1.4\nsans fin'))).toThrow('PDF');
  });
  it('refuse plus de 4 Mo', () => {
    expect(() => validateSheet(Buffer.alloc(MAX_SHEET_BYTES + 1))).toThrow('4 Mo');
  });
  it('refuse les fichiers absents', () => {
    expect(() => validateSheet(undefined)).toThrow('Sélectionnez');
  });
});
