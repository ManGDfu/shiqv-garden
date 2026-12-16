import raw from './assets.generated.json';
import type { BuildingId, PerformanceId, Recipe, WorkKind } from './types';

export interface Point { x: number; y: number }
export interface ImageLayer extends Point { url: string; width?: number; height?: number }
export interface SpriteAsset { url: string; frameWidth: number; frameHeight: number; anchorX: number; anchorY: number; directions?: string[]; animations?: Record<string, {起始列:number;帧时长ms:number[];循环:boolean}> }
export interface AssetCatalog {
  garden: string; title: string; titleLogo: string; street: string; ceramicRoom: string; printRoom: string; stageRoom: string; handover: string;
  portraits: Record<string, string>; halfPortraits: Record<string, string>; actors: Record<string, string>; actorSheets: Record<string, string>;
  sprites: Record<string, SpriteAsset>; buildingOverlays: Record<string, ImageLayer & { width: number; height: number }>; buildingDoors: Record<string, ImageLayer & { width: number; height: number }>;
  cleaning: Array<ImageLayer & { id: string; targetX: number; targetY: number }>; corners: ImageLayer[]; foreground: ImageLayer[];
  ceramicMasks: Record<string, string>; printMasks: Record<string, string>; printPlates: Record<string, string>;
  ceramicSteps: Record<string, Record<string, string>>; tools: Record<string, string>; explorationScenes: Record<string, string>; explorationObjects: Record<string, string>;
  moods: Record<string, Record<string, string>>; actorFrames: Record<string, { frameWidth: number; frameHeight: number; anchorX: number; anchorY: number; sequence: number[] }>;
}
export const A = raw.assets as AssetCatalog;
export const displayPositions: Record<string, Point> = raw.displayPositions;
export const gardenSpots: Record<BuildingId, Point> = raw.gardenSpots;
export const gardenHotspots: Record<string, number[]> = raw.gardenHotspots;
export const explorationSpots: Record<string, Point> = raw.explorationSpots;
export const explorationHotspots: Record<string, number[][]> = raw.explorationHotspots;
export const assetProvenance = raw.provenance;
const ceramics = raw.ceramicImages as Record<string, string>;
const prints = raw.printImages as Record<string, string>;
const patterns = raw.patternImages as Record<string, string>;
const variants = raw.variantImages as Record<string, string>;

export function workImage(kind: WorkKind, recipe: Recipe): string {
  if (kind === 'ceramic') return ceramics[`${recipe.shape ?? 'bowl'}:${recipe.palette ?? 'white'}`] ?? ceramics['bowl:white'];
  return prints[`${recipe.plate ?? 'tile'}:${recipe.ink ?? 'black'}:${recipe.technique ?? 'dab'}`] ?? prints['tile:black:dab'];
}
export function patternImage(recipe: Recipe): string | null { return patterns[recipe.pattern ?? 'plain'] ?? null; }
export function variantImage(variant: string | null): string | null {
  if (!variant) return null;
  const aliases: Record<string, string> = { crack: 'crackle', cracks: 'crackle', flowing: 'flow', color: 'shift', tint: 'shift', color_shift: 'shift', 裂纹: 'crackle', 流釉: 'flow', 偏色: 'shift' };
  return variants[aliases[variant] ?? variant] ?? null;
}
export function shapeMask(shape = 'bowl'): string { return A.ceramicMasks[shape] ?? A.ceramicMasks.bowl; }
export function getActor(performanceId: PerformanceId): string { return A.actors[performanceId] ?? A.actors.huangmei; }
