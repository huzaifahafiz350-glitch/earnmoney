import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { PageLoader } from "./components/ui";
import { DashboardLayout } from "./layouts/DashboardLayout";
import { PublicLayout } from "./layouts/PublicLayout";
import ContentPage from "./pages/public/ContentPage";
import Home from "./pages/public/Home";
import { ForgotPassword, Login, Register } from "./pages/public/Auth";
import Packages from "./pages/public/Packages";
import Faq from "./pages/public/Faq";
import Contact from "./pages/public/Contact";

// Dashboard & admin are code-split so the public site stays light.
const Overview = lazy(() => import("./pages/dashboard/Overview"));
const Ads = lazy(() => import("./pages/dashboard/Ads"));
const Membership = lazy(() => import("./pages/dashboard/Membership"));
const Wallet = lazy(() => import("./pages/dashboard/Wallet"));
const Withdrawals = lazy(() => import("./pages/dashboard/Withdrawals"));
const Notifications = lazy(() => import("./pages/dashboard/Notifications"));
const Support = lazy(() => import("./pages/dashboard/Support"));
const TicketDetail = lazy(() => import("./pages/dashboard/Support").then((m) => ({ default: m.TicketDetail })));
const Profile = lazy(() => import("./pages/dashboard/Profile"));
const AdminRoutes = lazy(() => import("./pages/admin/AdminRoutes"));

function NotFound() {
  return <div className="mx-auto max-w-lg px-4 py-24 text-center"><p className="text-6xl font-black text-brand-500">404</p><p className="mt-3 text-slate-500">This page doesn't exist.</p></div>;
}

export default function App() {
  return (
    <Suspense fallback={<div className="p-8"><PageLoader /></div>}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Home />} />
          <Route path="about" element={<ContentPage slug="about" />} />
          <Route path="how-it-works" element={<ContentPage slug="how-it-works" />} />
          <Route path="advertisers" element={<ContentPage slug="advertisers" />} />
          <Route path="privacy" element={<ContentPage slug="privacy" />} />
          <Route path="terms" element={<ContentPage slug="terms" />} />
          <Route path="refund" element={<ContentPage slug="refund" />} />
          <Route path="responsible-rewards" element={<ContentPage slug="responsible-rewards" />} />
          <Route path="packages" element={<Packages />} />
          <Route path="faq" element={<Faq />} />
          <Route path="contact" element={<Contact />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="dashboard" element={<DashboardLayout />}>
          <Route index element={<Overview />} />
          <Route path="ads" element={<Ads />} />
          <Route path="membership" element={<Membership />} />
          <Route path="wallet" element={<Wallet />} />
          <Route path="withdrawals" element={<Withdrawals />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="support" element={<Support />} />
          <Route path="support/:id" element={<TicketDetail />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route path="admin/*" element={<AdminRoutes />} />
      </Routes>
    </Suspense>
  );
}
