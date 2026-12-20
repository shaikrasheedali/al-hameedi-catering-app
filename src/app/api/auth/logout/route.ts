import { jsonNoStore, withApi } from "@/lib/api";
import { getStaffSession, staffCookie } from "@/lib/auth";
import { audit } from "@/lib/logger";

export const POST = withApi(
  "POST /api/auth/logout",
  async (_request, { log }) => {
    const session = await getStaffSession();
    const response = jsonNoStore({ ok: true });
    response.cookies.set(staffCookie, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      expires: new Date(0),
      path: "/",
    });
    audit(log, "auth.logout", session ? { userId: session.sub, username: session.username } : {});
    return response;
  },
  { fallbackMessage: "Sign out failed. Please try again." },
);
