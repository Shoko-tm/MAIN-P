import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { AuthProvider } from './context/AuthContext';
import { SubjectsProvider } from './context/SubjectsContext';
import { VariantCartProvider } from './context/VariantCartContext';
import { AdminPage } from './pages/AdminPage';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { BankPage } from './pages/BankPage';
import { BuilderPage } from './pages/BuilderPage';
import { ExamPage } from './pages/ExamPage';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { ProgressPage } from './pages/ProgressPage';

export function AppShell() {
  return (
    <AuthProvider>
      <SubjectsProvider>
        <VariantCartProvider>
          <div className="app-shell min-h-screen bg-slate-50 text-slate-900">
            <Navbar />
            <main>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/bank" element={<BankPage />} />
                <Route path="/builder" element={<BuilderPage />} />
                <Route path="/v/:code" element={<ExamPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/progress" element={<ProgressPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="*" element={<Navigate to="/bank" replace />} />
              </Routes>
            </main>
          </div>
        </VariantCartProvider>
      </SubjectsProvider>
    </AuthProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
