  app.get("/api/sessions/:id/public-response", async (req, res) => {
    try {
      const isAdmin = await checkAdminToken(req);
      if (!isAdmin) {
        if (!(await requireSessionToken(req, res))) return;
      }
      const sessionId = Number(req.params.id);
      if (isNaN(sessionId)) return res.status(404).json({ message: "Session not found" });

      const session = await storage.getSession(sessionId);
      if (!session) return res.status(404).json({ message: "Session not found" });

      if (!isAdmin) {
        const token = getSessionToken(req) as string;
        const userSession = await storage.getUserSessionByToken(token);
        const owns =
          (session.userSessionId && userSession?.id === session.userSessionId)
          || (session.inviteCodeId && userSession?.inviteCodeId === session.inviteCodeId);
        if (!owns) return res.status(404).json({ message: "Session not found" });
        // Task #1527 — NDA gate (fail-closed) for session result viewing.
        // Session outputs are sensitive data: NDA acceptance is required regardless of
        // ndaBlockBeforeAccess. The blockBeforeAccess flag only controls whether the
        // frontend shows the UI shell; all data-serving routes enforce NDA unconditionally.
        // Timing proof: acceptance must predate session creation for a valid proof chain.
        if (userSession?.inviteCodeId) {
          const ndaCheck = await storage.checkNdaAcceptance(userSession.inviteCodeId, userSession.id);
          if (ndaCheck.required && !ndaCheck.accepted) {
            return res.status(403).json({ error: "NDA_REQUIRED", message: "You must accept the confidentiality agreement before viewing session results.", ndaVersionId: ndaCheck.versionId });
          }
          // Timing proof: for accepted sessions, verify acceptance predates session creation.
          if (ndaCheck.required && ndaCheck.accepted && ndaCheck.acceptedAt && session.createdAt) {
            const acceptedAt = new Date(ndaCheck.acceptedAt).getTime();
            const sessionCreatedAt = new Date(session.createdAt).getTime();
            if (acceptedAt > sessionCreatedAt + 5000) {
              // 5-second grace for clock skew; acceptance must precede session creation.
              return res.status(403).json({ error: "NDA_TIMING_VIOLATION", message: "NDA acceptance must predate session creation. Please contact support.", acceptedAt: ndaCheck.acceptedAt });
            }
          }
        }
      }

      const initialPublicDelivery = await resolveCanonicalRoutePublicDelivery(session);
      const pendingStatus = resolveCanonicalPublicPendingStatus(
        session,
        initialPublicDelivery,
      );
      if (pendingStatus !== null) {
        const { SessionPollResponseSchema } = await import("../shared/session-poll-schema");
        const responsePayload = {
          endpointState: "pending" as const,
          publicResponse: null,
          artifactDocument: null,
          publication: null,
          publicationState: null,
          status: pendingStatus,
        };
        SessionPollResponseSchema.parse(responsePayload);
        return res.status(200).json(responsePayload);
      }
      if (initialPublicDelivery.kind !== "deliverable") {
        return sendCanonicalPublicDeliveryFailure(
          res,
          initialPublicDelivery,
          `public-response:${sessionId}`,
        );
      }

      // Task #816: builder logic was extracted into
      // `server/lib/runtime/output/public-response-for-session.ts` so the
      // session-fetch / verify / certificate adapters can reuse the same
      // assessment scaffolding. This endpoint stays as the dedicated
      // standalone fetch path used by the verify page and the response card.
      // Task #817: that helper now delegates to `buildInternalAssessment`
      // in `assessment-orchestrator.ts`, which is the single source of
      // truth exercised by the E2E validation suites.
      const { buildPublicResponseForSession } = await import("./lib/runtime/output/public-response-for-session");
      const { buildArtifactDocumentForSession } = await import("./lib/runtime/output/artifact-for-session");
      const [publicResponse, artifactDocument] = await Promise.all([
        buildPublicResponseForSession(sessionId),
        isAdmin ? buildArtifactDocumentForSession(sessionId) : Promise.resolve(null),
      ]);
      if (!publicResponse) {
        return res.status(409).json({
          error: "CANONICAL_PUBLICATION_INTEGRITY_ERROR",
          reason: "public_response_projection_unavailable",
        });
      }
      // Task #2902: freeze only the body that survived the public truth-integrity
      // gate, and only after the persisted terminal tuple is sealed.  This
      // prevents a canonical-but-provisional AI blob from becoming a write-once
      // publication before finalization commits publication_state/status.
      const { publishFromSession } = await import("./lib/runtime/publication");
      // Re-read after the response builder finishes. The builder performs its own
      // storage read, so using the route's earlier session snapshot here creates a
      // real race: finalization can seal the row while the route still sees a null
      // publicationState and therefore fails to freeze the body it is about to
      // return. The post-build snapshot is the single tuple used for publication
      // authority and the response's state/status fields.
      const publicationSession = await storage.getSession(sessionId);
      if (!publicationSession) {
        return res.status(404).json({ message: "Session not found" });
      }
      const finalPublicDelivery = await resolveCanonicalRoutePublicDelivery(publicationSession);
      if (finalPublicDelivery.kind !== "deliverable") {
        return sendCanonicalPublicDeliveryFailure(
          res,
          finalPublicDelivery,
          `public-response-precommit:${sessionId}`,
        );
      }
      const publication = await publishFromSession(publicationSession);
      const publicationState = publicationSession.publicationState ?? null;
      const sessionStatus = publicationSession.status ?? null;
      if (
        !publication
        || publication.publicationId !== finalPublicDelivery.publicationId
        || publication.content !== finalPublicDelivery.body
      ) {
        const { SessionPollResponseSchema } = await import("../shared/session-poll-schema");
        const responsePayload = {
          endpointState: "terminal_integrity_error" as const,
          publicResponse: null,
          artifactDocument: null,
          publication: null,
          publicationState,
          status: sessionStatus ?? "in_progress",
        };
        SessionPollResponseSchema.parse(responsePayload);
        return res.json(responsePayload);
      }
      const { SessionPollResponseSchema } = await import("../shared/session-poll-schema");
      const endpointState = publicationState === "withheld"
        ? "terminal_withheld"
        : publicationState === "failed"
          ? "terminal_failed"
          : publication && (publicationState === "certified" || publicationState === "advisory")
            ? "published"
            : "pending";
      const responsePayload = {
        endpointState,
        publicResponse: endpointState === "published"
          ? { ...publicResponse, answer: finalPublicDelivery.body }
          : null,
        artifactDocument: endpointState === "published" ? artifactDocument : null,
        publication: endpointState === "published" ? publication : null,
        publicationState,
        status: sessionStatus ?? "in_progress",
      };
      // Parse before sending — throws and surfaces as 500 if the server assembles a
      // malformed shape, preventing silent field divergence from reaching collectors.
      SessionPollResponseSchema.parse(responsePayload);
      return res.json(responsePayload);
    } catch (err) {
      logApiError(req, err, "public-response");
      return res.status(500).json({ message: "Failed to assemble public response" });
    }
  });
