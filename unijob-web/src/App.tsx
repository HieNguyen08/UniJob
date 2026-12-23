import { lazy, Suspense, useEffect, type ReactElement } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from '@/store/authStore';

// Layout
import ErrorBoundary from '@/components/ErrorBoundary';
import Layout from '@/components/layout/Layout';

// Pages: only the landing page is in the entry bundle, the others load on first visit
import Home from '@/pages/Home';
const Login = lazy(() => import('@/pages/Login'));
const JobList = lazy(() => import('@/pages/JobList'));
const JobDetail = lazy(() => import('@/pages/JobDetail'));
const CreateJob = lazy(() => import('@/pages/CreateJob'));
const Profile = lazy(() => import('@/pages/Profile'));
const MyJobs = lazy(() => import('@/pages/MyJobs'));
const MyJobCandidates = lazy(() => import('@/pages/MyJobCandidates'));
const MyJobAcceptance = lazy(() => import('@/pages/MyJobAcceptance'));
const CVExport = lazy(() => import('@/pages/CVExport'));
const JobSearch = lazy(() => import('@/pages/JobSearch'));
const NotFound = lazy(() => import('@/pages/NotFound'));
const Payment = lazy(() => import('@/pages/Payment'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

function Spinner({ className }: { className: string }) {
  return (
    <div className={`flex items-center justify-center ${className}`}>
      <div className="text-center">
        <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-[var(--color-border)] border-t-[var(--color-primary)]" />
        <p className="text-sm text-[var(--color-muted-foreground)]">Đang tải...</p>
      </div>
    </div>
  );
}

/** Suspends inside the layout, so the header stays while a page chunk loads. */
function Page({ children }: { children: ReactElement }) {
  return <Suspense fallback={<Spinner className="min-h-[60vh]" />}>{children}</Suspense>;
}

function ProtectedRoute({ children }: { children: ReactElement }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function PublicOnlyRoute({ children }: { children: ReactElement }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

function AppRoutes() {
  const initialize = useAuthStore((state) => state.initialize);
  const isLoading = useAuthStore((state) => state.isLoading);

  useEffect(() => {
    const unsubscribe = initialize();
    return unsubscribe;
  }, [initialize]);

  if (isLoading) return <Spinner className="min-h-screen" />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<PublicOnlyRoute><Page><Login /></Page></PublicOnlyRoute>} />
        <Route path="/jobs" element={<Page><JobList /></Page>} />
        <Route path="/search" element={<Page><JobSearch /></Page>} />
        <Route path="/jobs/:id" element={<Page><JobDetail /></Page>} />
        <Route path="/jobs/:id/payment" element={<ProtectedRoute><Page><Payment /></Page></ProtectedRoute>} />
        <Route path="/create-job" element={<ProtectedRoute><Page><CreateJob /></Page></ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute><Page><Profile /></Page></ProtectedRoute>} />
        <Route path="/profile/:userId" element={<ProtectedRoute><Page><Profile /></Page></ProtectedRoute>} />
        <Route path="/dashboard" element={<ProtectedRoute><Page><MyJobs /></Page></ProtectedRoute>} />
        <Route path="/my-jobs" element={<ProtectedRoute><Page><MyJobs /></Page></ProtectedRoute>} />
        <Route path="/my-jobs/candidates" element={<ProtectedRoute><Page><MyJobCandidates /></Page></ProtectedRoute>} />
        <Route path="/my-jobs/acceptance" element={<ProtectedRoute><Page><MyJobAcceptance /></Page></ProtectedRoute>} />
        <Route path="/cv-export" element={<ProtectedRoute><Page><CVExport /></Page></ProtectedRoute>} />
        <Route path="*" element={<Page><NotFound /></Page>} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}
