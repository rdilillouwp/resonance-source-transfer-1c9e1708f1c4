import { PATENT_NOTICE_FULL, PATENT_NOTICE_SHORT } from "@shared/constants";

export function PatentNoticeFooter() {
  return (
    <div
      className="text-center py-4 px-6 mt-8"
      data-testid="patent-notice-footer"
    >
      <p
        className="text-[10px] font-mono leading-relaxed"
        style={{ color: "rgba(207,164,92,0.18)" }}
      >
        {PATENT_NOTICE_FULL}
      </p>
    </div>
  );
}

export function PatentNoticeSidebar() {
  return (
    <div
      className="px-1 pt-2"
      data-testid="patent-notice-sidebar"
    >
      <p
        className="text-[8px] font-mono leading-snug"
        style={{ color: "rgba(207,164,92,0.22)" }}
      >
        {PATENT_NOTICE_SHORT}
      </p>
    </div>
  );
}
