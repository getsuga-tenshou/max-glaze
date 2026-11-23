import type { ImageMetadata } from 'astro';
import type { Photo } from './types';
import manifest from '../data/photos.json';

const files = import.meta.glob<{ default: ImageMetadata }>('/src/assets/photos/*.{jpg,jpeg,png,webp}', { eager: true });

export interface ResolvedPhoto extends Photo { image: ImageMetadata }

export const photos: ResolvedPhoto[] = (manifest as Photo[])
  .map((p) => {
    const mod = files['/src/assets/photos/' + p.file];
    return mod ? { ...p, image: mod.default } : null;
  })
  .filter((p): p is ResolvedPhoto => p !== null);

export const photo = (id: string) => photos.find((p) => p.id === id);
export const bySlot = (slot: Photo['slot']) => photos.filter((p) => p.slot === slot);
export const bySeason = (season: number) => photos.find((p) => p.season === season && p.slot === 'season');
