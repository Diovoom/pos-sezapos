import { supabase } from "@/integrations/supabase/client";

export const STORE_BRANDING_BUCKET = "store-branding";

export function storeLogoFilename(url: string | null | undefined): string {
  if (!url) return "";
  if (url.startsWith("data:")) return "Current logo";
  try {
    const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    return name ? name.replace(/^(logo_url|receipt_logo_url)-[0-9a-f-]{36}-/i, "") : "Current logo";
  } catch {
    return "Current logo";
  }
}

/** Branding assets are intentionally public to display on customer receipts.
 * The Supabase storage RLS policy limits INSERT/UPDATE/DELETE to store owners.
 * Product images stay in their existing private bucket. */
export async function uploadStoreLogo(
  storeId: string,
  kind: "logo_url" | "receipt_logo_url",
  file: File,
): Promise<{ url: string; filename: string }> {
  const formats: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
  };
  const ext = formats[file.type];
  if (!ext || file.size > 2 * 1024 * 1024 || file.size === 0) {
    throw new Error("Choose a PNG, JPG or WebP image under 2 MB.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(storeId)) {
    throw new Error("Sign in to your store before uploading a logo.");
  }
  // Filename is metadata only. Never put access tokens or file-provided paths into Storage.
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-90) || `logo.${ext}`;
  const path = `${storeId}/${kind}-${crypto.randomUUID()}-${cleanName}`;
  const { error } = await supabase.storage
    .from(STORE_BRANDING_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false, cacheControl: "3600" });
  if (error) throw error;
  const { data } = supabase.storage.from(STORE_BRANDING_BUCKET).getPublicUrl(path);
  if (!data.publicUrl || data.publicUrl.includes("/object/sign/") || data.publicUrl.includes("?token=")) {
    throw new Error("The logo could not be saved securely. Try again.");
  }
  return { url: data.publicUrl, filename: file.name };
}
