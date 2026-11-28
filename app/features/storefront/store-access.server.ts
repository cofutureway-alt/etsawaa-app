import type { SupabaseClient } from "@supabase/supabase-js";
import { getStoreBySlug, type StoreCard } from "./api";

/** Never uses a service client. The private RPC checks identity before returning its allowlist. */
export async function getAccessibleStore(client: SupabaseClient, slug: string): Promise<{ store: StoreCard; privatePreview: boolean } | null> {
  const publicStore = await getStoreBySlug(client, slug);
  // suspended stores stay public with their suspension notice (existing behaviour)
  if (publicStore && (publicStore.status === "active" || publicStore.status === "suspended") && publicStore.is_listable) {
    return { store: publicStore, privatePreview: false };
  }
  const { data, error } = await client.rpc("fn_store_private_preview", { p_slug: slug });
  if (error || !data) return null;
  return { store: data as StoreCard, privatePreview: true };
}
