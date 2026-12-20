import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { unauthorized } from "@/lib/errors";
import { logger, serializeError } from "@/lib/logger";

const COOKIE_NAME = "al_hameedi_staff";
export const STAFF_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 12;

const authLog = logger.child({ component: "auth" });

function secretKey() {
  const source = process.env.AUTH_SECRET || process.env.DATABASE_URL;
  if (!source) throw new Error("AUTH_SECRET or DATABASE_URL is required");
  return new TextEncoder().encode(source);
}

export type StaffSession = { sub: string; username: string; name: string };

export async function createStaffToken(session: StaffSession) {
  return new SignJWT({ username: session.username, name: session.name })
    .setSubject(session.sub)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secretKey());
}

export async function getStaffSession(): Promise<StaffSession | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (
      typeof payload.sub !== "string" ||
      !payload.sub ||
      typeof payload.username !== "string" ||
      !payload.username ||
      typeof payload.name !== "string" ||
      !payload.name
    ) {
      authLog.debug("auth.token.invalid_payload");
      return null;
    }
    return { sub: payload.sub, username: payload.username, name: payload.name };
  } catch (error) {
    authLog.debug("auth.token.invalid", { error: serializeError(error) });
    return null;
  }
}

export async function requireStaff() {
  const session = await getStaffSession();
  if (!session) throw unauthorized();
  return session;
}

export const staffCookie = COOKIE_NAME;
