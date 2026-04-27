# FIG. 1 — System Architecture

ASCII reference layout (matching `fig_01.svg`). See `REFERENCE-CHARACTER-GLOSSARY.md` for numeral definitions.

```
                              +-------------------------------+
                              |  100  AI REASONING PIPELINE   |
                              | (interchangeable producer —    |
                              |  internals out of scope)       |
                              +---------------+----------------+
                                              |
                                              v
                              +-------------------------------+
                              |  110  DETERMINISTIC RESOLVER   |
                              |  (precedence ladder, FIG. 2)   |
                              +---------------+----------------+
                                              |
                                              v
                              +-------------------------------+
                              |   120  SINGLE NAMED WRITER     |
                              |   persistTerminalOutcome       |
                              |  +-------------------------+   |
                              |  | 122  ATOMIC WRITE method|   |
                              |  +-------------------------+   |
                              +---------------+----------------+
                                              |
                                              v
+----------------------------------------------------------------------------+
|                          130  PERSISTED DATABASE ROW                        |
|                       (single source of truth — see FIG. 3)                 |
|                                                                            |
|  132  publication-state column      (canonical, closed-vocab)              |
|  134  publication-reason-code col   (closed vocabulary)                    |
|  136  advisory-reason text col                                             |
|  138  withhold-reason text col                                             |
|  140  final-answer text col                                                |
|  142  embedded JSON-typed mirror envelope                                  |
|  144  loose status columns                                                 |
+--------------------------------+-------------------------------------------+
                                 |
        +------------+-----------+-----------+------------+----------+
        v            v                       v            v          v
   +---------+  +---------+            +---------+  +---------+  +-----------+
   |  150    |  |  152    |            |  154    |  |  156    |  |  160      |
   |  /view  |  |  /status|            |plain-txt|  |  PDF    |  |background |
   | endpoint|  | endpoint|            | export  |  | export  |  | recovery  |
   +---------+  +---------+            +---------+  +---------+  | sweeps    |
                                                                 | (FIG. 6)  |
                                                                 +-----------+
```
