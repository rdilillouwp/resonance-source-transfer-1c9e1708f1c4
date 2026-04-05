# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: protocol.spec.ts >> Tier 3D: IDM feature-path tests (IDM execution branch only) >> [IDM] reversal section must have >= 2 bullets when 'unless' keyword is present
- Location: tests/e2e/protocol.spec.ts:692:3

# Error details

```
Error: [IDM] Output must include 'What would change the answer' section

expect(received).not.toBe(expected) // Object.is equality

Expected: not -1
```

# Page snapshot

```yaml
- generic [ref=e3]:
  - region "Notifications (F8)":
    - list
  - generic [ref=e4]:
    - generic [ref=e5]:
      - generic [ref=e8]:
        - button "Return to Resonance home" [ref=e10] [cursor=pointer]:
          - generic [ref=e11]:
            - img [ref=e13]
            - generic [ref=e24]:
              - generic [ref=e25]: RESONANCE
              - generic [ref=e26]: AI Content Analysis
          - generic [ref=e29]: ONLINE
        - generic [ref=e30]:
          - generic [ref=e32]: NAVIGATION
          - list [ref=e35]:
            - listitem [ref=e36]:
              - button "Overview" [ref=e37] [cursor=pointer]:
                - img [ref=e38]
                - generic [ref=e40]: Overview
            - listitem [ref=e41]:
              - button "Analyze" [ref=e42] [cursor=pointer]:
                - img [ref=e43]
                - generic [ref=e45]: Analyze
            - listitem [ref=e46]:
              - button "Reviews" [ref=e47] [cursor=pointer]:
                - img [ref=e48]
                - generic [ref=e50]: Reviews
            - listitem [ref=e51]:
              - button "Benchmarks" [ref=e52] [cursor=pointer]:
                - img [ref=e53]
                - generic [ref=e55]: Benchmarks
        - generic [ref=e57]:
          - generic [ref=e58]:
            - generic [ref=e59]: Status
            - generic [ref=e62]: Ready
          - button "Request API access" [ref=e64] [cursor=pointer]:
            - img [ref=e65]
            - generic [ref=e67]: API Access
          - button "Keyboard shortcuts" [ref=e68] [cursor=pointer]:
            - img [ref=e69]
            - generic [ref=e71]: Shortcuts
            - generic [ref=e72]: "?"
          - button "Admin access panel" [ref=e73] [cursor=pointer]:
            - img [ref=e74]
            - generic [ref=e77]: Admin Access
          - paragraph [ref=e79]: Patent Pending - All Rights Reserved · Provisional Patent No. 63/804,085
      - main [ref=e80]:
        - generic [ref=e83]: All Systems Operational
        - generic [ref=e84]:
          - generic [ref=e85]:
            - button "Toggle Sidebar" [ref=e86] [cursor=pointer]:
              - img
              - generic [ref=e87]: Toggle Sidebar
            - generic [ref=e89]: Analyze
          - generic [ref=e91]: RESONANCE
        - main [ref=e93]:
          - generic [ref=e94]:
            - img [ref=e95]
            - generic [ref=e97]: Analysis completed, but some verification steps encountered issues. Results may be less comprehensive than usual.
          - generic [ref=e98]:
            - button "Engine legend" [ref=e101]:
              - img [ref=e102]
            - 'generic "Resonance analysis engine. Status: COMPLETE. 7 of 7 steps completed." [ref=e105] [cursor=pointer]':
              - img [ref=e106]:
                - generic [ref=e109]:
                  - generic [ref=e116]: CATALOGUE
                  - generic [ref=e121]: DECOMPOSE
                  - generic [ref=e126]: SENTIMENT
                  - generic [ref=e131]: COMPLIANCE
                  - generic [ref=e134]: READING 4/4
                - generic [ref=e135]:
                  - generic [ref=e142]: VALIDATE
                  - generic [ref=e147]: HIERARCHY
                  - generic [ref=e152]: CONSTRUCT
                  - generic [ref=e155]: ANALYSIS 3/3
                - generic [ref=e163]:
                  - generic [ref=e227]:
                    - generic: "1"
                  - generic [ref=e231]:
                    - generic: "2"
                  - generic [ref=e235]:
                    - generic: "3"
                  - generic [ref=e239]:
                    - generic: "4"
                  - generic [ref=e243]:
                    - generic: "5"
                  - generic [ref=e247]:
                    - generic: "6"
                  - generic [ref=e251]:
                    - generic: "7"
                - generic [ref=e292]:
                  - generic [ref=e294]: STEP 7 OF 7
                  - generic [ref=e295]: COMPLETE
              - toolbar "Analysis steps":
                - button "Analysis step 1, status complete" [ref=e296]
                - button "Analysis step 2, status complete" [ref=e297]
                - button "Analysis step 3, status complete" [ref=e298]
                - button "Analysis step 4, status complete" [ref=e299]
                - button "Analysis step 5, status complete" [ref=e300]
                - button "Analysis step 6, status complete" [ref=e301]
                - button "Analysis step 7, status complete" [ref=e302]
              - status [ref=e303]: "Step 7 of 7. Status: COMPLETE."
              - button "Open engine phase details" [ref=e304]:
                - img "Resonance Engine Core"
          - generic [ref=e307]:
            - generic [ref=e308]: SYSTEM
            - generic [ref=e309]: READY
            - generic [ref=e310]: "|"
            - generic [ref=e311]: STEP
            - generic [ref=e312]: 7/7
            - generic [ref=e313]: "|"
            - generic [ref=e314]: ELAPSED
            - generic [ref=e315]: 02:09
            - generic [ref=e316]: "|"
            - generic [ref=e317]: ENGINE
            - generic [ref=e318]: GPT-5
            - generic [ref=e319]: "|"
            - generic [ref=e320]: SEAL
            - 'generic "Completion seal: fills as analysis progresses" [ref=e321]'
            - generic [ref=e330]: "|"
            - generic [ref=e331]: Session 1385
          - generic [ref=e332]:
            - button "✓Results" [ref=e333] [cursor=pointer]
            - button "✓Analysis" [ref=e334] [cursor=pointer]
            - button "Actions" [ref=e335] [cursor=pointer]
          - generic [ref=e337]:
            - generic [ref=e338]:
              - generic [ref=e339]:
                - generic [ref=e340]:
                  - generic [ref=e341]: Analysis in Progress
                  - generic [ref=e342]: Session 1385
                - generic [ref=e344]: Complete
              - generic [ref=e346]: All checks passed — results ready
              - generic [ref=e347]:
                - generic [ref=e348]:
                  - generic [ref=e349]: Progress
                  - generic [ref=e350]: 100%
                - generic [ref=e354]:
                  - img [ref=e355]
                  - generic [ref=e358]: 2m 09s
              - generic [ref=e359]:
                - generic [ref=e360]: Activity
                - generic [ref=e361]:
                  - generic [ref=e362]:
                    - img [ref=e363]
                    - generic [ref=e366]: Understanding input
                  - generic [ref=e367]:
                    - img [ref=e368]
                    - generic [ref=e371]: Evaluating context
                  - generic [ref=e372]:
                    - img [ref=e373]
                    - generic [ref=e376]: Building initial response
                  - generic [ref=e377]:
                    - img [ref=e378]
                    - generic [ref=e381]: Checking structural integrity
                  - generic [ref=e382]:
                    - img [ref=e383]
                    - generic [ref=e386]: Verifying content accuracy
                  - generic [ref=e387]:
                    - img [ref=e388]
                    - generic [ref=e391]: Refining output quality
                  - generic [ref=e392]:
                    - img [ref=e393]
                    - generic [ref=e396]: Cross-referencing patterns
                  - generic [ref=e397]:
                    - img [ref=e398]
                    - generic [ref=e401]: Analysis complete
            - generic [ref=e402]:
              - generic [ref=e403]:
                - generic [ref=e404]:
                  - generic [ref=e405]:
                    - generic [ref=e406]:
                      - generic [ref=e409]: Standard AI Response
                      - generic [ref=e410]: BASELINE
                    - generic [ref=e411]: What a standard AI returns — shown here so you can compare.
                  - generic [ref=e413]: "When considering a job offer, it's important to weigh several factors to make an informed decision. Here are some questions to help you evaluate your situation: 1. **Job Role and Responsibilities**: Are you excited about the job responsibilities? Do they align with your career goals? 2. **Company Culture**: Do you feel comfortable with the company culture? Have you had positive interactions with potential colleagues and management? 3. **Compensation and Benefits**: Is the salary competitive with industry standards? Are the benefits (healthcare, retirement plan, vacation time) satisfactory? 4. **Opportunities for Growth**: Does the company offer opportunities for professional development and career advancement? 5. **Work-Life Balance**: Will this job allow you to maintain a healthy work-life balance? Are the working hours acceptable? 6. **Location**: Is the job location convenient for you? Will you have a long commute? 7. **Job Stability**: Is the company financially stable? What is its reputation in the industry? 8. **Your Current Situation**: How does this offer compare with your current job (if you have one)? Are you happy in your current role? If, after considering these factors, you feel positively about the job offer and it aligns well with your goals and values, it may be a good idea to accept it. If you have significant concerns about any of these aspects, it might be worth discussing them with the employer or reconsidering the offer. Ultimately, trust your instincts and choose what feels right for you."
                  - generic [ref=e414]:
                    - generic [ref=e415]:
                      - generic [ref=e416]: Speed
                      - generic [ref=e417]: Fast
                    - generic [ref=e418]:
                      - generic [ref=e419]: Structure
                      - generic [ref=e420]: None
                    - generic [ref=e421]:
                      - generic [ref=e422]: Validation
                      - generic [ref=e423]: None
                - generic [ref=e424]:
                  - generic [ref=e426]:
                    - img [ref=e427]
                    - generic [ref=e429]: Deep Analysis
                  - generic [ref=e430]:
                    - generic [ref=e431]: We couldn't produce a verified decision for this input. This may be because the question requires factual verification we can't complete, or the input needs more specific details. Try resubmitting with more specific details about your situation.
                    - generic [ref=e432]:
                      - generic [ref=e433]:
                        - img [ref=e434]
                        - text: 7/7 · final checks
                      - generic [ref=e437]: 2m 09s elapsed
                  - generic [ref=e438]:
                    - generic [ref=e439]:
                      - generic [ref=e440]: Validation
                      - generic [ref=e441]: Enforced
                    - generic [ref=e442]:
                      - generic [ref=e443]: Output
                      - generic [ref=e444]: Finalizing…
              - generic [ref=e445]:
                - img [ref=e447]
                - generic [ref=e449]:
                  - generic [ref=e450]: COMPLETED — NEEDS REVIEW
                  - generic [ref=e451]: "Integrity: 100%"
              - paragraph [ref=e452]: This system is engineered for structured, high-confidence analysis with built-in validation layers. As with all AI systems, rare imperfections are possible, but safeguards are in place to minimize them.
          - generic [ref=e453]:
            - button "RUN ANOTHER ANALYSIS" [ref=e454] [cursor=pointer]
            - generic [ref=e455]:
              - generic [ref=e456]: Was this useful? Help improve the system.
              - generic [ref=e457]:
                - button "Leave Feedback" [ref=e458] [cursor=pointer]:
                  - img
                  - text: Leave Feedback
                - button "Not now" [ref=e459] [cursor=pointer]
          - generic [ref=e460]:
            - link "Terms of Use" [ref=e461] [cursor=pointer]:
              - /url: /terms
            - generic [ref=e462]: ·
            - link "Privacy Policy" [ref=e463] [cursor=pointer]:
              - /url: /privacy
            - generic [ref=e464]: ·
            - link "AI & Data Disclosure" [ref=e465] [cursor=pointer]:
              - /url: /ai-disclosure
          - paragraph [ref=e467]: "Patent Pending - All Rights Reserved. The Urban Wolf Protocol: RESONANCE and all associated systems, architectures, and methods are protected under one or more pending patent applications, including Provisional Patent No. 63/804,085. Unauthorized reproduction, reverse engineering, or implementation of this system is strictly prohibited."
    - button "Open engine phase details" [ref=e468]:
      - 'generic "Resonance analysis engine. Status: COMPLETE. 7 of 7 steps completed." [ref=e470]':
        - img [ref=e471]:
          - generic [ref=e472]:
            - generic [ref=e479]: CATALOGUE
            - generic [ref=e484]: DECOMPOSE
            - generic [ref=e489]: SENTIMENT
            - generic [ref=e494]: COMPLIANCE
            - generic [ref=e497]: READING 4/4
          - generic [ref=e498]:
            - generic [ref=e505]: VALIDATE
            - generic [ref=e510]: HIERARCHY
            - generic [ref=e515]: CONSTRUCT
            - generic [ref=e518]: ANALYSIS 3/3
          - generic [ref=e525]:
            - generic [ref=e589]:
              - generic: "1"
            - generic [ref=e593]:
              - generic: "2"
            - generic [ref=e597]:
              - generic: "3"
            - generic [ref=e601]:
              - generic: "4"
            - generic [ref=e605]:
              - generic: "5"
            - generic [ref=e609]:
              - generic: "6"
            - generic [ref=e613]:
              - generic: "7"
          - generic [ref=e654]:
            - generic [ref=e656]: STEP 7 OF 7
            - generic [ref=e657]: COMPLETE
        - status [ref=e658]: "Step 7 of 7. Status: COMPLETE."
        - img "Resonance Engine core indicator" [ref=e659]:
          - img "Resonance Engine Core"
      - generic:
        - generic:
          - generic: Step 0/7
          - generic: ·
          - generic: 02:09
  - generic:
    - img:
      - generic:
        - generic:
          - generic: E2E_TEST • E2E_TEST_RUN • Apr 5, 2026
```

# Test source

```ts
  609 |           "These tests assert IDM-specific output format (Decision, Why this is the right call, etc.) " +
  610 |           "and must NOT run as part of the standard protocol test suite."
  611 |       );
  612 |     }
  613 |   });
  614 | 
  615 |   test("[IDM] happy-path: short prompt produces all IDM output sections", async ({
  616 |     page,
  617 |     context,
  618 |   }) => {
  619 |     const output = await runSession(page, context, "Should I take the job offer?");
  620 | 
  621 |     for (const title of IDM_SECTION_TITLES) {
  622 |       expect(output, `[IDM] Missing section: "${title}"`).toContain(title);
  623 |     }
  624 |     for (const forbidden of FORBIDDEN_STRINGS) {
  625 |       expect(
  626 |         output,
  627 |         `[IDM] Output must not contain template artifact: "${forbidden}"`
  628 |       ).not.toContain(forbidden);
  629 |     }
  630 |   });
  631 | 
  632 |   test("[IDM] happy-path: long prompt produces all IDM output sections", async ({
  633 |     page,
  634 |     context,
  635 |   }) => {
  636 |     const longPrompt =
  637 |       "Should I accept a job offer from a startup offering 40% more salary? " +
  638 |       "The startup has 80 employees. My current employer is Fortune 500 where I've been " +
  639 |       "four years, up for a promotion in six months. The startup works on AI infrastructure " +
  640 |       "which I find compelling but offers illiquid equity. My wife prefers stability because " +
  641 |       "we have two young children and a mortgage. The commute would be 45 minutes longer. " +
  642 |       "The startup benefits are less generous and has good backers but hasn't hit profitability. " +
  643 |       "I have six months of expenses saved.";
  644 | 
  645 |     const output = await runSession(page, context, longPrompt);
  646 | 
  647 |     for (const title of IDM_SECTION_TITLES) {
  648 |       expect(output, `[IDM] Missing section: "${title}"`).toContain(title);
  649 |     }
  650 |     for (const forbidden of FORBIDDEN_STRINGS) {
  651 |       expect(
  652 |         output,
  653 |         `[IDM] Output must not contain template artifact: "${forbidden}"`
  654 |       ).not.toContain(forbidden);
  655 |     }
  656 |   });
  657 | 
  658 |   test("[IDM] nextAction section must be exactly 1 sentence", async ({
  659 |     page,
  660 |     context,
  661 |   }) => {
  662 |     const output = await runSession(
  663 |       page,
  664 |       context,
  665 |       "Should I take the job or stay?"
  666 |     );
  667 | 
  668 |     const lines = output.split("\n");
  669 |     const actionIdx = lines.findIndex(
  670 |       (l) => l.trim() === "What to do next"
  671 |     );
  672 |     expect(actionIdx, "[IDM] Output must include 'What to do next' section").not.toBe(-1);
  673 | 
  674 |     const trustIdx = lines.findIndex(
  675 |       (l, i) => i > actionIdx && l.trim() === "Trust line"
  676 |     );
  677 |     const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
  678 |     const actionContent = lines
  679 |       .slice(actionIdx + 1, endIdx)
  680 |       .filter((l) => l.trim().length > 0)
  681 |       .join(" ");
  682 | 
  683 |     expect(
  684 |       actionContent.length,
  685 |       "[IDM] nextAction content must not be empty"
  686 |     ).toBeGreaterThan(0);
  687 | 
  688 |     const sentenceCount = (actionContent.match(/[^.!?]+[.!?]+/g) || [actionContent]).length;
  689 |     expect(sentenceCount, "[IDM] nextAction must be exactly 1 sentence").toBe(1);
  690 |   });
  691 | 
  692 |   test("[IDM] reversal section must have >= 2 bullets when 'unless' keyword is present", async ({
  693 |     page,
  694 |     context,
  695 |   }) => {
  696 |     const output = await runSession(
  697 |       page,
  698 |       context,
  699 |       "Should I take the job offer? I'll say yes unless there's a strong reason not to."
  700 |     );
  701 | 
  702 |     const lines = output.split("\n");
  703 |     const revIdx = lines.findIndex(
  704 |       (l) => l.trim() === "What would change the answer"
  705 |     );
  706 |     expect(
  707 |       revIdx,
  708 |       "[IDM] Output must include 'What would change the answer' section"
> 709 |     ).not.toBe(-1);
      |           ^ Error: [IDM] Output must include 'What would change the answer' section
  710 | 
  711 |     const trustIdx = lines.findIndex(
  712 |       (l, i) => i > revIdx && l.trim() === "Trust line"
  713 |     );
  714 |     const endIdx = trustIdx !== -1 ? trustIdx : lines.length;
  715 |     const revLines = lines
  716 |       .slice(revIdx + 1, endIdx)
  717 |       .filter((l) => l.trim().length > 0);
  718 | 
  719 |     expect(
  720 |       revLines.length,
  721 |       "[IDM] Reversal section must have >= 2 bullets"
  722 |     ).toBeGreaterThanOrEqual(2);
  723 |   });
  724 | });
  725 | 
```