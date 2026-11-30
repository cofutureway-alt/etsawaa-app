/**
 * The national ID is uploaded as two images: the front and the back
 * (owner request 2026-11-30). They are both `national_id` rows in
 * vendor_documents, told apart by `position` (1 = front, 2 = back).
 * Images uploaded before the two fields existed carry no position.
 */

export type IdSide = "front" | "back";

export const ID_SIDES: readonly IdSide[] = ["front", "back"];

export const ID_SIDE_POSITION: Record<IdSide, number> = { front: 1, back: 2 };

interface DocLike {
  type: string;
  status?: string;
  position?: number | null;
}

/** Which side an ID image is, or null for any other document / an older upload. */
export function idSideOf(doc: DocLike): IdSide | null {
  if (doc.type !== "national_id") return null;
  if (doc.position === 1) return "front";
  if (doc.position === 2) return "back";
  return null;
}

/**
 * Which ID sides are on file. A rejected image does not count (it must be
 * replaced). Older uploads with no side: two or more count as both sides,
 * one counts as whichever side is still missing.
 */
export function idSides(docs: readonly DocLike[]): { front: boolean; back: boolean } {
  const ids = docs.filter((d) => d.type === "national_id" && d.status !== "rejected");
  let front = ids.some((d) => d.position === 1);
  let back = ids.some((d) => d.position === 2);
  const older = ids.filter((d) => !d.position).length;
  if (older >= 2) {
    front = true;
    back = true;
  } else if (older === 1) {
    if (!front) front = true;
    else back = true;
  }
  return { front, back };
}

/** Both sides of the national ID are on file. */
export function idComplete(docs: readonly DocLike[]): boolean {
  const sides = idSides(docs);
  return sides.front && sides.back;
}
