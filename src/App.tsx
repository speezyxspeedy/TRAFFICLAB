import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { OverviewPage } from './pages/OverviewPage';
import { RequestExplorerPage } from './pages/RequestExplorerPage';
import { TrafficReplayPage } from './pages/TrafficReplayPage';
import { LoadTestingPage } from './pages/LoadTestingPage';
import { ResponseDiffPage } from './pages/ResponseDiffPage';
import { EndpointAnalyticsPage } from './pages/EndpointAnalyticsPage';
import { TestHistoryPage } from './pages/TestHistoryPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route element={<DashboardLayout />}>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/explorer" element={<RequestExplorerPage />} />
            <Route path="/replay" element={<TrafficReplayPage />} />
            <Route path="/load-testing" element={<LoadTestingPage />} />
            <Route path="/diff" element={<ResponseDiffPage />} />
            <Route path="/analytics" element={<EndpointAnalyticsPage />} />
            <Route path="/history" element={<TestHistoryPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}
