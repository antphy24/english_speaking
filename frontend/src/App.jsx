import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import { NetworkStatusBar } from './components/NetworkStatusBar';
import { ConfirmProvider } from './components/UI/ConfirmModal';
import { ToastProvider } from './components/UI/Toast';
import NotFound from './components/NotFound';
import Spinner from './components/UI/Spinner';

// Lazy loaded components
const StudentLogin = lazy(() => import('./components/StudentLogin'));
const TeacherLogin = lazy(() => import('./components/TeacherLogin'));
const TeacherDashboard = lazy(() => import('./components/TeacherDashboard'));
const PracticeArea = lazy(() => import('./components/PracticeArea'));
const AdminLogin = lazy(() => import('./components/AdminLogin'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const SpeakingTest = lazy(() => import('./components/research/SpeakingTest'));
const ScorerLogin = lazy(() => import('./components/research/ScorerLogin'));
const ScorerDashboard = lazy(() => import('./components/research/ScorerDashboard'));

// Loading fallback
const PageLoader = () => (
  <div className="min-h-screen bg-canvas flex items-center justify-center">
    <Spinner size="lg" message="" />
  </div>
);

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
      <ConfirmProvider>
        <NetworkStatusBar />
        <Router>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              {/* Student login is the default landing page */}
              <Route path="/student/login" element={<StudentLogin />} />
              <Route path="/login" element={<StudentLogin />} />
              
              {/* Student practice environment */}
              <Route path="/practice" element={<PracticeArea />} />
              
              {/* Research Test mode: student test and human scorers */}
              <Route path="/speaking-test/:testId" element={<SpeakingTest />} />
              <Route path="/scorer/login" element={<ScorerLogin />} />
              <Route path="/scorer" element={<ScorerDashboard />} />

              {/* Teacher login & dashboard */}
              <Route path="/teacher/login" element={<TeacherLogin />} />
              <Route path="/teacher/dashboard" element={<TeacherDashboard />} />
              
              {/* Admin login & dashboard */}
              <Route path="/admin/login" element={<AdminLogin />} />
              <Route path="/admin/dashboard" element={<AdminDashboard />} />
              
              {/* Redirects */}
              <Route path="/" element={<Navigate to="/student/login" replace />} />
              
              {/* 404 Route */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </Router>
      </ConfirmProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;

