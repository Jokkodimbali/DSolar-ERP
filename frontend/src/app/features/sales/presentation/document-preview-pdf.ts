const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;

/**
 * Exporte un élément HTML en PDF A4 portrait, centré, fidèle à l'aperçu affiché.
 * Attend le chargement des polices et des images ; lève une erreur si une image est indisponible.
 * html2canvas et jsPDF sont chargés à la demande pour ne pas alourdir le bundle initial.
 */
export async function exportElementAsA4Pdf(document: Document, element: HTMLElement, filename: string) {
  await document.fonts.ready;
  const images = Array.from(element.querySelectorAll('img'));
  await Promise.all(
    images.map(async (image) => {
      if (!image.complete) await image.decode();
      if (!image.naturalWidth) throw new Error('Une image de l’aperçu n’a pas pu être chargée.');
    }),
  );
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const canvas = await html2canvas(element, {
    backgroundColor: '#ffffff',
    scale: 3,
    useCORS: true,
    allowTaint: false,
    logging: false,
  });
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const imageScale = Math.min(A4_WIDTH_MM / canvas.width, A4_HEIGHT_MM / canvas.height);
  const imageWidth = canvas.width * imageScale;
  const imageHeight = canvas.height * imageScale;
  const left = (A4_WIDTH_MM - imageWidth) / 2;
  const top = (A4_HEIGHT_MM - imageHeight) / 2;
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', left, top, imageWidth, imageHeight, undefined, 'FAST');
  pdf.save(filename);
}
