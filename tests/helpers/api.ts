import { NextRequest } from "next/server";
import { createStaffToken, staffCookie } from "@/lib/auth";
import { clearTestCookies, setTestCookie } from "../shims/next-headers";

export const BASE_URL = "http://localhost:3000";

type RequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  ip?: string;
  body?: BodyInit | null;
};

/** Build a NextRequest for direct route-handler invocation. */
export function buildRequest(path: string, options: RequestOptions = {}): NextRequest {
  const headers = new Headers(options.headers);
  if (options.ip && !headers.has("x-forwarded-for")) headers.set("x-forwarded-for", options.ip);
  return new NextRequest(new URL(path, BASE_URL), {
    method: options.method ?? "GET",
    headers,
    body: options.body ?? null,
  });
}

/** Build a JSON request with a serialized body. */
export function jsonRequest(
  path: string,
  body: unknown,
  options: Omit<RequestOptions, "body"> = {},
): NextRequest {
  const headers = new Headers(options.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  return buildRequest(path, {
    ...options,
    method: options.method ?? "POST",
    headers: Object.fromEntries(headers.entries()),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function readJsonBody<T = Record<string, unknown>>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

/** Extract the staff session cookie value from a Set-Cookie header. */
export function extractStaffCookie(response: Response): string | null {
  const header = response.headers.get("set-cookie");
  if (!header) return null;
  const match = new RegExp(`${staffCookie}=([^;]+)`).exec(header);
  return match?.[1] ?? null;
}

/** Sign a staff JWT directly and install it in the test cookie jar. */
export async function authenticateAsStaff(
  session: { sub?: string; username?: string; name?: string } = {},
): Promise<string> {
  const token = await createStaffToken({
    sub: session.sub ?? "1",
    username: session.username ?? "founder",
    name: session.name ?? "Founder",
  });
  setTestCookie(staffCookie, token);
  return token;
}

export function signOutTestStaff(): void {
  clearTestCookies();
}

export function uniqueIp(prefix = "10.10"): string {
  const a = Math.floor(Math.random() * 250) + 1;
  const b = Math.floor(Math.random() * 250) + 1;
  const c = Math.floor(Math.random() * 250) + 1;
  return `${prefix}.${a}.${b}.${c}`;
}

export const TEST_MARKER = "__T__";
export const testName = (label: string) => `${TEST_MARKER} ${label}`;
