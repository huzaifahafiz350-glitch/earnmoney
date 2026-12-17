import { Route, Routes } from "react-router";
import { AdminLayout, RequirePerm } from "../../layouts/AdminLayout";
import { AdViews, Ads, Campaigns, Packages } from "./Catalog";
import AdminDashboard from "./Dashboard";
import { Expenses, Payments, Rewards, Transactions, Wallets, Withdrawals } from "./Finance";
import AdminLogin from "./Login";
import Reports from "./Reports";
import { Audit, Content, Fraud, Gateways, Notifications, Referrals, Roles, Security, Settings, Support } from "./System";
import Users, { UserDetail } from "./Users";

const P = (perm: string, el: React.ReactNode) => <RequirePerm perm={perm}>{el}</RequirePerm>;

export default function AdminRoutes() {
  return (
    <Routes>
      <Route path="login" element={<AdminLogin />} />
      <Route element={<AdminLayout />}>
        <Route index element={P("dashboard.view", <AdminDashboard />)} />
        <Route path="reports" element={P("reports.view", <Reports />)} />
        <Route path="users" element={P("users.view", <Users />)} />
        <Route path="users/:id" element={P("users.view", <UserDetail />)} />
        <Route path="support" element={P("support.manage", <Support />)} />
        <Route path="notifications" element={P("notifications.send", <Notifications />)} />
        <Route path="fraud" element={P("fraud.review", <Fraud />)} />
        <Route path="packages" element={P("packages.manage", <Packages />)} />
        <Route path="campaigns" element={P("campaigns.manage", <Campaigns />)} />
        <Route path="ads" element={P("ads.manage", <Ads />)} />
        <Route path="ad-views" element={P("ad_history.view", <AdViews />)} />
        <Route path="rewards" element={P("rewards.review", <Rewards />)} />
        <Route path="withdrawals" element={P("withdrawals.view", <Withdrawals />)} />
        <Route path="payments" element={P("payments.view", <Payments />)} />
        <Route path="transactions" element={P("transactions.view", <Transactions />)} />
        <Route path="wallets" element={P("transactions.view", <Wallets />)} />
        <Route path="expenses" element={P("expenses.manage", <Expenses />)} />
        <Route path="content" element={P("content.manage", <Content />)} />
        <Route path="referrals" element={P("referrals.manage", <Referrals />)} />
        <Route path="gateways" element={P("gateway.manage", <Gateways />)} />
        <Route path="settings" element={P("settings.manage", <Settings />)} />
        <Route path="security" element={P("security.manage", <Security />)} />
        <Route path="roles" element={P("admins.manage", <Roles />)} />
        <Route path="audit" element={P("audit.view", <Audit />)} />
      </Route>
    </Routes>
  );
}
