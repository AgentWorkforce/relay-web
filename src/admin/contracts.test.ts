import { expect, it } from "vitest";
import { erasureOutcome, sessionErasureSchema } from "./contracts";

const parse = (receipt: unknown) =>
  erasureOutcome(sessionErasureSchema.parse(receipt));

it("parses older receipts without the verification fields exactly as before", () => {
  expect(parse({ status: "completed", unreadable: true })).toBe("erased");
  expect(parse({ status: "failed", unreadable: false })).toBe("failed");
  expect(parse({ status: "in_progress", unreadable: true })).toBe("pending");
});

it("maps erased_unverified to its own terminal outcome, never erased", () => {
  expect(
    parse({
      status: "erased_unverified",
      verificationClass: "legacy_unverified",
      legacyResidual: "unverified",
      completedAt: null,
      bytesErased: false,
      bytesErasedAt: null,
      unreadable: true,
      uploadsFenced: true,
      failure: null,
    }),
  ).toBe("erased_unverified");
});

it.each(["legacy_unverified", "zero_worker", "none", "a_future_class", null])(
  "tolerates verificationClass %s and unknown sweep metadata",
  (verificationClass) => {
    const receipt = sessionErasureSchema.parse({
      status: "completed",
      unreadable: true,
      verificationClass,
      sweep: { passes: [{ at: "2026-12-07" }], whatever: 1 },
    });
    expect(erasureOutcome(receipt)).toBe(
      verificationClass === "legacy_unverified" ? "erased_unverified" : "erased",
    );
  },
);

it("still rejects an unknown status", () => {
  expect(() =>
    sessionErasureSchema.parse({ status: "verified", unreadable: true }),
  ).toThrow();
});

it("never reports a legacy-unverified receipt as verified, even when status says completed", () => {
    const receipt = { status: "completed", verificationClass: "legacy_unverified", legacyResidual: "unverified" } as unknown as Parameters<typeof erasureOutcome>[0];
    expect(erasureOutcome(receipt)).toBe("erased_unverified");
  });

it("treats a parsed completed receipt with only legacyResidual unverified as unverified", () => {
  const receipt = sessionErasureSchema.parse({ status: "completed", unreadable: true, legacyResidual: "unverified" });
  expect(erasureOutcome(receipt)).toBe("erased_unverified");
});
