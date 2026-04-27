# FIG. 5 — Artifact Export Protection

ASCII reference layout (matching `fig_05.svg`). See `REFERENCE-CHARACTER-GLOSSARY.md` for numeral definitions.

```
   +-------------------------------+         +-------------------------+         +---------------------------+
   |  500  ArtifactDocument         |         |  520  ARTIFACT-QUALITY  |         |  530  sanitizeArtifact    |
   |       (six fixed sections in   |         |       CONTRACT          |         |       Document           |
   |        fixed order)            |         |       VALIDATOR         |         |  field-by-field walk      |
   |                                |         |                         |         |  (defense-in-depth —      |
   |  502 Executive Verdict         |  --->   |  emits coercion flags:  |  --->   |   same pure function as  |
   |  504 Confidence and Trust      |         |   forceAdvisory          |         |   400 of FIG. 4)         |
   |  506 Core Answer               |         |   forceWithhold          |         +-------+---------------+--+
   |  508 Decision/Action Guidance  |         +-----------+-------------+                 |               |
   |  510 Supporting Proof          |                     |                              v               v
   |  512 Export                    |                     |                       +-------------+   +-------------+
   +-------------------------------+                     |                       |  540 PLAIN- |   |  542  PDF   |
                                                         |                       |  TEXT       |   |  RENDERER   |
                                                         |                       |  RENDERER   |   |             |
                                                         |                       +-------------+   +-------------+
                                                         |
                                                         |  - - - - - - - - - - - - - - - - - - - - -
                                                         |  550  dashed feedback: forceAdvisory /
                                                         +--->     forceWithhold loop back into
                                                                  FIG. 2 resolver rungs (5)/(6)
                                                                  (a verdict that fails its own
                                                                   contract structurally cannot certify)
                                                            - - - - - - - - - - - - - - - - - - - - -

   +-------------------------------------------------------------------------------+
   |  560  METADATA FOOTER  (runId, verifyId, generatedAt, routeFamily)            |
   |       passes through the same sanitizer 530 before emission in either format  |
   +-------------------------------------------------------------------------------+
```
