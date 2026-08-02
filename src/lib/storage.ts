import type { CardProject } from '../types';

const STORAGE_KEY = 'card-atelier-projects-v1';
const DRAFT_KEY = 'card-atelier-draft-v1';
const GALLERY_KEY = 'card-atelier-gallery-v1';

export type GalleryAsset = { id: string; name: string; src: string };

export const loadGallery = (): GalleryAsset[] => {
  try {
    const raw = localStorage.getItem(GALLERY_KEY);
    return raw ? (JSON.parse(raw) as GalleryAsset[]) : [];
  } catch {
    return [];
  }
};

export const persistGallery = (assets: GalleryAsset[]) => {
  try {
    localStorage.setItem(GALLERY_KEY, JSON.stringify(assets));
  } catch {
    // quota exceeded — ignore
  }
};

export type SavedProjectRecord = {
  id: string;
  name: string;
  updatedAt: string;
  project: CardProject;
};

export const loadSavedProjects = (): SavedProjectRecord[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedProjectRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const persistSavedProjects = (projects: SavedProjectRecord[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // localStorage 容量超過の場合は無視して続行
  }
};

export const upsertSavedProject = (
  projects: SavedProjectRecord[],
  project: CardProject
): SavedProjectRecord[] => {
  const record: SavedProjectRecord = {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    project,
  };

  const next = projects.some((item) => item.id === project.id)
    ? projects.map((item) => (item.id === project.id ? record : item))
    : [record, ...projects];

  persistSavedProjects(next);
  return next;
};

export const deleteSavedProject = (projects: SavedProjectRecord[], projectId: string) => {
  const next = projects.filter((item) => item.id !== projectId);
  persistSavedProjects(next);
  return next;
};

export const loadDraftProject = (): CardProject | null => {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CardProject;
  } catch {
    return null;
  }
};

export const persistDraftProject = (project: CardProject) => {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(project));
  } catch {
    // localStorage 容量超過（大きな画像など）の場合は無視して続行
  }
};

export const clearDraftProject = () => {
  localStorage.removeItem(DRAFT_KEY);
};
