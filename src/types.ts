export type TemplateId = 'regular' | 'small';
export type SideName = 'front' | 'back';
export type ElementKind = 'image' | 'text';

export type TemplateDefinition = {
  id: TemplateId;
  name: string;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  safeAreaMm: number;
  cornerRadiusMm: number;
};

export type CardImage = {
  src: string;
  zoom: number;
  offsetX: number;
  offsetY: number;
  fitMode?: 'cover' | 'stretch';
  naturalWidth?: number;
  naturalHeight?: number;
};

export type CardElementBase = {
  id: string;
  kind: ElementKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
};

export type ImageElement = CardElementBase & {
  kind: 'image';
  src: string;
  fit: 'cover' | 'contain';
};

export type TextElement = CardElementBase & {
  kind: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
};

export type CardElement = ImageElement | TextElement;

export type CardSide = {
  image?: CardImage;
  images?: [CardImage | null, CardImage | null];
  elements: CardElement[];
  showBleed: boolean;
  showSafeArea: boolean;
  showCropMarks: boolean;
};

export type CardProject = {
  id: string;
  name: string;
  templateId: TemplateId;
  frontSide: CardSide;
  backSide: CardSide;
  printOffsetX: number;
  printOffsetY: number;
  createdAt: string;
  updatedAt: string;
};
