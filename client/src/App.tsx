import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
} from "react-router-dom";
import { Layout } from "./components/Layout";
import { LoadingState } from "./components/StateBlocks";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AuditLedger } from "./pages/AuditLedger";
import { Dashboard } from "./pages/Dashboard";
import { DeploymentDetail } from "./pages/DeploymentDetail";
import { Login } from "./pages/Login";
import { NewDeployment } from "./pages/NewDeployment";

function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="w-full max-w-sm">
          <LoadingState message="Checking session..." />
        </div>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Outlet />;
}

function PublicOnly() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="w-full max-w-sm">
          <LoadingState message="Checking session..." />
        </div>
      </div>
    );
  }
  if (user) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<PublicOnly />}>
            <Route path="/login" element={<Login mode="login" />} />
            <Route path="/register" element={<Login mode="register" />} />
          </Route>

          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/deployments/new" element={<NewDeployment />} />
              <Route path="/deployments/:id" element={<DeploymentDetail />} />
              <Route path="/audit" element={<AuditLedger />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
export default App;
