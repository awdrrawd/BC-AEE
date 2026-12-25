/** A non-empty bundle whose entries all name a group and an asset. */
export function isOutfit(value: unknown): value is ItemBundle[] {
  return Array.isArray(value) && value.length > 0 && value.every((entry: Partial<ItemBundle> | null) =>
    !!entry && typeof entry.Group === 'string' && typeof entry.Name === 'string');
}
