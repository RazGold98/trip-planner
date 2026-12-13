import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { LandingPage } from './landing/LandingPage';
import { HomePage } from './pages/HomePage';
import { EditTripPage, NewTripPage } from './pages/NewTripPage';
import { TripPage } from './pages/TripPage';
import { TripWizardPage } from './pages/TripWizardPage';

export function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <HomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/trips/new"
        element={
          <ProtectedRoute>
            <NewTripPage />
          </ProtectedRoute>
        }
      />
      {/* Preview of the new-trip wizard while it is built (development only; removed in stage 4). */}
      {import.meta.env.DEV && (
        <Route
          path="/trips/new/wizard"
          element={
            <ProtectedRoute>
              <TripWizardPage />
            </ProtectedRoute>
          }
        />
      )}
      <Route
        path="/trips/:id/edit"
        element={
          <ProtectedRoute>
            <EditTripPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/trips/:id"
        element={
          <ProtectedRoute>
            <TripPage />
          </ProtectedRoute>
        }
      />
      <Route path="/login" element={<LandingPage />} />
      <Route path="/register" element={<LandingPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
