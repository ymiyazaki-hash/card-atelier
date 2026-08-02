import type { TemplateDefinition } from '../types';

export const templates: TemplateDefinition[] = [
  {
    id: 'regular',
    name: 'レギュラー',
    widthMm: 63,
    heightMm: 88,
    bleedMm: 3,
    safeAreaMm: 4,
    cornerRadiusMm: 5,
  },
  {
    id: 'small',
    name: 'スモール',
    widthMm: 59,
    heightMm: 86,
    bleedMm: 3,
    safeAreaMm: 4,
    cornerRadiusMm: 5,
  },
];

export const defaultTemplate = templates[0];
