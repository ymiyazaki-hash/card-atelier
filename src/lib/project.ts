import { backSampleAsset, frontSampleAssets } from '../data/sampleAssets';
import { defaultTemplate } from '../data/templates';
import type { CardImage, CardProject, TextElement } from '../types';

export const createCardImage = (src: string): CardImage => ({
  src,
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  fitMode: 'stretch' as const,
});

export const createTextElement = (): TextElement => ({
  id: crypto.randomUUID(),
  kind: 'text',
  x: 50,
  y: 50,
  width: 80,
  height: 18,
  rotation: 0,
  opacity: 1,
  text: 'テキスト',
  fontFamily: 'Hiragino Sans',
  fontSize: 18,
  color: '#241d17',
  align: 'center',
});

export const createProject = (): CardProject => {
  const nowIso = new Date().toISOString();

  return {
    id: crypto.randomUUID(),
    name: 'New Card Project',
    templateId: defaultTemplate.id,
    frontSide: {
      image: createCardImage(frontSampleAssets[0].src),
      images: [createCardImage(frontSampleAssets[0].src), createCardImage(frontSampleAssets[1].src)],
      elements: [],
      showBleed: true,
      showSafeArea: true,
      showCropMarks: true,
    },
    backSide: {
      image: createCardImage(backSampleAsset.src),
      images: [createCardImage(backSampleAsset.src), null],
      elements: [],
      showBleed: true,
      showSafeArea: true,
      showCropMarks: true,
    },
    printOffsetX: 0,
    printOffsetY: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};
