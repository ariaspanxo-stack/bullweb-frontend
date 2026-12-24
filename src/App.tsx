import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { Toaster } from 'react-hot-toast';
import { useEffect, lazy, Suspense } from 'react';
import { useAuthStore } from '@/store/authStore';
import { homePathFor } from '@/utils/homePath'; // HOTFIX 300
import ProtectedRoute from '@/components/ProtectedRoute';
import { PermissionGuard } from '@/components/PermissionGuard';
import { PlanGuard } from '@/components/PlanGuard'; // LOTE 325: ModuleGuard; LOTE 330: Copiloto pasa a PlanGuard
import Layout from '@/components/layout/Layout';
import { FullPageSpinner } from '@/components/ui/Spinner';

// ── Lazy-loaded pages (code-splitting) ──────────────────────────────────────
const Dashboard       = lazy(() => import('@/pages/Dashboard'));
const Products        = lazy(() => import('@/pages/Products/Products'));
const KDS             = lazy(() => import('@/pages/KDS/KDS'));
const Inventory       = lazy(() => import('@/pages/Inventory'));
const Customers       = lazy(() => import('@/pages/Customers'));
const Campaigns       = lazy(() => import('@/pages/Campaigns'));
const Delivery        = lazy(() => import('@/pages/Delivery'));
const DeliveryMappings = lazy(() => import('@/pages/DeliveryMappings'));
const Reports         = lazy(() => import('@/pages/Reports'));
const Copiloto        = lazy(() => import('@/pages/Copiloto')); // LOTE COPILOTO 1
const Sales           = lazy(() => import('@/pages/Sales/Sales').then(m => ({ default: m.Sales })));

// H187 — E2: deferrals de rutas eager (solo App.tsx las importaba, verificado)
const Login           = lazy(() => import('@/pages/auth/Login'));
const Restaurant      = lazy(() => import('@/pages/Restaurant/Restaurant'));
// HOTFIX 262: gestión de mesas (crear/editar mesas y secciones)
const Tables          = lazy(() => import('@/pages/Tables'));
const Orders          = lazy(() => import('@/pages/Orders'));
const OnlineOrders    = lazy(() => import('@/pages/OnlineOrders'));

const AdminUsers      = lazy(() => import('@/pages/Admin/AdminUsers'));
const RoleMatrix      = lazy(() => import('@/pages/Admin/RoleMatrix'));
const AuditLogPanel   = lazy(() => import('@/pages/Admin/AuditLogPanel'));
const AdminLayout     = lazy(() => import('@/pages/Admin/AdminLayout'));
const AdminDashboard  = lazy(() => import('@/pages/Admin/AdminDashboard'));
const Branches        = lazy(() => import('@/pages/Admin/Branches'));
const Devices         = lazy(() => import('@/pages/Admin/Devices'));
const ApiKeys         = lazy(() => import('@/pages/Admin/ApiKeys'));
const Webhooks        = lazy(() => import('@/pages/Admin/Webhooks'));
const Alerts          = lazy(() => import('@/pages/Admin/Alerts'));
const Settings        = lazy(() => import('@/pages/Admin/Settings').then(m => ({ default: m.default || m.Settings })));
const TipSettingsPanel = lazy(() => import('@/pages/Admin/Settings').then(m => ({ default: m.TipSettingsPanel })));
const Health          = lazy(() => import('@/pages/Admin/Health'));
const UserDetail      = lazy(() => import('@/pages/Admin/UserDetail'));
const Analytics       = lazy(() => import('@/pages/Admin/Analytics'));
const MaintenancePage = lazy(() => import('@/pages/Admin/MaintenancePage'));
const LogsPage        = lazy(() => import('@/pages/Admin/LogsPage'));
const IpBlocklistPage  = lazy(() => import('@/pages/Admin/IpBlocklistPage'));
const EmailPage       = lazy(() => import('@/pages/Admin/EmailPage'));
const BackupPage      = lazy(() => import('@/pages/Admin/BackupPage'));
const SchedulerPage   = lazy(() => import('@/pages/Admin/SchedulerPage'));
const TwoFactorPage   = lazy(() => import('@/pages/Admin/TwoFactorPage'));
const NotificationsPage = lazy(() => import('@/pages/Admin/NotificationsPage'));
const ModulesPage     = lazy(() => import('@/pages/Admin/ModulesPage'));
const SecurityPolicyPage = lazy(() => import('@/pages/Admin/SecurityPolicyPage'));
const RateLimiterPage  = lazy(() => import('@/pages/Admin/RateLimiterPage'));
const DataPrivacyPage  = lazy(() => import('@/pages/Admin/DataPrivacyPage'));
const RBACPage        = lazy(() => import('@/pages/Admin/RBACPage'));
const BrandingPage    = lazy(() => import('@/pages/Admin/BrandingPage'));
const IntegrationsPage = lazy(() => import('@/pages/Admin/IntegrationsPage'));
const ReportBuilderPage = lazy(() => import('@/pages/Admin/ReportBuilderPage'));
const DataImportPage  = lazy(() => import('@/pages/Admin/DataImportPage'));
const MultiTenantPage = lazy(() => import('@/pages/Admin/MultiTenantPage'));
const ApiPlaygroundPage = lazy(() => import('@/pages/Admin/ApiPlaygroundPage'));
const AuditTrailPage  = lazy(() => import('@/pages/Admin/AuditTrailPage'));
const PrintersPage    = lazy(() => import('@/pages/Admin/PrintersPage'));
const TicketTemplatesPage = lazy(() => import('@/pages/Admin/TicketTemplatesPage'));
const PaymentMethodsPage = lazy(() => import('@/pages/Admin/PaymentMethodsPage'));
const MeseroAppPage   = lazy(() => import('@/pages/Admin/MeseroAppPage'));

const CashRegisters   = lazy(() => import('@/pages/CashRegisters'));
const CashPage        = lazy(() => import('@/pages/Cash/CashPage').then(m => ({ default: m.CashPage })));
const Employees       = lazy(() => import('@/pages/Employees'));
const Profile         = lazy(() => import('@/pages/Profile'));
const AppSettings     = lazy(() => import('@/pages/Settings'));
const PrintSettingsPage = lazy(() => import('@/pages/Settings/PrintSettingsPage'));
const PaymentsSettingsPage = lazy(() => import('@/pages/Settings/PaymentsSettingsPage')); // LOTE MP-A
const DeliverySettingsPage = lazy(() => import('@/pages/Settings/DeliverySettingsPage')); // LOTE 314
const LocalSettingsPage    = lazy(() => import('@/pages/Settings/LocalSettingsPage')); // LOTE 324
const ChannelsSettingsPage = lazy(() => import('@/pages/Settings/ChannelsSettingsPage')); // LOTE 324
const KdsSettingsPage      = lazy(() => import('@/pages/Settings/KdsSettingsPage')); // TAREA 335
const TvBoard              = lazy(() => import('@/pages/TvBoard')); // LOTE 324: pantalla de pedidos publica
const AttendanceKiosk = lazy(() => import('@/pages/AttendanceKiosk'));
const AttendanceCheckin = lazy(() => import('@/pages/AttendanceCheckin'));
const KioskPage       = lazy(() => import('@/pages/KioskPage'));
const CartaDigital    = lazy(() => import('@/pages/CartaDigital'));
const CartaPedido     = lazy(() => import('@/pages/CartaPedido')); // HOTFIX 272b
const ReceiptPage     = lazy(() => import('@/pages/ReceiptPage'));
const BoletaPublicaPage = lazy(() => import('@/pages/BoletaPublicaPage')); // LOTE 334-B
const CartaQRPage     = lazy(() => import('@/pages/CartaQRPage'));
const MesaQR          = lazy(() => import('@/pages/MesaQR'));

const MeseroPage          = lazy(() => import('@/pages/mesero/MeseroPage').then(m => ({ default: m.MeseroPage })));
const WaiterLoginPage     = lazy(() => import('@/pages/mesero/WaiterLoginPage').then(m => ({ default: m.WaiterLoginPage })));
const ToastContainer      = lazy(() => import('./components/ToastContainer').then(m => ({ default: m.ToastContainer })));

const SuperAdminLayout       = lazy(() => import('@/pages/superadmin/SuperAdminLayout'));
const SuperAdminDashboard    = lazy(() => import('@/pages/superadmin/SuperAdminDashboard'));
const SuperAdminTenants      = lazy(() => import('@/pages/superadmin/SuperAdminTenants'));
const SuperAdminNewTenant    = lazy(() => import('@/pages/superadmin/SuperAdminNewTenant'));
const SuperAdminLogin        = lazy(() => import('@/pages/superadmin/SuperAdminLogin'));
const SuperAdminPayments     = lazy(() => import('@/pages/superadmin/SuperAdminPayments'));
const SuperAdminConfig      = lazy(() => import('@/pages/superadmin/SuperAdminConfig'));
const SuperAdminPlans       = lazy(() => import('@/pages/superadmin/SuperAdminPlans'));
const SuperAdminActivity    = lazy(() => import('@/pages/superadmin/SuperAdminActivity'));
const SuperAdminEmails      = lazy(() => import('@/pages/superadmin/SuperAdminEmails')); // LOTE-RESEND-DOC
const SuperAdminGemini      = lazy(() => import('@/pages/superadmin/SuperAdminGemini')); // LOTE-GEMINI-USO
const SuperAdminAudit       = lazy(() => import('@/pages/superadmin/SuperAdminAudit'));
const SuperAdminTenantDetail = lazy(() => import('@/pages/superadmin/SuperAdminTenantDetail'));

const LandingPage           = lazy(() => import('@/pages/landing/LandingPage').then(m => ({ default: m.LandingPage })));
const InstallPWA            = lazy(() => import('@/components/pwa/InstallPWA').then(m => ({ default: m.InstallPWA })));
const PwaUpdateNotification = lazy(() => import('@/components/shared/PwaUpdateNotification').then(m => ({ default: m.PwaUpdateNotification })));
const DteConfigPage          = lazy(() => import('@/pages/apps/DteConfigPage'));
const AppsPage               = lazy(() => import('@/pages/Apps/AppsPage'));
const SuperAdminRoute       = lazy(() => import('@/components/admin/SuperAdminRoute').then(m => ({ default: m.SuperAdminRoute })));
const WaiterProtectedRoute  = lazy(() => import('@/components/WaiterProtectedRoute').then(m => ({ default: m.WaiterProtectedRoute })));
const DteDocumentsPage      = lazy(() => import('@/pages/dte/DteDocumentsPage').then(m => ({ default: m.DteDocumentsPage })));
const ForgotPasswordPage    = lazy(() => import('@/pages/auth/ForgotPasswordPage').then(m => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage     = lazy(() => import('@/pages/auth/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })));
const RegisterTenant         = lazy(() => import('@/pages/auth/RegisterTenant'));
const PagoResultado          = lazy(() => import('@/pages/PagoResultado'));
const ChangePasswordPage    = lazy(() => import('@/pages/profile/ChangePasswordPage').then(m => ({ default: m.ChangePasswordPage }))); // HOTFIX 307
const RestaurantProfilePage = lazy(() => import('@/pages/profile/RestaurantProfilePage').then(m => ({ default: m.RestaurantProfilePage })));
const CouponsPage           = lazy(() => import('@/pages/coupons/CouponsPage').then(m => ({ default: m.CouponsPage })));
const PromotionsPage        = lazy(() => import('@/pages/Promotions/PromotionsPage'));
const OnboardingWizard       = lazy(() => import('@/components/OnboardingWizard'));
const Suspended              = lazy(() => import('@/pages/Suspended'));
const Subscription           = lazy(() => import('@/pages/Subscription/Subscription'));
const RenovarPage            = lazy(() => import('@/pages/RenovarPage')); // LOTE 345-B: link de renovacion del correo

// ── Spinner para Suspense ───────────────────────────────────────────────────
function LazyFallback() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-50">
      <div className="text-center">
        <div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        {/* Texto unificado con FullPageSpinner para distinguirlo de otros
            spinners internos y facilitar el diagnóstico de "Cargando..." infinito. */}
        <p className="text-sm text-gray-500">Cargando aplicación...</p>
      </div>
    </div>
  );
}

// ============================================================================
// COMPONENTES PLACEHOLDER
// ============================================================================

function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="text-center">
        <h1 className="text-3xl font-bold text-gray-900 mb-4">{title}</h1>
        <p className="text-gray-500">Esta página será implementada en las siguientes partes</p>
      </div>
    </div>
  );
}

// HOTFIX 300: la raiz lleva a /restaurant, o a /delivery para el Repartidor (sin acceso al POS)
function HomeRedirect() {
  const permissions = useAuthStore((s) => (s.user?.role?.permissions ?? []) as string[]);
  return <Navigate to={homePathFor(permissions)} replace />;
}

function NotFound() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="text-center">
        <h1 className="text-6xl font-bold text-gray-900 mb-4">404</h1>
        <p className="text-xl text-gray-600 mb-8">Página no encontrada</p>
        <a
          href="/dashboard"
          className="inline-flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          Volver al Dashboard
        </a>
      </div>
    </div>
  );
}

// ============================================================================
// COMPONENTE APP
// ============================================================================

// Contenido interno — debe estar dentro de <BrowserRouter> para poder usar useLocation
function AppContent() {
  const { isLoading } = useAuthStore();
  const location = useLocation();

  // Rutas públicas que deben renderizar inmediatamente, sin esperar la verificación de auth.
  // IMPORTANTE: '/' se valida con igualdad exacta, porque startsWith('/') sería true para TODAS las rutas.
  const isPublicRoute =
    ['/register', '/login', '/forgot-password', '/reset-password', '/pago-resultado', '/boleta/', '/renovar'].some((p) =>
      location.pathname.startsWith(p),
    ) || location.pathname === '/';

  // Bloquear SOLO las rutas protegidas mientras se verifica la autenticación inicial.
  // Las rutas públicas (registro, login, etc.) cargan instantáneamente.
  if (isLoading && !isPublicRoute) {
    return <FullPageSpinner label="Cargando aplicación..." />;
  }

  return (
    <Suspense fallback={<LazyFallback />}>
          <Routes>
            {/* Rutas públicas */}
            <Route path="/"        element={<LandingPage />} />
            <Route path="/registro" element={<Navigate to="/register" replace />} />
            <Route path="/register" element={<RegisterTenant />} />
            <Route path="/pago-resultado" element={<PagoResultado />} />
            <Route path="/renovar" element={<RenovarPage />} /> {/* LOTE 345-B */}
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password"  element={<ResetPasswordPage />} />
            <Route path="/subscription"           element={<Subscription />} />
            <Route path="/subscription/success"   element={<Subscription />} />
            <Route path="/subscription/cancelled" element={<Subscription />} />
            <Route path="/suspended" element={<Suspended />} />
            <Route path="/onboarding" element={<OnboardingWizard />} />
            <Route path="/attendance"        element={<AttendanceKiosk />} />
            <Route path="/checkin"            element={<AttendanceCheckin />} />
            <Route path="/kiosk/:slug"         element={<KioskPage />} />          <Route path="/carta"      element={<CartaDigital />} />
            <Route path="/carta/:slug" element={<CartaDigital />} />
            <Route path="/carta/:slug/pedido/:orderId" element={<CartaPedido />} /> {/* HOTFIX 272b */}
            <Route path="/mesa/:slug"  element={<MesaQR />} />
            <Route path="/r/:orderId"  element={<ReceiptPage />} />
            <Route path="/boleta/:folio" element={<BoletaPublicaPage />} /> {/* LOTE 334-B: consulta publica SII */}
            <Route path="/tv/:token"  element={<TvBoard />} /> {/* LOTE 324 */}

            {/* App Mesero — login PWA (sin auth) */}
            <Route path="/mesero/login" element={<WaiterLoginPage />} />

            {/* App Mesero — layout propio (PWA) */}
            <Route
              path="/mesero"
              element={
                <WaiterProtectedRoute>
                  <MeseroPage />
                </WaiterProtectedRoute>
              }
            />

            {/* Rutas protegidas con Layout */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              {/* Redirect raíz a restaurant */}
              <Route index element={<HomeRedirect />} /> {/* HOTFIX 300: Repartidor -> /delivery */}
              
              {/* Dashboard — redirige a restaurant */}
              <Route path="dashboard" element={<Navigate to="/restaurant" replace />} />
              
              {/* Ventas */}
              <Route path="restaurant" element={<PermissionGuard permission="pos.access"><Restaurant /></PermissionGuard>} />
              <Route path="tables" element={<PermissionGuard permission="tables.manage"><Tables /></PermissionGuard>} />
              <Route path="orders"     element={<PermissionGuard permission="pos.access"><Orders /></PermissionGuard>} />
              <Route path="online-orders" element={<PermissionGuard permission="pos.access"><OnlineOrders /></PermissionGuard>} />
              <Route path="sales"      element={<PermissionGuard permission={['sales.view', 'sales.today']}><Sales /></PermissionGuard>} />{/* HOTFIX 302: sales.today = Ventas del dia */}
              
              {/* Redirects para compatibilidad con rutas antiguas */}
              <Route path="pos" element={<Navigate to="/restaurant" replace />} />
              
              {/* Operaciones */}
    
              <Route path="kds"    element={<PermissionGuard permission={['kds.view', 'kitchen.view']}><PlanGuard module="kds"><KDS /></PlanGuard></PermissionGuard>} />
              
              {/* Gestión */}
              <Route path="menu"           element={<Navigate to="/products" replace />} />
              <Route path="products"       element={<PermissionGuard permission="products.view"><Products /></PermissionGuard>} />
              <Route path="inventory"      element={<PermissionGuard permission="inventory.view"><Inventory /></PermissionGuard>} />{/* HOTFIX 305 (B6-20): Básico ve el stock simple; la página limita las pestañas */}
              <Route path="cash-registers" element={<PermissionGuard permission="cash.view"><CashRegisters /></PermissionGuard>} />
              <Route path="caja"           element={<PermissionGuard permission="pos.access"><CashPage /></PermissionGuard>} />
              <Route path="customers"      element={<PermissionGuard permission="customers.view"><PlanGuard><Customers /></PlanGuard></PermissionGuard>} />
              <Route path="campaigns"      element={<PermissionGuard permission="marketing.view"><PlanGuard module="fidelizacion"><Campaigns /></PlanGuard></PermissionGuard>} />
              <Route path="carta-qr"       element={<PermissionGuard permission="marketing.view"><CartaQRPage /></PermissionGuard>} />
              <Route path="delivery"       element={<PermissionGuard permission={['delivery.view', 'delivery.own', 'pos.delivery']}><Delivery /></PermissionGuard>} />
              <Route path="delivery/mappings" element={<PermissionGuard permission="delivery.view"><PlanGuard module="mapeo_delivery"><DeliveryMappings /></PlanGuard></PermissionGuard>} />
              <Route path="employees"      element={<PermissionGuard permission="employees.view"><Employees /></PermissionGuard>} />
              
              {/* Reportes */}
              <Route path="reports"          element={<PermissionGuard permission="reports.view"><Reports /></PermissionGuard>} />
              <Route path="reports/sales"    element={<Navigate to="/reports" replace />} />
              <Route path="reports/analytics" element={<Navigate to="/reports" replace />} />
              <Route path="copiloto"         element={<PermissionGuard permission="settings.manage"><PlanGuard module="copiloto"><Copiloto /></PlanGuard></PermissionGuard>} />{/* LOTE COPILOTO 1; LOTE 330: PlanGuard, solo Full */}
              
              {/* Sistema */}
              <Route path="settings" element={<AppSettings />} />
              <Route path="settings/print" element={<PrintSettingsPage />} />
              <Route path="settings/pagos" element={<PermissionGuard permission="settings.manage"><PaymentsSettingsPage /></PermissionGuard>} /> {/* LOTE MP-A */}
              <Route path="settings/delivery" element={<PermissionGuard permission="settings.manage"><DeliverySettingsPage /></PermissionGuard>} /> {/* LOTE 314 */}
              <Route path="settings/local" element={<PermissionGuard permission="settings.manage"><LocalSettingsPage /></PermissionGuard>} /> {/* LOTE 324 */}
              <Route path="settings/canales" element={<PermissionGuard permission="settings.manage"><ChannelsSettingsPage /></PermissionGuard>} /> {/* LOTE 324 */}
              <Route path="settings/kds" element={<PermissionGuard permission="settings.manage"><KdsSettingsPage /></PermissionGuard>} /> {/* TAREA 335 */}
              <Route path="profile"  element={<Profile />} />
              <Route path="profile/password" element={<ChangePasswordPage />} />{/* HOTFIX 307 */}
              <Route path="profile/restaurant" element={<PermissionGuard permission="settings.manage"><RestaurantProfilePage /></PermissionGuard>} />{/* HOTFIX 306 (B7-02) */}
              <Route path="apps/dte" element={<PermissionGuard permission="billing.config"><PlanGuard module="facturacion"><DteConfigPage /></PlanGuard></PermissionGuard>} />
              <Route path="apps" element={<PermissionGuard permission="apps.view"><AppsPage /></PermissionGuard>} />
              <Route path="dte/documentos" element={<PermissionGuard permission="billing.view"><PlanGuard module="facturacion"><DteDocumentsPage /></PlanGuard></PermissionGuard>} />
              <Route path="coupons" element={<PermissionGuard permission="coupons.view"><PlanGuard feature="coupons"><CouponsPage /></PlanGuard></PermissionGuard>} /> {/* HOTFIX 278: Cupones en BASICO */}
              <Route path="promotions" element={<PermissionGuard permission="products.view"><PromotionsPage /></PermissionGuard>} />

            {/* Administración — usa el Layout principal con Sidebar.tsx */}
            <Route path="admin" element={<PermissionGuard permission={['employees.manage', 'ALL_PERMISSIONS']}><AdminLayout /></PermissionGuard>}>
              <Route index element={<SuperAdminRoute><AdminDashboard /></SuperAdminRoute>} />
              <Route path="users"           element={<AdminUsers />} />
              <Route path="roles"           element={<RBACPage />} />
              <Route path="devices"         element={<SuperAdminRoute><Devices /></SuperAdminRoute>} />
              <Route path="alerts"          element={<SuperAdminRoute><Alerts /></SuperAdminRoute>} />
              <Route path="settings"        element={<SuperAdminRoute><Settings /></SuperAdminRoute>} />
              <Route path="users/:id"       element={<UserDetail />} />
              <Route path="analytics"       element={<SuperAdminRoute><Analytics /></SuperAdminRoute>} />
              <Route path="2fa"             element={<SuperAdminRoute><TwoFactorPage /></SuperAdminRoute>} />
              <Route path="notifications"   element={<SuperAdminRoute><NotificationsPage /></SuperAdminRoute>} />
              <Route path="modules"         element={<SuperAdminRoute><ModulesPage /></SuperAdminRoute>} />
              <Route path="branding"        element={<SuperAdminRoute><BrandingPage /></SuperAdminRoute>} />
              <Route path="license"         element={<Navigate to="/admin" replace />} />
              <Route path="reports"         element={<SuperAdminRoute><ReportBuilderPage /></SuperAdminRoute>} />
              <Route path="printers"        element={<PrintersPage />} />
              <Route path="payment-methods" element={<PaymentMethodsPage />} />
              <Route path="propina"         element={<TipSettingsPanel />} />
              {/* HOTFIX #230: App Mesero incluida en BASICO — sin PlanGuard (la
                  visibilidad del ítem la resuelve hasFeature('waiter') en el
                  Sidebar; el gate backend ya pasó en #229). */}
              <Route path="mesero-app"      element={<MeseroAppPage />} />
              {/* ── Rutas exclusivas SuperAdmin ─────────────────────────────────── */}
              <Route path="audit"           element={<PermissionGuard permission="audit.view"><AuditLogPanel /></PermissionGuard>} />
              <Route path="branches"        element={<SuperAdminRoute><Branches /></SuperAdminRoute>} />
              <Route path="keys"            element={<SuperAdminRoute><ApiKeys /></SuperAdminRoute>} />
              <Route path="webhooks"        element={<SuperAdminRoute><Webhooks /></SuperAdminRoute>} />
              <Route path="health"          element={<SuperAdminRoute><Health /></SuperAdminRoute>} />
              <Route path="maintenance"     element={<SuperAdminRoute><MaintenancePage /></SuperAdminRoute>} />
              <Route path="logs"            element={<SuperAdminRoute><LogsPage /></SuperAdminRoute>} />
              <Route path="ip-blocklist"    element={<SuperAdminRoute><IpBlocklistPage /></SuperAdminRoute>} />
              <Route path="email"           element={<SuperAdminRoute><EmailPage /></SuperAdminRoute>} />
              <Route path="backup"          element={<SuperAdminRoute><BackupPage /></SuperAdminRoute>} />
              <Route path="scheduler"       element={<SuperAdminRoute><SchedulerPage /></SuperAdminRoute>} />
              <Route path="security-policy" element={<SuperAdminRoute><SecurityPolicyPage /></SuperAdminRoute>} />
              <Route path="rate-limiter"    element={<SuperAdminRoute><RateLimiterPage /></SuperAdminRoute>} />
              <Route path="data-privacy"    element={<SuperAdminRoute><DataPrivacyPage /></SuperAdminRoute>} />
              <Route path="rbac"            element={<SuperAdminRoute><RBACPage /></SuperAdminRoute>} />
              <Route path="integrations"    element={<SuperAdminRoute><IntegrationsPage /></SuperAdminRoute>} />
              <Route path="data-import"     element={<SuperAdminRoute><DataImportPage /></SuperAdminRoute>} />
              <Route path="tenants"         element={<SuperAdminRoute><MultiTenantPage /></SuperAdminRoute>} />
              <Route path="api-playground"  element={<SuperAdminRoute><ApiPlaygroundPage /></SuperAdminRoute>} />
              <Route path="audit-trail"     element={<SuperAdminRoute><AuditTrailPage /></SuperAdminRoute>} />
              <Route path="ticket-templates" element={<SuperAdminRoute><TicketTemplatesPage /></SuperAdminRoute>} />
            </Route>
          </Route>

            {/* ── Panel Super Admin ──────────────────────────────────────────── */}
            <Route path="/superadmin/login" element={<SuperAdminLogin />} />
            <Route path="/superadmin" element={<SuperAdminLayout />}>
              <Route index                 element={<SuperAdminDashboard />} />
              <Route path="tenants"        element={<SuperAdminTenants />} />
              <Route path="tenants/new"    element={<SuperAdminNewTenant />} />
              <Route path="tenants/:id"     element={<SuperAdminTenantDetail />} />
              <Route path="activity"       element={<SuperAdminActivity />} />
              <Route path="payments"       element={<SuperAdminPayments />} />
              <Route path="audit"          element={<SuperAdminAudit />} />
              <Route path="correos"        element={<SuperAdminEmails />} />
              <Route path="gemini"         element={<SuperAdminGemini />} />
              <Route path="config"         element={<SuperAdminConfig />} />
              <Route path="planes"         element={<SuperAdminPlans />} />
            </Route>

            {/* 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>

          {/* Notificaciones Toast */}
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 4000,
              style: {
                background: '#fff',
                color: '#333',
                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
                borderRadius: '0.5rem',
                padding: '1rem'
              },
              success: {
                iconTheme: {
                  primary: '#10b981',
                  secondary: '#fff'
                }
              },
              error: {
                iconTheme: {
                  primary: '#ef4444',
                  secondary: '#fff'
                }
              }
            }}
          />

          {/* Sistema Toast Custom para Restaurant */}
          <ToastContainer />

          {/* Banner PWA — instalación en móvil */}
          <InstallPWA />

          {/* Notificación de actualización PWA */}
          <PwaUpdateNotification />
    </Suspense>
  );
}

export default function App() {
  const { loadUser } = useAuthStore();

  // Cargar usuario al iniciar la app si hay token guardado
  useEffect(() => {
    loadUser();
  }, [loadUser]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
