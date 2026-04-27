# FIG. 3 — Multi-Surface Projection Consistency

ASCII reference layout (matching `fig_03.svg`). See `REFERENCE-CHARACTER-GLOSSARY.md` for numeral definitions.

```
                          +-----------------------------------------+
                          |   300  PERSISTED ROW                     |
                          |   (canonical publication-state column)   |
                          +-+--------+--------+--------+--------+--+ |
                            |        |        |        |        |
              +-------------+        |        |        |        +-----------+
              |                      |        |        |                    |
              v                      v        v        v                    v
      +---------------+        +-----------+ +-----------+        +-----------------+
      | 310  shared   |        |  330      | |  332      |        | 340  shared      |
      | coercion fn   |        | publication| | six-section|       | locked label-    |
      | mapColumnTo   |        | -state     | | artifact  |        | mapping table    |
      | Canonical     |        | banner    | | view      |        | (export label)   |
      | PublicationSt |        | (UI)      | | (UI)      |        +--------+---------+
      +---+-------+---+        +-----------+ +-----------+                 |
          |       |                                                +-------+-------+
          v       v                                                v               v
      +------+ +-------+                                     +----------+    +---------+
      | 320  | | 322   |                                     | 342 plain|    | 344 PDF |
      | live | | poll  |                                     | -text    |    | export  |
      | /view| |/status|                                     | export   |    +---------+
      +------+ +-------+                                     +----------+

       - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
       350  embedded mirror envelope (dashed lane)
              returns to 300; "column wins on disagreement"
       - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
       360  unrecognized value (dashed lane)
              returns typed `"unknown"` sentinel — handled explicitly
              through the type system, never as `certified`
       - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
```
