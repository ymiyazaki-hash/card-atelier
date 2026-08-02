import { jsPDF } from 'jspdf';
import type { CardElement, CardImage, CardProject, CardSide, TemplateDefinition, TextElement } from '../types';
import { loadImage } from './image';

const SINGLE_PAGE_WIDTH_MM = 100;
const SINGLE_PAGE_HEIGHT_MM = 148;
const DOUBLE_PAGE_WIDTH_MM = 148;
const DOUBLE_PAGE_HEIGHT_MM = 100;
const TWO_UP_GAP_MM = 4;
const PX_PER_MM = 16;
export type PrintLayout = 'single' | 'double';

const createRoundedRectPath = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) => {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
};

const drawCropMarks = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  length: number,
  lineWidth: number
) => {
  ctx.save();
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  // top-left
  ctx.moveTo(x - length, y);
  ctx.lineTo(x, y);
  ctx.moveTo(x, y - length);
  ctx.lineTo(x, y);
  // top-right
  ctx.moveTo(x + width, y - length);
  ctx.lineTo(x + width, y);
  ctx.moveTo(x + width, y);
  ctx.lineTo(x + width + length, y);
  // bottom-left
  ctx.moveTo(x - length, y + height);
  ctx.lineTo(x, y + height);
  ctx.moveTo(x, y + height);
  ctx.lineTo(x, y + height + length);
  // bottom-right
  ctx.moveTo(x + width, y + height + length);
  ctx.lineTo(x + width, y + height);
  ctx.moveTo(x + width, y + height);
  ctx.lineTo(x + width + length, y + height);
  ctx.stroke();
  ctx.restore();
};

const drawTextElement = (
  ctx: CanvasRenderingContext2D,
  element: TextElement,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number
) => {
  const x = cardX + (element.x / 100) * cardW;
  const y = cardY + (element.y / 100) * cardH;
  const width = (element.width / 100) * cardW;
  const height = (element.height / 100) * cardH;
  const fontPx = element.fontSize * (PX_PER_MM / 3.78);

  ctx.save();
  ctx.globalAlpha = element.opacity;
  ctx.font = `${fontPx}px ${element.fontFamily}`;
  ctx.fillStyle = element.color;
  ctx.textAlign = element.align;
  ctx.textBaseline = 'middle';

  const textX =
    element.align === 'center' ? x + width / 2 : element.align === 'right' ? x + width : x;
  const lines = element.text.split('\n');
  const lineHeight = fontPx * 1.2;
  const startY = y + height / 2 - ((lines.length - 1) * lineHeight) / 2;

  lines.forEach((line, index) => {
    ctx.fillText(line, textX, startY + index * lineHeight);
  });
  ctx.restore();
};

const drawCardContent = async (
  side: CardSide,
  image: CardImage | null,
  template: TemplateDefinition,
  printOffsetXMm: number,
  printOffsetYMm: number,
  ctx: CanvasRenderingContext2D,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number
) => {
  const bleed = template.bleedMm * PX_PER_MM;
  const radius = template.cornerRadiusMm * PX_PER_MM;
  const bleedX = cardX - bleed;
  const bleedY = cardY - bleed;
  const bleedW = cardW + bleed * 2;
  const bleedH = cardH + bleed * 2;

  if (image?.src) {
    const loaded = await loadImage(image.src);
    const fitMode = image.fitMode ?? 'cover';
    const fitScale =
      fitMode === 'stretch' ? 1 : Math.max(cardW / loaded.naturalWidth, cardH / loaded.naturalHeight);
    const drawW =
      (fitMode === 'stretch' ? cardW : loaded.naturalWidth * fitScale) * image.zoom;
    const drawH =
      (fitMode === 'stretch' ? cardH : loaded.naturalHeight * fitScale) * image.zoom;
    const translateX = (image.offsetX / 100) * cardW;
    const translateY = (image.offsetY / 100) * cardH;
    const centerX = cardX + cardW / 2 + translateX + printOffsetXMm * PX_PER_MM;
    const centerY = cardY + cardH / 2 + translateY + printOffsetYMm * PX_PER_MM;

    // 角丸クリップで描画
    ctx.save();
    createRoundedRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.clip();
    ctx.drawImage(loaded, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
    ctx.restore();
  }


  if (side.showCropMarks) {
    drawCropMarks(ctx, cardX, cardY, cardW, cardH, 8 * PX_PER_MM, 1);
  }

  side.elements.forEach((element: CardElement) => {
    if (element.kind === 'text') {
      drawTextElement(ctx, element, cardX, cardY, cardW, cardH);
    }
  });
};

const renderSheetToCanvas = async (
  side: CardSide,
  template: TemplateDefinition,
  printOffsetXMm: number,
  printOffsetYMm: number,
  layout: PrintLayout,
  isBackSide = false
) => {
  const pageWmm = layout === 'double' ? DOUBLE_PAGE_WIDTH_MM : SINGLE_PAGE_WIDTH_MM;
  const pageHmm = layout === 'double' ? DOUBLE_PAGE_HEIGHT_MM : SINGLE_PAGE_HEIGHT_MM;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(pageWmm * PX_PER_MM);
  canvas.height = Math.round(pageHmm * PX_PER_MM);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const pageW = pageWmm * PX_PER_MM;
  const pageH = pageHmm * PX_PER_MM;
  const cardW = template.widthMm * PX_PER_MM;
  const cardH = template.heightMm * PX_PER_MM;
  const bleedPx = template.bleedMm * PX_PER_MM;
  // bleed が canvas 上端を超えないよう、カード上端の最小値を確保する
  const baseCardY = Math.max(bleedPx, (pageH - cardH) / 2);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pageW, pageH);

  const cards =
    layout === 'double'
      ? [
          (pageW - (cardW * 2 + TWO_UP_GAP_MM * PX_PER_MM)) / 2,
          (pageW - (cardW * 2 + TWO_UP_GAP_MM * PX_PER_MM)) / 2 + cardW + TWO_UP_GAP_MM * PX_PER_MM,
        ]
      : [(pageW - cardW) / 2];

  const sideImages = (side.images ?? [side.image ?? null, null]) as [CardImage | null, CardImage | null];
  // 両面印刷（長辺綴じ）では裏面を印刷すると用紙の左右が入れ替わるため、
  // 裏面は左右のカード割り当てを反転させて物理的に重なるよう補正する
  const imageOrder = isBackSide && layout === 'double' ? [1, 0] : [0, 1];

  for (let index = 0; index < cards.length; index += 1) {
    const cardX = cards[index];
    const imageIndex = imageOrder[index];
    const cardImage =
      layout === 'double'
        ? sideImages[imageIndex] ?? sideImages[0]
        : sideImages[0] ?? sideImages[1];
    await drawCardContent(
      side,
      cardImage,
      template,
      printOffsetXMm,
      printOffsetYMm,
      ctx,
      cardX,
      baseCardY,
      cardW,
      cardH
    );
  }

  return canvas;
};

export const exportCardPdf = async (
  project: CardProject,
  template: TemplateDefinition,
  layout: PrintLayout = 'single'
) => {
  const pageWmm = layout === 'double' ? DOUBLE_PAGE_WIDTH_MM : SINGLE_PAGE_WIDTH_MM;
  const pageHmm = layout === 'double' ? DOUBLE_PAGE_HEIGHT_MM : SINGLE_PAGE_HEIGHT_MM;
  const pdf = new jsPDF({
    orientation: layout === 'double' ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageWmm, pageHmm],
    compress: true,
  });

  const frontCanvas = await renderSheetToCanvas(
    project.frontSide,
    template,
    project.printOffsetX,
    project.printOffsetY,
    layout
  );
  pdf.addImage(frontCanvas.toDataURL('image/png'), 'PNG', 0, 0, pageWmm, pageHmm);

  pdf.addPage([pageWmm, pageHmm], layout === 'double' ? 'landscape' : 'portrait');
  const backCanvas = await renderSheetToCanvas(
    project.backSide,
    template,
    project.printOffsetX,
    project.printOffsetY,
    layout,
    true
  );
  pdf.addImage(backCanvas.toDataURL('image/png'), 'PNG', 0, 0, pageWmm, pageHmm);

  return pdf.output('blob');
};
