export type CommissionMode = "inherit" | "fixed" | "category";
export interface CommissionCategory {
  id: string; parent_id: string | null; depth: number; name_ar: string; name_en: string;
}
export interface CommissionRow extends CommissionCategory {
  category_rate: number | null; override: number | null; effective: number | null;
}
export interface CommissionGroup { root: CommissionCategory; rows: CommissionRow[] }
export interface CommissionData {
  vendorId: string; mode: CommissionMode; fixed: number | null; reduction: number;
  groups: CommissionGroup[]; available: boolean;
}

export function parseCommissionPercent(raw: string): number | null | undefined {
  const text = raw.trim();
  if (!text) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return undefined;
  const value = Number(text);
  return value >= 0 && value <= 100 ? value : undefined;
}

export function groupCommissionCategories(categories: CommissionCategory[], chosen: string[]): CommissionGroup[] {
  const map = new Map(categories.map((c) => [c.id, c]));
  const rootOf = (c: CommissionCategory) => {
    let current = c;
    const visited = new Set<string>();
    while (current.parent_id && !visited.has(current.id)) {
      visited.add(current.id);
      const parent = map.get(current.parent_id);
      if (!parent) break;
      current = parent;
    }
    return current;
  };
  const roots = new Set(chosen.map((id) => map.get(id)).filter((c): c is CommissionCategory => Boolean(c)).map((c) => rootOf(c).id));
  return categories.filter((c) => c.depth === 1 && roots.has(c.id)).map((root) => {
    const subs = categories.filter((c) => c.depth === 2 && c.parent_id === root.id);
    const rows = subs.flatMap((sub) => [sub, ...categories.filter((c) => c.depth === 3 && c.parent_id === sub.id)]);
    return { root, rows: rows.map((c) => ({ ...c, category_rate: null, override: null, effective: null })) };
  });
}

export function commissionErrorKey(reason?: string): string {
  return ({ bad_percent: "vendorCommission.badPercent", bad_mode: "vendorCommission.badMode",
    bad_category: "vendorCommission.badCategory", forbidden: "vendorCommission.forbidden",
    not_found: "vendorCommission.notFound", network: "vendorCommission.network" }[reason ?? ""] ?? "vendorCommission.failed");
}
