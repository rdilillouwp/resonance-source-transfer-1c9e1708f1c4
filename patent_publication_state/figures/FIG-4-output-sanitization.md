# FIG. 4 — Output Sanitization Pipeline

ASCII reference layout (matching `fig_04.svg`). See `REFERENCE-CHARACTER-GLOSSARY.md` for numeral definitions.

```
              +------------------+      +------------------+      +-------------------+
              |  410  invocation |      |  420  invocation |      |  430  invocation  |
              |  (a) STRUCTURAL  |      |  (b) ON-SCREEN   |      |  (c) EXPORT       |
              |  CLASSIFIER —    |      |  RENDER BOUNDARY |      |  BOUNDARY —       |
              |  sanitize before |      |  every visible   |      |  every visible    |
              |  measuring length|      |  string sanitized|      |  field sanitized  |
              +--------+---------+      +--------+---------+      +---------+---------+
                       \                          |                         /
                        \                         |                        /
                         \                        v                       /
                          +-----------------------------------------------+
                          |        400  PURE SANITIZER FUNCTION            |
                          |        (single shared module — centerpiece)    |
                          +----------------------+------------------------+
                                                 |
                                                 v
                          +----------------------------------------------+
                          |        440  CORRUPTION REPAIR (sub-block)     |
                          |  +------------------+  +-------------------+ |
                          |  | 442  framing-   |  | 444  Unicode      | |
                          |  | token repair    |  | replacement repair| |
                          |  +------------------+  +-------------------+ |
                          |  +------------------+  +-------------------+ |
                          |  | 446  trailing-  |  | 448  content-trim | |
                          |  | repeat repair   |  | mode              | |
                          |  +------------------+  +-------------------+ |
                          |             +-------------------+             |
                          |             | 450  fixed advisory|            |
                          |             |     -string fallback|           |
                          |             +-------------------+             |
                          +----------------------------------------------+
```
