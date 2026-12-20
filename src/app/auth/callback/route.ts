import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(new URL("/#signed-in", request.url));
      console.error("Google OAuth code exchange failed");
    } catch {
      console.error("Google OAuth callback failed");
    }
  }

  const redirectUrl = new URL("/", request.url);
  redirectUrl.searchParams.set("auth_error", "google");
  return NextResponse.redirect(redirectUrl);
}
