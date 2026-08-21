import { describe, expect, it } from "vitest";
import { isOwnedByUserSession, readSafeReviewContent, serializePublishedReview } from "../../server/routes";

describe("public review privacy boundary", () => {
  it("strips private feedback fields from the legacy combined review payload", () => {
    const content = readSafeReviewContent(JSON.stringify({
      useCase: "Product research",
      finding: "The analysis gave our team a clearer decision path.",
      bugReport: "The private submission form did not render on mobile.",
      contentFeedback: "The admin controls need more filtering.",
      featureRequest: "Please add private screenshot uploads.",
    }));

    expect(content).toMatchObject({
      useCase: "Product research",
      finding: "The analysis gave our team a clearer decision path.",
    });
    expect(content).not.toHaveProperty("bugReport");
    expect(content).not.toHaveProperty("contentFeedback");
    expect(content).not.toHaveProperty("featureRequest");
  });

  it("does not create a public review from a record containing only private feedback", () => {
    const content = readSafeReviewContent(JSON.stringify({
      bugReport: "The private submission form did not render on mobile.",
      featureRequest: "Please add private screenshot uploads.",
    }));

    expect(content).toBeNull();
  });

  it("excludes pending review candidates and exposes approved reviews only in safe form", () => {
    const privateLegacyComment = JSON.stringify({
      finding: "The published review is useful.",
      bugReport: "This must stay private.",
    });

    expect(serializePublishedReview({
      id: 91,
      rating: 5,
      comment: privateLegacyComment,
      createdAt: new Date("2026-08-21T12:00:00.000Z"),
      publicationStatus: "pending",
    })).toBeNull();

    expect(serializePublishedReview({
      id: 91,
      rating: 5,
      comment: privateLegacyComment,
      createdAt: new Date("2026-08-21T12:00:00.000Z"),
      publicationStatus: "published",
    })).toEqual({
      id: 91,
      rating: 5,
      createdAt: new Date("2026-08-21T12:00:00.000Z"),
      review: { finding: "The published review is useful." },
    });
  });

  it("does not treat a shared invite code as ownership of another user's session", () => {
    const session = { userSessionId: 41 };
    const owner = { id: 41 };
    const differentUserWithTheSameInvite = { id: 42 };

    expect(isOwnedByUserSession(session, owner)).toBe(true);
    expect(isOwnedByUserSession(session, differentUserWithTheSameInvite)).toBe(false);
    expect(isOwnedByUserSession({ userSessionId: null }, owner)).toBe(false);
  });
});