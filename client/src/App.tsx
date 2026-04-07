import React from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";

import AppV2 from "./resonance-v2/AppV2";
import LoginV2 from "./resonance-v2/LoginV2";
import RegisterV2 from "./resonance-v2/RegisterV2";
import ForgotV2 from "./resonance-v2/ForgotV2";
import InviteV2 from "./resonance-v2/InviteV2";
import SessionHistoryV2 from "./resonance-v2/SessionHistoryV2";
import AnalyticsV2 from "./resonance-v2/AnalyticsV2";
import AdminDashboardV2 from "./resonance-v2/AdminDashboardV2";
import AdminSessionsHubV2 from "./resonance-v2/AdminSessionsHubV2";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<AppV2 />} />

        <Route path="/login" element={<LoginV2 />} />
        <Route path="/register" element={<RegisterV2 />} />
        <Route path="/forgot-password" element={<ForgotV2 />} />
        <Route path="/invite-preview" element={<InviteV2 />} />

        <Route path="/session-history" element={<SessionHistoryV2 />} />
        <Route path="/session-analytics" element={<AnalyticsV2 />} />

        <Route path="/admin/dashboard" element={<AdminDashboardV2 />} />
        <Route path="/admin/sessions" element={<AdminSessionsHubV2 />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
