# 09 — Responsive and Accessibility Requirements

## Mobile is a first-class layout
Do not shrink the desktop control room.

### Public/app mobile
- compact top bar or bottom/slide navigation
- input fills width
- primary action remains obvious
- advanced settings become sheet/drawer
- results use single-column sections
- comparison scorecard remains readable without mandatory horizontal scrolling
- participant answer views may switch between participants using tabs/segmented controls

### Admin mobile
Owner Overview must remain usable.
Technical data tables may use responsive cards or controlled horizontal scroll only inside Advanced technical areas.

## Minimum interaction requirements
- touch targets ~44px where appropriate
- visible keyboard focus
- full keyboard navigation for controls
- labels for icon-only buttons
- accessible dialogs/sheets
- semantic heading order
- sufficient contrast
- no information communicated by color alone
- screen-reader status announcements for meaningful run-state transitions

## Reduced motion
The convergence/running visual must provide a reduced-motion mode that uses static state changes rather than constant orbiting.

## Loading
Avoid layout shift. Use skeletons only where useful.
For long running analyses, use the real running-state UI rather than generic skeletons.

## Error copy
Error states must state:
1. what happened
2. whether the user's analysis/data is safe
3. the next available action
4. optional technical details
