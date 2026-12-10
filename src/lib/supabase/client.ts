import { createBrowserClient } from "@supabase/ssr";
import { supabasePublishableKey, supabaseUrl } from "./config";

export function createClient() {
  if (!supabaseUrl || !supabasePublishableKey) throw new Error("Supabase is not configured. Copy .env.example to .env.local and add your project URL and publishable key.");
  return createBrowserClient(supabaseUrl, supabasePublishableKey);
}
