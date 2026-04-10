import { useState } from "react";
import { FileText, Download, AlertTriangle, TrendingDown, DollarSign, Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function WasteReportPage() {
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch("/api/report/waste-pdf");
      if (!res.ok) throw new Error("Failed to generate report");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "waste-cost-report-2026.pdf";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert("Failed to download the report. Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-xl bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden">
        <div className="bg-[#1a1a2e] px-8 py-8 text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-red-600/20 mb-4">
            <FileText className="text-red-400" size={28} />
          </div>
          <h1 className="text-2xl font-bold text-white leading-tight">
            Waste &amp; Cost Report
          </h1>
          <p className="text-gray-400 text-sm mt-2">
            Replit Agent Project — March–April 2026
          </p>
        </div>

        <div className="px-8 py-6 space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
              <div className="flex items-center gap-2 text-gray-500 text-xs font-medium uppercase tracking-wide mb-1">
                <DollarSign size={13} /> Total Spend
              </div>
              <div className="text-2xl font-bold text-gray-900">~$6,450</div>
              <div className="text-xs text-gray-400 mt-0.5">595 tasks · 112 invoices</div>
            </div>
            <div className="bg-red-50 rounded-xl p-4 border border-red-100">
              <div className="flex items-center gap-2 text-red-500 text-xs font-medium uppercase tracking-wide mb-1">
                <TrendingDown size={13} /> Estimated Waste
              </div>
              <div className="text-2xl font-bold text-red-600">$1,521.95</div>
              <div className="text-xs text-red-400 mt-0.5">23.6% of total spend</div>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="text-amber-500 mt-0.5 flex-shrink-0" size={16} />
              <div>
                <p className="text-amber-800 text-sm font-semibold">Largest Single Failure</p>
                <p className="text-amber-700 text-sm mt-0.5">
                  Cone redesign — Tasks #523–#553 (~$750) — 30 agent-initiated tasks, fully reverted with zero net value delivered.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2 text-sm text-gray-600">
            <div className="flex justify-between border-b border-gray-100 pb-2">
              <span>Phase 1 waste (Tasks #1–#276)</span>
              <span className="font-semibold text-gray-800">$341.95</span>
            </div>
            <div className="flex justify-between border-b border-gray-100 pb-2">
              <span>Phase 2 waste (Tasks #277–#595)</span>
              <span className="font-semibold text-gray-800">$1,180.00</span>
            </div>
            <div className="flex justify-between pt-1">
              <span className="font-semibold text-gray-800">Total documented waste</span>
              <span className="font-bold text-red-600">$1,521.95</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-gray-400">
            <Calendar size={12} />
            <span>Report date: April 9, 2026 · Invoice ref: IOXCMQ-00111</span>
          </div>

          <Button
            onClick={handleDownload}
            disabled={downloading}
            data-testid="button-download-report"
            className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 transition-colors"
            size="lg"
          >
            <Download size={18} />
            {downloading ? "Generating PDF..." : "Download PDF Report"}
          </Button>

          <p className="text-center text-xs text-gray-400 leading-relaxed">
            This report is intended to support a refund request to Replit. All figures are sourced from confirmed invoice data and the audited task history.
          </p>
        </div>
      </div>
    </div>
  );
}
