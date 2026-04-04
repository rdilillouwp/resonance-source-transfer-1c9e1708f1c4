# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: deployment.spec.ts >> stale bundle detection >> no JS console.error fires on initial page load
- Location: tests/e2e/deployment.spec.ts:40:3

# Error details

```
Error: No JS console errors should fire on initial page load. Got: Warning: Function components cannot be given refs. Attempts to access this ref will fail. Did you mean to use React.forwardRef()?%s%s 

Check the render method of `Primitive.button.SlotClone`. 
    at SidebarMenuButton (http://localhost:5000/src/components/ui/sidebar.tsx:737:3)
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:444:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:1090:13
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Popper (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:436:11)
    at Tooltip (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:998:5)
    at li
    at SidebarMenuItem (http://localhost:5000/src/components/ui/sidebar.tsx:694:28)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at ul
    at SidebarMenu (http://localhost:5000/src/components/ui/sidebar.tsx:672:24)
    at div
    at SidebarGroupContent (http://localhost:5000/src/components/ui/sidebar.tsx:648:3)
    at div
    at SidebarGroup (http://localhost:5000/src/components/ui/sidebar.tsx:561:25)
    at div
    at SidebarContent (http://localhost:5000/src/components/ui/sidebar.tsx:536:27)
    at div
    at div
    at div
    at Sidebar (http://localhost:5000/src/components/ui/sidebar.tsx:151:3)
    at PublicSidebar (http://localhost:5000/src/components/home/public-sidebar.tsx:58:33)
    at div
    at div
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at SidebarProvider (http://localhost:5000/src/components/ui/sidebar.tsx:59:3)
    at PublicHome (http://localhost:5000/src/pages/public/home.tsx:73:32)
    at Route (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:322:16)
    at Switch (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:378:17)
    at Suspense
    at AppRouter
    at ErrorBoundary (http://localhost:5000/src/components/error-boundary.tsx:10:5)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at AuthProvider (http://localhost:5000/src/lib/auth.tsx:22:32)
    at QueryClientProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@tanstack_react-query.js?v=ed07e189:2747:3)
    at App
    at div
    at ContentProtectionProvider (http://localhost:5000/src/components/content-protection.tsx:218:45); Warning: Function components cannot be given refs. Attempts to access this ref will fail. Did you mean to use React.forwardRef()?%s%s 

Check the render method of `Primitive.button.SlotClone`. 
    at SidebarMenuButton (http://localhost:5000/src/components/ui/sidebar.tsx:737:3)
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:444:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:1090:13
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Popper (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:436:11)
    at Tooltip (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:998:5)
    at li
    at SidebarMenuItem (http://localhost:5000/src/components/ui/sidebar.tsx:694:28)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at ul
    at SidebarMenu (http://localhost:5000/src/components/ui/sidebar.tsx:672:24)
    at div
    at SidebarGroupContent (http://localhost:5000/src/components/ui/sidebar.tsx:648:3)
    at div
    at SidebarGroup (http://localhost:5000/src/components/ui/sidebar.tsx:561:25)
    at div
    at SidebarContent (http://localhost:5000/src/components/ui/sidebar.tsx:536:27)
    at div
    at div
    at div
    at Sidebar (http://localhost:5000/src/components/ui/sidebar.tsx:151:3)
    at PublicSidebar (http://localhost:5000/src/components/home/public-sidebar.tsx:58:33)
    at div
    at div
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at SidebarProvider (http://localhost:5000/src/components/ui/sidebar.tsx:59:3)
    at PublicHome (http://localhost:5000/src/pages/public/home.tsx:73:32)
    at Route (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:322:16)
    at Switch (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:378:17)
    at Suspense
    at AppRouter
    at ErrorBoundary (http://localhost:5000/src/components/error-boundary.tsx:10:5)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at AuthProvider (http://localhost:5000/src/lib/auth.tsx:22:32)
    at QueryClientProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@tanstack_react-query.js?v=ed07e189:2747:3)
    at App
    at div
    at ContentProtectionProvider (http://localhost:5000/src/components/content-protection.tsx:218:45)

expect(received).toHaveLength(expected)

Expected length: 0
Received length: 2
Received array:  ["Warning: Function components cannot be given refs. Attempts to access this ref will fail. Did you mean to use React.forwardRef()?%s%s··
Check the render method of `Primitive.button.SlotClone`.·
    at SidebarMenuButton (http://localhost:5000/src/components/ui/sidebar.tsx:737:3)
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:444:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:1090:13
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Popper (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:436:11)
    at Tooltip (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:998:5)
    at li
    at SidebarMenuItem (http://localhost:5000/src/components/ui/sidebar.tsx:694:28)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at ul
    at SidebarMenu (http://localhost:5000/src/components/ui/sidebar.tsx:672:24)
    at div
    at SidebarGroupContent (http://localhost:5000/src/components/ui/sidebar.tsx:648:3)
    at div
    at SidebarGroup (http://localhost:5000/src/components/ui/sidebar.tsx:561:25)
    at div
    at SidebarContent (http://localhost:5000/src/components/ui/sidebar.tsx:536:27)
    at div
    at div
    at div
    at Sidebar (http://localhost:5000/src/components/ui/sidebar.tsx:151:3)
    at PublicSidebar (http://localhost:5000/src/components/home/public-sidebar.tsx:58:33)
    at div
    at div
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at SidebarProvider (http://localhost:5000/src/components/ui/sidebar.tsx:59:3)
    at PublicHome (http://localhost:5000/src/pages/public/home.tsx:73:32)
    at Route (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:322:16)
    at Switch (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:378:17)
    at Suspense
    at AppRouter
    at ErrorBoundary (http://localhost:5000/src/components/error-boundary.tsx:10:5)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at AuthProvider (http://localhost:5000/src/lib/auth.tsx:22:32)
    at QueryClientProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@tanstack_react-query.js?v=ed07e189:2747:3)
    at App
    at div
    at ContentProtectionProvider (http://localhost:5000/src/components/content-protection.tsx:218:45)", "Warning: Function components cannot be given refs. Attempts to access this ref will fail. Did you mean to use React.forwardRef()?%s%s··
Check the render method of `Primitive.button.SlotClone`.·
    at SidebarMenuButton (http://localhost:5000/src/components/ui/sidebar.tsx:737:3)
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:97:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:74:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:186:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:444:13
    at http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:1090:13
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at Popper (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:436:11)
    at Tooltip (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:998:5)
    at li
    at SidebarMenuItem (http://localhost:5000/src/components/ui/sidebar.tsx:694:28)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at ul
    at SidebarMenu (http://localhost:5000/src/components/ui/sidebar.tsx:672:24)
    at div
    at SidebarGroupContent (http://localhost:5000/src/components/ui/sidebar.tsx:648:3)
    at div
    at SidebarGroup (http://localhost:5000/src/components/ui/sidebar.tsx:561:25)
    at div
    at SidebarContent (http://localhost:5000/src/components/ui/sidebar.tsx:536:27)
    at div
    at div
    at div
    at Sidebar (http://localhost:5000/src/components/ui/sidebar.tsx:151:3)
    at PublicSidebar (http://localhost:5000/src/components/home/public-sidebar.tsx:58:33)
    at div
    at div
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at SidebarProvider (http://localhost:5000/src/components/ui/sidebar.tsx:59:3)
    at PublicHome (http://localhost:5000/src/pages/public/home.tsx:73:32)
    at Route (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:322:16)
    at Switch (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/wouter.js?v=ed07e189:378:17)
    at Suspense
    at AppRouter
    at ErrorBoundary (http://localhost:5000/src/components/error-boundary.tsx:10:5)
    at Provider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/chunk-6BRII5CC.js?v=ed07e189:37:15)
    at TooltipProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@radix-ui_react-tooltip.js?v=ed07e189:954:5)
    at AuthProvider (http://localhost:5000/src/lib/auth.tsx:22:32)
    at QueryClientProvider (http://localhost:5000/@fs/home/runner/workspace/node_modules/.vite/deps/@tanstack_react-query.js?v=ed07e189:2747:3)
    at App
    at div
    at ContentProtectionProvider (http://localhost:5000/src/components/content-protection.tsx:218:45)"]
```

# Page snapshot

```yaml
- generic [ref=e3]:
  - region "Notifications (F8)":
    - list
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
          - generic [ref=e89]: Overview
        - generic [ref=e91]: RESONANCE
      - main [ref=e93]:
        - generic [ref=e96]:
          - generic [ref=e97]:
            - generic [ref=e98]: URBAN WOLF PROTOCOL
            - heading "RESONANCE" [level=1] [ref=e99]
            - paragraph [ref=e100]: "Paste any text. Get analysis 10× deeper than ChatGPT: contradictions, hidden patterns, and verified insights."
            - paragraph [ref=e101]: Built for people who need depth, not surface-level summaries.
            - generic [ref=e102]:
              - button "START ANALYZING" [ref=e103] [cursor=pointer]:
                - img
                - text: START ANALYZING
              - button "View Example Analysis" [ref=e104] [cursor=pointer]:
                - img
                - text: View Example Analysis
          - generic [ref=e114]:
            - generic [ref=e115]:
              - generic [ref=e116]: ◆
              - generic [ref=e117]: Recursive Emotional Symbolism
            - generic [ref=e118]: ◆
            - generic [ref=e119]: Output Navigation Architecture
            - generic [ref=e120]: ◆
            - generic [ref=e121]: Neural Cognition Expression
          - generic [ref=e122]:
            - button "Engine legend" [ref=e125]:
              - img [ref=e126]
            - 'generic "Resonance analysis engine. Status: READY. 0 of 36 steps completed." [ref=e129]':
              - img [ref=e130]:
                - generic [ref=e133]:
                  - generic [ref=e139]: CATALOGUE
                  - generic [ref=e142]: DECOMPOSE
                  - generic [ref=e145]: SENTIMENT
                  - generic [ref=e148]: COMPLIANCE
                  - generic [ref=e150]: READING 0/4
                - generic [ref=e151]:
                  - generic [ref=e157]: VALIDATE
                  - generic [ref=e160]: HIERARCHY
                  - generic [ref=e163]: CONSTRUCT
                  - generic [ref=e166]: PLATFORM
                  - generic [ref=e169]: FORECAST
                  - generic [ref=e172]: VERIFY
                  - generic [ref=e174]: ANALYSIS 0/6
                - generic [ref=e175]:
                  - generic [ref=e181]: AFFILIATE
                  - generic [ref=e184]: BUNDLE
                  - generic [ref=e187]: MARKETING
                  - generic [ref=e190]: PLACEHOLDER
                  - generic [ref=e193]: SEO
                  - generic [ref=e195]: STRUCTURE 0/5
                - generic [ref=e196]:
                  - generic [ref=e202]: SUPPRESS
                  - generic [ref=e205]: BOUNDARY
                  - generic [ref=e208]: VARIANTS
                  - generic [ref=e211]: INTEGRITY
                  - generic [ref=e214]: DISTRIBUTE
                  - generic [ref=e216]: REVIEW 0/5
                - generic [ref=e217]:
                  - generic [ref=e223]: FINAL
                  - generic [ref=e226]: QUALITY
                  - generic [ref=e229]: ASSEMBLE
                  - generic [ref=e232]: BIND
                  - generic [ref=e235]: BOUNDARY
                  - generic [ref=e238]: DELIVER
                  - generic [ref=e240]: QUALITY 0/6
                - generic [ref=e241]:
                  - generic [ref=e247]: CATALOGUE
                  - generic [ref=e250]: DECOMPOSE
                  - generic [ref=e253]: SENTIMENT
                  - generic [ref=e256]: CAUSAL
                  - generic [ref=e259]: HIERARCHY
                  - generic [ref=e262]: ALIGNMENT
                  - generic [ref=e265]: ACTIONABLE
                  - generic [ref=e268]: SEQUENCE
                  - generic [ref=e271]: SYNTHESIS
                  - generic [ref=e274]: PROFILE
                  - generic [ref=e276]: PSYCH 0/10
                - generic [ref=e283]:
                  - generic [ref=e346]:
                    - generic: "1"
                  - generic [ref=e347]:
                    - generic: "2"
                  - generic [ref=e348]:
                    - generic: "3"
                  - generic [ref=e349]:
                    - generic: "4"
                  - generic [ref=e350]:
                    - generic: "5"
                  - generic [ref=e351]:
                    - generic: "6"
                  - generic [ref=e352]:
                    - generic: "7"
                  - generic [ref=e353]:
                    - generic: "8"
                  - generic [ref=e354]:
                    - generic: "9"
                  - generic [ref=e355]:
                    - generic: "10"
                  - generic [ref=e356]:
                    - generic: "11"
                  - generic [ref=e357]:
                    - generic: "12"
                  - generic [ref=e358]:
                    - generic: "13"
                  - generic [ref=e359]:
                    - generic: "14"
                  - generic [ref=e360]:
                    - generic: "15"
                  - generic [ref=e361]:
                    - generic: "16"
                  - generic [ref=e362]:
                    - generic: "17"
                  - generic [ref=e363]:
                    - generic: "18"
                  - generic [ref=e364]:
                    - generic: "19"
                  - generic [ref=e365]:
                    - generic: "20"
                  - generic [ref=e366]:
                    - generic: "21"
                  - generic [ref=e367]:
                    - generic: "22"
                  - generic [ref=e368]:
                    - generic: "23"
                  - generic [ref=e369]:
                    - generic: "24"
                  - generic [ref=e370]:
                    - generic: "25"
                  - generic [ref=e371]:
                    - generic: "26"
                  - generic [ref=e372]:
                    - generic: "27"
                  - generic [ref=e373]:
                    - generic: "28"
                  - generic [ref=e374]:
                    - generic: "29"
                  - generic [ref=e375]:
                    - generic: "30"
                  - generic [ref=e376]:
                    - generic: "31"
                  - generic [ref=e377]:
                    - generic: "32"
                  - generic [ref=e378]:
                    - generic: "33"
                  - generic [ref=e379]:
                    - generic: "34"
                  - generic [ref=e380]:
                    - generic: "35"
                  - generic [ref=e381]:
                    - generic: "36"
                - generic [ref=e412]:
                  - generic [ref=e414]: STEP 0 OF 36
                  - generic [ref=e415]: READY
              - toolbar "Analysis steps":
                - button "Analysis step 1, status pending" [ref=e416] [cursor=pointer]
                - button "Analysis step 2, status pending" [ref=e417] [cursor=pointer]
                - button "Analysis step 3, status pending" [ref=e418] [cursor=pointer]
                - button "Analysis step 4, status pending" [ref=e419] [cursor=pointer]
                - button "Analysis step 5, status pending" [ref=e420] [cursor=pointer]
                - button "Analysis step 6, status pending" [ref=e421] [cursor=pointer]
                - button "Analysis step 7, status pending" [ref=e422] [cursor=pointer]
                - button "Analysis step 8, status pending" [ref=e423] [cursor=pointer]
                - button "Analysis step 9, status pending" [ref=e424] [cursor=pointer]
                - button "Analysis step 10, status pending" [ref=e425] [cursor=pointer]
                - button "Analysis step 11, status pending" [ref=e426] [cursor=pointer]
                - button "Analysis step 12, status pending" [ref=e427] [cursor=pointer]
                - button "Analysis step 13, status pending" [ref=e428] [cursor=pointer]
                - button "Analysis step 14, status pending" [ref=e429] [cursor=pointer]
                - button "Analysis step 15, status pending" [ref=e430] [cursor=pointer]
                - button "Analysis step 16, status pending" [ref=e431] [cursor=pointer]
                - button "Analysis step 17, status pending" [ref=e432] [cursor=pointer]
                - button "Analysis step 18, status pending" [ref=e433] [cursor=pointer]
                - button "Analysis step 19, status pending" [ref=e434] [cursor=pointer]
                - button "Analysis step 20, status pending" [ref=e435] [cursor=pointer]
                - button "Analysis step 21, status pending" [ref=e436] [cursor=pointer]
                - button "Analysis step 22, status pending" [ref=e437] [cursor=pointer]
                - button "Analysis step 23, status pending" [ref=e438] [cursor=pointer]
                - button "Analysis step 24, status pending" [ref=e439] [cursor=pointer]
                - button "Analysis step 25, status pending" [ref=e440] [cursor=pointer]
                - button "Analysis step 26, status pending" [ref=e441] [cursor=pointer]
                - button "Analysis step 27, status pending" [ref=e442] [cursor=pointer]
                - button "Analysis step 28, status pending" [ref=e443] [cursor=pointer]
                - button "Analysis step 29, status pending" [ref=e444] [cursor=pointer]
                - button "Analysis step 30, status pending" [ref=e445] [cursor=pointer]
                - button "Analysis step 31, status pending" [ref=e446] [cursor=pointer]
                - button "Analysis step 32, status pending" [ref=e447] [cursor=pointer]
                - button "Analysis step 33, status pending" [ref=e448] [cursor=pointer]
                - button "Analysis step 34, status pending" [ref=e449] [cursor=pointer]
                - button "Analysis step 35, status pending" [ref=e450] [cursor=pointer]
                - button "Analysis step 36, status pending" [ref=e451] [cursor=pointer]
              - status [ref=e452]: "Step 0 of 36. Status: READY."
              - img "Resonance Engine core indicator" [ref=e453]:
                - img "Resonance Engine Core"
          - generic [ref=e454]:
            - heading "What is RESONANCE" [level=2] [ref=e455]
            - paragraph [ref=e456]: "RESONANCE delivers insights that surface-level AI consistently misses: hidden patterns, verified findings, and depth you can trust. Where standard tools stop at the obvious, RESONANCE keeps going until the full picture emerges."
            - paragraph [ref=e457]: Works with songs, essays, legal documents, journal entries, messages, social media posts, creative writing, and more.
          - generic [ref=e458]:
            - generic [ref=e459]:
              - img [ref=e460]
              - generic [ref=e462]: How It Works
            - generic [ref=e464]:
              - generic [ref=e467]: Paste any text, upload a document, or describe something personal
              - generic [ref=e470]: Choose a Focus Area for targeted depth, or leave it on Auto
              - generic [ref=e473]: Select a Content Type so the engine knows what it's reading
              - generic [ref=e476]:
                - text: Hit Analyze and results arrive in
                - generic [ref=e477]: 1–90 minutes
                - text: depending on depth
          - generic [ref=e478]:
            - button "START ANALYZING" [ref=e479] [cursor=pointer]:
              - img
              - text: START ANALYZING
            - button "View Example Analysis" [ref=e480] [cursor=pointer]:
              - img
              - text: View Example Analysis
          - generic [ref=e481]:
            - generic [ref=e482]:
              - img [ref=e483]
              - generic [ref=e485]: What Makes This Different
            - generic [ref=e486]:
              - paragraph [ref=e487]: Standard AI skims the surface. RESONANCE goes deeper, uncovering meaning, context, and connections that other tools consistently miss. The result is insight you can verify and trust.
              - generic [ref=e488]:
                - generic [ref=e489]:
                  - generic [ref=e490]:
                    - img [ref=e491]
                    - generic [ref=e493]: Deeper Understanding
                  - generic [ref=e494]: "See what others miss: subtext, contradictions, and layered meaning that change how you understand your content."
                - generic [ref=e495]:
                  - generic [ref=e496]:
                    - img [ref=e497]
                    - generic [ref=e499]: Proof You Can Check
                  - generic [ref=e500]: Every finding comes with a structured verification report. Traceable evidence so you never have to take AI at its word.
                - generic [ref=e501]:
                  - generic [ref=e502]:
                    - img [ref=e503]
                    - generic [ref=e506]: Your Content Stays Yours
                  - generic [ref=e507]: Your content is never sold or shared with third parties. Usage patterns may inform system improvements, but your specific inputs and results stay private to you.
                - generic [ref=e508]:
                  - generic [ref=e509]:
                    - img [ref=e510]
                    - generic [ref=e513]: Live Research Verification
                  - generic [ref=e514]: "Claims are checked against 5 research databases in real time: Semantic Scholar, PubMed, OpenAlex, CrossRef, and PLOS. Nothing slips through unchecked."
                - generic [ref=e515]:
                  - generic [ref=e516]:
                    - img [ref=e517]
                    - generic [ref=e519]: Credibility Scoring
                  - generic [ref=e520]: Every claim is scored across 12 dimensions of credibility, from source reliability to logical consistency, giving you a clear picture of what to trust.
                - generic [ref=e521]:
                  - generic [ref=e522]:
                    - img [ref=e523]
                    - generic [ref=e530]: Contradiction Detection
                  - generic [ref=e531]: Automatically flags conflicting evidence and inconsistencies within your content, so you can resolve them before they become problems.
                - generic [ref=e532]:
                  - generic [ref=e533]:
                    - img [ref=e534]
                    - generic [ref=e536]: Smart Input Refinement
                  - generic [ref=e537]: Detects weak or ambiguous inputs and strengthens them before analysis begins. Better questions in, better answers out.
                - generic [ref=e538]:
                  - generic [ref=e539]:
                    - img [ref=e540]
                    - generic [ref=e550]: Adaptive Memory
                  - generic [ref=e551]: Learns from its own past runs to improve future results. The more you use it, the smarter and more precise it becomes.
                - generic [ref=e552]:
                  - generic [ref=e553]:
                    - img [ref=e554]
                    - generic [ref=e557]: Safety Gates
                  - generic [ref=e558]: Stops and flags issues instead of hallucinating through them. When something doesn't check out, you'll know, not be misled.
          - generic [ref=e559]:
            - generic [ref=e560]: MODES
            - generic [ref=e561]:
              - generic [ref=e562]: Psychology
              - generic [ref=e563]: 10–16m
            - generic [ref=e564]:
              - generic [ref=e565]: ●
              - generic [ref=e566]: Creative
              - generic [ref=e567]: 11–11m
            - generic [ref=e568]:
              - generic [ref=e569]: ●
              - generic [ref=e570]: Full
              - generic [ref=e571]: 15–90m
        - generic [ref=e572]:
          - link "Terms of Use" [ref=e573] [cursor=pointer]:
            - /url: /terms
          - generic [ref=e574]: ·
          - link "Privacy Policy" [ref=e575] [cursor=pointer]:
            - /url: /privacy
          - generic [ref=e576]: ·
          - link "AI & Data Disclosure" [ref=e577] [cursor=pointer]:
            - /url: /ai-disclosure
        - paragraph [ref=e579]: "Patent Pending - All Rights Reserved. The Urban Wolf Protocol: RESONANCE and all associated systems, architectures, and methods are protected under one or more pending patent applications, including Provisional Patent No. 63/804,085. Unauthorized reproduction, reverse engineering, or implementation of this system is strictly prohibited."
  - generic:
    - img:
      - generic:
        - generic:
          - generic: Apr 4, 2026
```