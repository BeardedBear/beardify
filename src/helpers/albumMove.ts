export interface MoveAlbumEntry<T> {
  item: T;
  position: number;
  type: "album";
}

export type MoveEntry<T> = MoveAlbumEntry<T> | MoveSlotEntry;

export interface MoveSlotEntry {
  /** Item the moved one lands in front of, or null for the end of the collection. */
  beforeId: null | string;
  /** Position the moved item ends up at, counted from 1 across the whole collection. */
  position: number;
  type: "slot";
}

/**
 * Interleaves every group's items with the slots the moved item can land in.
 *
 * The two slots touching the moved item in its own group are left out: they
 * would put it back where it is. The slots on either side of a tier boundary
 * are both kept, since they share a position but not a tier.
 *
 * @param groups - Collection order, split by tier (a single group when there is none)
 * @param movedId - Id of the item being moved
 */
export function buildMoveEntries<T extends { id: string }>(groups: T[][], movedId: string): MoveEntry<T>[][] {
  const flat = groups.flat();
  const movedIndex = flat.findIndex((item) => item.id === movedId);
  let offset = 0;

  return groups.map((group) => {
    const start = offset;
    offset += group.length;
    const entries: MoveEntry<T>[] = [];
    for (let i = 0; i <= group.length; i++) {
      const index = start + i;
      if (group[i]?.id !== movedId && group[i - 1]?.id !== movedId) {
        const before = index === movedIndex ? flat[index + 1] : flat[index];
        // Taking the item out shifts everything below it up one place.
        const position = movedIndex !== -1 && movedIndex < index ? index : index + 1;
        entries.push({ beforeId: before?.id ?? null, position, type: "slot" });
      }
      if (i < group.length) entries.push({ item: group[i], position: index + 1, type: "album" });
    }
    return entries;
  });
}

/** Item count of every group once `movedId` has gone to `targetGroup`. */
export function groupSizesAfterMove<T extends { id: string }>(
  groups: T[][],
  movedId: string,
  targetGroup: number,
): number[] {
  return groups.map(
    (group, index) => group.filter((item) => item.id !== movedId).length + (index === targetGroup ? 1 : 0),
  );
}
