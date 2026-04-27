# FIG. 2 — TerminalOutcome Resolver Precedence Ladder

ASCII reference layout (matching `fig_02.svg`). See `REFERENCE-CHARACTER-GLOSSARY.md` for numeral definitions.

```
                              +--------------------------+
                              | 200  PRODUCER SIGNALS    |
                              +------------+-------------+
                                           |
                                           v
                              <  210  (1) runtime error?  >--YES--> [ 211  failed ]
                                           |
                                           NO
                                           v
                              <  220  (2) hard safety block?  >--YES--> [ 221  withheld (safety) ]
                                           |
                                           NO
                                           v
                              <  230  (3) draft empty / markers only?  >--YES--> [ 231  withheld (no usable draft) ]
                                           |
                                           NO
                                           v
                              <  240  (4) vague-decision-prompt /
                                          clarification request?       >--YES--> [ 241  advisory or withheld
                                                                                       (never certified) ]
                                           |
                                           NO
                                           v                                                        +-----------+
                              <  250  (5) blocking validator at        >--YES--> [ 251  withheld    | 299       |
                                          WITHHOLD severity?            |          (validator) ]    | dashed    |
                                           |                                                       | feedback  |
                                           NO                                                      | from FIG.5|
                                           v                                                       | contract  |
                              <  260  (6) blocking validator at         >--YES--> [ 261  advisory   | validator |
                                          ADVISORY severity?            |          (validator) ]<--+ into rungs|
                                           |                                                        | (5)/(6)   |
                                           NO                                                       +-----------+
                                           v
                              <  270  (7) trust-degradation signal?  >--YES--> [ 271  advisory (trust) ]
                                           |
                                           NO
                                           v
                              <  280  (8) unresolved cross-phase
                                          contradiction?              >--YES--> [ 281  withheld (contradiction) ]
                                           |
                                           NO
                                           v
                              <  290  (9) grounding incomplete?       >--YES--> [ 291  advisory (grounding) ]
                                           |
                                           NO
                                           v
                                       [ 295  (10) certified ]
                                           |
                                           v
                              +--------------------------+
                              | 298  buildOutcome        |
                              |      (single terminus)   |
                              +--------------------------+
```
