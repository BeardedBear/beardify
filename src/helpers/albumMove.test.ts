import { describe, expect, it } from "vitest";

import { buildMoveEntries, groupSizesAfterMove, MoveEntry, MoveSlotEntry } from "./albumMove";
import { planRangeMove } from "./arrayDiff";

type Item = { id: string };
const groupsOf = (...groups: string[]): Item[][] => groups.map((ids) => [...ids].map((id) => ({ id })));
const slotsOf = (entries: MoveEntry<Item>[]): MoveSlotEntry[] => entries.filter((entry) => entry.type === "slot");
const orderAfter = (order: string, moved: string, slot: MoveSlotEntry): string =>
  planRangeMove([...order], (id) => id, moved, slot.beforeId)?.next.join("") ?? order;

describe("buildMoveEntries", () => {
  it("offers every position but the current one", () => {
    const [entries] = buildMoveEntries(groupsOf("ABCDE"), "C");
    expect(slotsOf(entries).map((slot) => slot.position)).toEqual([1, 2, 4, 5]);
  });

  it("lands the album at the position the slot announces, in any grouping", () => {
    for (const groups of [["ABCDEF"], ["AB", "CD", "EF"], ["", "ABC", "", "DEF"]]) {
      for (const moved of "ABCDEF") {
        for (const slot of buildMoveEntries(groupsOf(...groups), moved).flatMap(slotsOf)) {
          expect(orderAfter("ABCDEF", moved, slot).indexOf(moved) + 1).toBe(slot.position);
        }
      }
    }
  });

  it("keeps both sides of a tier boundary, even where the order does not change", () => {
    const [first, second] = buildMoveEntries(groupsOf("AB", "CD"), "B");
    expect(slotsOf(first).map((slot) => slot.position)).toEqual([1]);
    expect(slotsOf(second).map((slot) => slot.position)).toEqual([2, 3, 4]);
  });

  it("offers one slot in an empty tier", () => {
    const [, empty] = buildMoveEntries(groupsOf("AB", "", "C"), "C");
    expect(empty).toEqual([{ beforeId: null, position: 3, type: "slot" }]);
  });
});

describe("groupSizesAfterMove", () => {
  it("moves one unit from the source tier to the target tier", () => {
    expect(groupSizesAfterMove(groupsOf("AB", "", "CD"), "A", 1)).toEqual([1, 1, 2]);
    expect(groupSizesAfterMove(groupsOf("AB", "C"), "A", 0)).toEqual([2, 1]);
  });
});
