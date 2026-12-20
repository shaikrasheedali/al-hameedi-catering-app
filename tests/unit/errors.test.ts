import { describe, expect, it } from "vitest";
import {
  AppError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  serviceUnavailable,
  tooManyRequests,
  unauthorized,
} from "@/lib/errors";

describe("AppError helpers", () => {
  it("constructs an AppError with defaults and custom fields", () => {
    const basic = new AppError("Bad input");
    expect(basic).toBeInstanceOf(Error);
    expect(basic).toBeInstanceOf(AppError);
    expect(basic.name).toBe("AppError");
    expect(basic.message).toBe("Bad input");
    expect(basic.status).toBe(400);
    expect(basic.code).toBe("BAD_REQUEST");
    expect(basic.details).toBeUndefined();

    const detailed = new AppError("Teapot", 418, "TEAPOT", { hint: "short and stout" });
    expect(detailed.status).toBe(418);
    expect(detailed.code).toBe("TEAPOT");
    expect(detailed.details).toEqual({ hint: "short and stout" });
  });

  it("creates standard HTTP error helpers", () => {
    expect(badRequest("Fix form", { issues: [] })).toMatchObject({
      status: 400,
      code: "BAD_REQUEST",
      message: "Fix form",
      details: { issues: [] },
    });
    expect(unauthorized()).toMatchObject({ status: 401, code: "UNAUTHORIZED", message: "Unauthorized" });
    expect(unauthorized("Sign in")).toMatchObject({ status: 401, message: "Sign in" });
    expect(forbidden()).toMatchObject({ status: 403, code: "FORBIDDEN", message: "Forbidden" });
    expect(notFound()).toMatchObject({ status: 404, code: "NOT_FOUND", message: "Record not found" });
    expect(notFound("Missing")).toMatchObject({ status: 404, message: "Missing" });
    expect(conflict("Duplicate", { field: "slug" })).toMatchObject({
      status: 409,
      code: "CONFLICT",
      details: { field: "slug" },
    });
    expect(tooManyRequests("Slow down", 42)).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      details: { retryAfterSeconds: 42 },
    });
    expect(serviceUnavailable("Offline")).toMatchObject({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Offline",
    });
  });
});
