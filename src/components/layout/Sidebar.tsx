import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { useAuthStore } from '@/store/authStore';
import { useStockAlerts } from '@/hooks/useStockAlerts';
import { cargarCuentaQrUnaVez, cuentaQrActual, suscribirCuentaQr } from '@/lib/qrOnlineCount'; // LOTE UX2-QR
import {
  Receipt,
  UtensilsCrossed,
  Package,
  Warehouse,
  LogOut,
  User,
  Users,
  UserCheck,
  BarChart3,
  Mail,
  Megaphone,
  Heart,
  X,
  ShieldCheck,
  Users2,
  FileText,
  ChevronRight,
  LayoutDashboard,
  Building2,
  Monitor,
  Key,
  Webhook,
  MonitorSmartphone,
  HeartPulse,
  BarChart2,
  Lock,
  Database,
  Bell,
  Cpu,
  Paintbrush,
  Plug2,
  CreditCard,
  FileBarChart2,
  Printer,
  Coins,
  Settings2,
  BellRing,
  Smartphone,
  TrendingUp,
  Clock,
  QrCode,
  Tv,
  Receipt as ReceiptIcon,
  Tag,
  Truck,
  Wrench,
  Shield,
  ShoppingBag,
  Percent,
  Sparkles,
  LayoutGrid, // LOTE UX4-ALTA
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsSuperAdmin } from '@/hooks/useIsSuperAdmin';
import { usePlan } from '@/hooks/usePlan';

// ============================================================================
// TIPOS
// ============================================================================

interface SubItem {
  name: string;
  icon: React.ElementType;
  path: string;
  permission?: string | string[];
  openExternal?: boolean;
  /** GATING FASE C — módulo exclusivo del plan TODO ($34.000). */
  planRequired?: 'TODO';
}

interface MenuItem {
  name: string;
  icon: React.ElementType;
  path: string;
  permission?: string | string[];
  badge?: string;
  subItems?: SubItem[];
  superAdminOnly?: boolean;
  /** GATING FASE C — módulo exclusivo del plan TODO ($34.000). */
  planRequired?: 'TODO';
  /** HOTFIX #230 — gate por feature de plan_config (hasFeature). Solo App Mesero. */
  featureRequired?: string;
  /**
   * GATING FASE C (decisión #3) — el item BLOQUEADO-VISIBLE: con plan BASICO
   * el item NO se oculta, se muestra con candado 🔒 y lleva al PlanGuard
   * (la pantalla que VENDE el upgrade — el tab bloqueado es el vendedor).
   */
  visibleLocked?: boolean;
  /** LOTE 325: modulo por local (module_subscriptions). Forzado apagado = oculto aunque sea visibleLocked; forzado encendido = visible aunque el plan no lo incluya. */
  moduleKey?: string;
}

interface MenuSection {
  title: string;
  items: MenuItem[];
  colorClass?: string;
  superAdminOnly?: boolean;
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

// ============================================================================
// CONFIGURACIÓN DEL MENÚ PRINCIPAL
// ============================================================================

const menuSections: MenuSection[] = [
  {
    title: 'Ventas',
    colorClass: 'text-orange-400',
    items: [
      { name: 'Restaurant',       icon: UtensilsCrossed, path: '/restaurant',    permission: 'pos.access'   },
      { name: 'Órdenes',          icon: Receipt,         path: '/orders',        permission: 'pos.access'   },
      { name: 'Pedidos Online',   icon: ShoppingBag,     path: '/online-orders', permission: 'pos.access'   },
      { name: 'Ventas',           icon: TrendingUp,      path: '/sales',         permission: ['sales.view', 'sales.today'] }, // HOTFIX 302
      { name: 'KDS',              icon: Tv,              path: '/kds',           permission: ['kds.view', 'kitchen.view'], /* LOTE 323 (B7-10) */ planRequired: 'TODO', moduleKey: 'kds' },
    ]
  },
  {
    title: 'Gestión',
    colorClass: 'text-sky-400',
    items: [
      {
        name: 'Productos', icon: Package,    path: '/products', permission: 'products.view',
        subItems: [
          { name: 'Inventario', icon: Warehouse, path: '/inventory', permission: 'inventory.view' }, // HOTFIX 305 (B6-20): stock simple en Básico
        ]
      },
      { name: 'Mesas',     icon: LayoutGrid, path: '/tables',   permission: 'tables.manage' }, // LOTE UX4-ALTA: /tables no tenia enlace
      { name: 'Clientes',  icon: Users,     path: '/customers', permission: 'customers.view', planRequired: 'TODO' },
      {
        name: 'Empleados', icon: UserCheck, path: '/employees', permission: 'employees.view',
        subItems: [
          { name: 'Asistencia', icon: Clock, path: '/kiosk/__TENANT__', openExternal: true, permission: 'employees.view', planRequired: 'TODO' },
        ]
      },
    ]
  },
  {
    title: 'Canales',
    colorClass: 'text-emerald-400',
    items: [
      // Apps de delivery (Uber Eats, PedidosYa, etc.) ocultas temporalmente del menú.
      // El acceso directo a Facturación SII (DTE) se mantiene en la sección "Análisis".
      // { name: 'Apps',         icon: Smartphone,        path: '/apps',             permission: 'apps.view'      },
      // HOTFIX #230: App Mesero incluida en BASICO — gate por feature plan_config
      // (hasFeature('waiter'), decisión #229) en vez del plan-string TODO.
      { name: 'App Mesero',      icon: MonitorSmartphone, path: '/admin/mesero-app', permission: 'apps.view', badge: 'Nuevo', featureRequired: 'waiter' },
      { name: 'Mapeo Delivery',  icon: Truck,             path: '/delivery/mappings', permission: 'delivery.view', planRequired: 'TODO', moduleKey: 'mapeo_delivery' },
      // HOTFIX 300: el Repartidor (delivery.own) entra a sus repartos asignados
      { name: 'Repartos',        icon: Truck,             path: '/delivery',          permission: ['delivery.own', 'delivery.view', 'pos.delivery'] }, // LOTE 323 (B7-10): Cajero con pos.delivery de locales antiguos
      { name: 'Fidelización', icon: Heart,             path: '/campaigns',        permission: 'marketing.view', planRequired: 'TODO', visibleLocked: true, moduleKey: 'fidelizacion' },
      { name: 'Carta QR',    icon: QrCode,            path: '/carta-qr',         permission: 'marketing.view' },
      // HOTFIX 278: Cupones incluidos en BASICO — gate por feature plan_config (hasFeature('coupons'))
      { name: 'Cupones',     icon: Tag,               path: '/coupons',          permission: 'coupons.view', featureRequired: 'coupons' },
      { name: 'Promociones', icon: Percent,           path: '/promotions',       permission: 'products.view', badge: 'Nuevo' },
    ]
  },
  {
    title: 'Análisis',
    colorClass: 'text-orange-400',
    items: [
      { name: 'Reportes',       icon: BarChart3,    path: '/reports',        permission: 'reports.view'   },
      { name: 'Copiloto',       icon: Sparkles,     path: '/copiloto',       permission: 'settings.manage', badge: 'Nuevo', planRequired: 'TODO', moduleKey: 'copiloto' }, // LOTE COPILOTO 1; LOTE 330: solo Full
      { name: 'Boletas DTE',    icon: ReceiptIcon,  path: '/dte/documentos', permission: 'billing.view', planRequired: 'TODO', moduleKey: 'facturacion' }, // LOTE 334-B
      { name: 'Facturación',    icon: FileText,     path: '/apps/dte',       permission: 'billing.config', planRequired: 'TODO', moduleKey: 'facturacion' }, // LOTE 334-B: Config > Facturacion
    ]
  },
  {
    title: 'Plan',
    colorClass: 'text-indigo-400',
    items: [
      { name: 'Suscripción', icon: CreditCard, path: '/subscription' },
    ]
  },
];

// ============================================================================
// MENÚ ADMIN — secciones del panel de administración
// ============================================================================

const adminSections: MenuSection[] = [
  {
    title: 'General',
    superAdminOnly: true,
    items: [
      { name: 'Resumen',    icon: LayoutDashboard, path: '/admin'            },
      { name: 'Analíticas', icon: BarChart2,        path: '/admin/analytics' },
    ]
  },
  {
    title: 'Identidad',
    items: [
      { name: 'Usuarios',    icon: Users2,      path: '/admin/users'    },
      { name: 'Roles',       icon: ShieldCheck, path: '/admin/roles'    },
      // Sucursales: solo plan Enterprise — oculto para cliente mensual estándar
      { name: 'Dispositivos',icon: Monitor,     path: '/admin/devices', superAdminOnly: true  },
    ]
  },
  {
    title: 'Seguridad',
    superAdminOnly: true,
    items: [
      { name: '2FA', icon: Lock, path: '/admin/2fa' },
    ]
  },
  {
    title: 'Sistema',
    superAdminOnly: true,
    items: [
      { name: 'Config',         icon: Settings2, path: '/admin/settings'      },
      // Estado, Email y Backups son técnicos — ocultos
      { name: 'Notificaciones', icon: Bell,       path: '/admin/notifications' },
      { name: 'Alertas',        icon: BellRing,   path: '/admin/alerts'        },
      { name: 'Branding',       icon: Paintbrush, path: '/admin/branding'      },
    ]
  },
  {
    title: 'Negocio',
    items: [
      { name: 'Medios de Pago', icon: CreditCard,    path: '/admin/payment-methods' },
      { name: 'Propina',       icon: Coins,         path: '/admin/propina'        },
      { name: 'Impresoras',    icon: Printer,       path: '/admin/printers'      },
      { name: 'Impresión',     icon: Printer,       path: '/settings/print'      },
      { name: 'Reportes',      icon: FileBarChart2, path: '/admin/reports',       superAdminOnly: true },
      // Integraciones y Webhooks son avanzados — ocultos
      { name: 'Módulos',       icon: Cpu,           path: '/admin/modules',       superAdminOnly: true },
      { name: 'App Mesero',    icon: MonitorSmartphone, path: '/admin/mesero-app', badge: 'Nuevo' },
    ]
  },
  {
    title: 'Cumplimiento',
    items: [
      { name: 'Auditoría', icon: FileText, path: '/admin/audit', permission: 'audit.view' },
    ]
  },
  {
    title: 'Infraestructura',
    superAdminOnly: true,
    items: [
      { name: 'Health',        icon: HeartPulse, path: '/admin/health'          },
      { name: 'Logs',          icon: FileText,   path: '/admin/logs'            },
      { name: 'Backup',        icon: Database,   path: '/admin/backup'          },
      { name: 'Scheduler',     icon: Clock,      path: '/admin/scheduler'       },
      { name: 'Mantenimiento', icon: Wrench,     path: '/admin/maintenance'     },
      { name: 'Rate Limiter',  icon: BarChart2,  path: '/admin/rate-limiter'    },
      { name: 'IP Blocklist',  icon: Shield,     path: '/admin/ip-blocklist'    },
      { name: 'Seg. Policy',   icon: Lock,       path: '/admin/security-policy' },
      { name: 'Email SMTP',    icon: Mail,       path: '/admin/email'           },
    ]
  },
  {
    title: 'Desarrollo',
    superAdminOnly: true,
    items: [
      { name: 'API Keys',       icon: Key,      path: '/admin/keys'          },
      { name: 'Webhooks',       icon: Webhook,  path: '/admin/webhooks'      },
      { name: 'API Playground', icon: Monitor,  path: '/admin/api-playground'},
      { name: 'Integraciones',  icon: Plug2,    path: '/admin/integrations'  },
      { name: 'Audit Trail',    icon: FileText, path: '/admin/audit-trail'   },
    ]
  },
  {
    title: 'Datos Avanzados',
    superAdminOnly: true,
    items: [
      { name: 'Data Import',      icon: Database,   path: '/admin/data-import'      },
      { name: 'Privacidad',       icon: Lock,       path: '/admin/data-privacy'     },
      { name: 'Multi-Tenant',     icon: Building2,  path: '/admin/tenants'          },
      { name: 'Sucursales',       icon: Building2,  path: '/admin/branches'         },
      { name: 'Ticket Templates', icon: Printer,    path: '/admin/ticket-templates' },
      { name: 'RBAC Avanzado',    icon: ShieldCheck,path: '/admin/rbac'             },
    ]
  },
];

// ============================================================================
// COMPONENTE SIDEBAR
// ============================================================================

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const location  = useLocation();
  const navigate  = useNavigate();
  const [adminOpen, setAdminOpen] = useState(false);
  const { user, logout } = useAuthStore();
  const { lowStockCount } = useStockAlerts();
  const isSuperAdmin = useIsSuperAdmin();

  // ── Badge contador pedidos QR pendientes ─────────────────────────────────
  // LOTE UX2-QR: sin sondeo cada 30 s: una peticion por carga del panel y despues la actualiza el aviso QR por socket
  const [pendingQrCount, setPendingQrCount] = useState(cuentaQrActual);
  useEffect(() => {
    const quitar = suscribirCuentaQr(setPendingQrCount);
    setPendingQrCount(cuentaQrActual());
    void cargarCuentaQrUnaVez();
    return quitar;
  }, []);

  const isAdminSection = location.pathname.startsWith('/admin');

  // Permisos del usuario actual
  const userPermissions = (user?.role?.permissions ?? []) as string[];
  const isAdmin = userPermissions.includes('ALL_PERMISSIONS');

  /** Verifica si el usuario puede ver un item según su permiso requerido */
  const canSee = (permission?: string | string[]): boolean => {
    if (!permission) return true;
    if (isAdmin) return true;
    if (Array.isArray(permission)) return permission.some(p => userPermissions.includes(p));
    return userPermissions.includes(permission);
  };

  // ── GATING FASE C — el plan del tenant filtra los ítems TODO-only ──────────
  // Grandfathered (STARTER/PRO/ENTERPRISE/null → TODO) no notan nada.
  // HOTFIX #230: además hasFeature — gate por feature de plan_config para los
  // ítems migrados (SOLO App Mesero en este hotfix; el resto sigue plan-string).
  const { isBasico, hasFeature, moduleState } = usePlan();

  /** true si el plan del usuario permite el item (BASICO no ve planRequired:'TODO') */
  const planAllows = (item: { planRequired?: 'TODO'; featureRequired?: string; moduleKey?: string }): boolean => {
    // LOTE 325: con fila del modulo manda la fila (encendido = visible aunque el plan no lo incluya).
    if (item.moduleKey) { const ms = moduleState(item.moduleKey); const st = ms?.state; if (st === 'on') return true; if (st === 'off') return false; if (ms && ms.enabled === false && item.moduleKey === 'facturacion') return false; } // LOTE 334-B: facturacion sin fila = apagada
    // HOTFIX #230: item con gate por feature (plan_config) — visible si el plan
    // incluye la feature (TODO/grandfathered siempre true por el fallback del hook).
    if (item.featureRequired) return hasFeature(item.featureRequired);
    return !isBasico || item.planRequired !== 'TODO';
  };

  /** Filtra las secciones del menú según los permisos y el plan del usuario.
   *  Excepción vendedor (decisión #3): visibleLocked se mantiene con candado 🔒. */
  const visibleSections = menuSections
    .map(section => ({
      ...section,
      items: section.items
        .filter(item => canSee(item.permission) && !(item.moduleKey && moduleState(item.moduleKey)?.state === 'off') && (planAllows(item) || item.visibleLocked === true))
        .map(item => ({
          ...item,
          subItems: item.subItems?.filter(sub => canSee(sub.permission) && planAllows(sub)),
        })),
    }))
    .filter(section => section.items.length > 0);

  const handleAdminNav = (path: string) => {
    navigate(path);
    setAdminOpen(false);
    if (window.innerWidth < 1024) onClose();
  };

  return (
    <>
      {/* Overlay mobile */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Panel admin deslizante */}
      {adminOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
            onClick={() => setAdminOpen(false)}
          />
          <div className="fixed left-0 top-0 h-full w-72 bg-gray-950 border-r border-white/5 z-[60] flex flex-col shadow-2xl overflow-hidden">
            {/* Header panel admin */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/5 bg-gray-900/60">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-brand-500/10 rounded-lg flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4 text-brand-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Panel Admin</p>
                  <p className="text-xs text-gray-400">Enterprise</p>
                </div>
              </div>
              <button
                onClick={() => setAdminOpen(false)}
                className="p-1.5 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-white/5 text-gray-400 hover:text-white transition-colors"
                aria-label="Cerrar panel admin"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Nav del panel admin */}
            <nav className="flex-1 overflow-y-auto py-4 px-3">
              <div className="space-y-5">
                {adminSections
                  .filter(s => (!s.superAdminOnly || isSuperAdmin) && s.items.some(i => (!i.superAdminOnly || isSuperAdmin) && canSee(i.permission)))
                  .map(section => (
                  <div key={section.title}>
                    <p className="px-2 mb-1.5 text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
                      {section.title}
                    </p>
                    <div className="space-y-0.5">
                      {section.items
                        .filter(item => (!item.superAdminOnly || isSuperAdmin) && canSee(item.permission))
                        .map(item => {
                        const Icon    = item.icon;
                        const active  = location.pathname === item.path ||
                                        (item.path === '/admin' && location.pathname === '/admin');
                        return (
                          <button
                            key={item.path}
                            onClick={() => handleAdminNav(item.path)}
                            className={cn(
                              'w-full flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg text-sm transition-colors text-left', // LOTE UX4-B (#11)
                              active
                                ? 'bg-brand-500/10 text-brand-400 ring-1 ring-inset ring-brand-500/20'
                                : 'text-gray-400 hover:bg-white/5 hover:text-white'
                            )}
                          >
                            <Icon className="w-4 h-4 flex-shrink-0" />
                            <span className="flex-1">{item.name}</span>
                            {item.badge && (
                              <span className="bg-brand-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold leading-none flex-shrink-0">
                                {item.badge}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </nav>

            {/* Footer panel admin */}
            <div className="px-4 py-3 border-t border-white/5">
              <button
                onClick={() => { handleAdminNav('/dashboard'); }}
                className="w-full flex items-center gap-2 px-3 py-2 min-h-[44px] rounded-lg text-xs text-gray-500 hover:text-white hover:bg-white/5 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5 rotate-180" />
                Volver al sistema
              </button>
            </div>
          </div>
        </>
      )}

      {/* Sidebar principal */}
      <aside
        className={cn(
          'fixed lg:static inset-y-0 left-0 z-50',
          'w-[220px] bg-gray-950 border-r border-white/5',
          'transform transition-transform duration-300 ease-in-out',
          'flex flex-col',
          isOpen ? 'translate-x-0' : '-translate-x-full lg:hidden' // LOTE UX2-POS (H03): oculto tambien desde 1024 px
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/5">
          <div className="flex items-center gap-2.5 px-4 py-3 flex-1">
            <div className="flex items-center gap-2">
              <img
                src="/logo-bullweb-white.png"
                alt="BullWeb Chile"
                className="h-9 w-9 rounded-xl object-contain flex-shrink-0"
              />
              <div className="leading-tight">
                <span className="text-white font-bold text-sm">BullWeb</span>
                <p className="text-xs text-gray-500">Chile</p>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="lg:hidden p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center hover:bg-white/10 rounded-lg transition-colors flex-shrink-0 mr-2"
            aria-label="Cerrar menú"
          >
            <X className="h-5 w-5 text-white/60" />
          </button>
        </div>

        {/* Navegación */}
        <nav className="flex-1 overflow-y-auto py-1 px-1 [&::-webkit-scrollbar]:w-0">
          <div>
            {visibleSections.map((section, sIdx) => (
              <div key={section.title}>
                <div className={cn('px-3 mb-1', sIdx === 0 ? 'pt-3' : 'mt-6')}>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-600 whitespace-nowrap">
                    {section.title}
                  </p>
                </div>
                <div className="space-y-1 px-1">
                  {section.items.map((item) => {
                    const Icon        = item.icon;
                    const isActive    = location.pathname === item.path;
                    const hasChildren = !!item.subItems?.length;
                    const childActive = item.subItems?.some(s => location.pathname === s.path) ?? false;
                    return (
                      <div key={item.path}>
                        <Link
                          to={item.path}
                          onClick={() => { if (window.innerWidth < 1024) onClose(); }}
                          className={cn(
                            'flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg', // LOTE UX4-B (#11): 44 px
                            'text-sm transition-colors',
                            isActive || childActive
                              ? 'bg-brand-500/10 text-brand-400 ring-1 ring-inset ring-brand-500/20'
                              : 'text-gray-400 hover:text-white hover:bg-white/5'
                          )}
                        >
                          <Icon className="w-4 h-4 flex-shrink-0" />
                          <span className="flex-1 truncate">{item.name}</span>
                          {item.badge && (
                            <span className="bg-brand-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-semibold leading-none flex-shrink-0">
                              {item.badge}
                            </span>
                          )}
                          {/* GATING FASE C — candado vendedor del item bloqueado-visible */}
                          {isBasico && item.visibleLocked && !planAllows(item) && (
                            <Lock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" aria-label="Disponible en plan Full" />
                          )}
                          {item.path === '/online-orders' && pendingQrCount > 0 && (
                            <span data-testid="badge-pedidos-qr" className="bg-red-600 text-white text-xs font-bold px-1.5 py-0.5 rounded-full leading-none flex-shrink-0 animate-pulse">
                              {pendingQrCount > 9 ? '9+' : pendingQrCount}
                            </span>
                          )}
                        </Link>
                        {hasChildren && (
                          <div className="mt-0.5 ml-4 pl-3 border-l border-white/5 space-y-0.5">
                            {item.subItems!.map(sub => {
                              const SubIcon     = sub.icon;
                              const resolvedPath = sub.path.replace('__TENANT__', user?.tenantId ?? '');
                              const isSubActive = !sub.openExternal && location.pathname === sub.path;
                              if (sub.openExternal) {
                                return (
                                  <button
                                    key={sub.path}
                                    type="button"
                                    onClick={() => { window.open(resolvedPath, '_blank'); if (window.innerWidth < 1024) onClose(); }}
                                    className={cn(
                                      'flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg w-full', // LOTE UX4-B (#11)
                                      'text-sm transition-colors',
                                      'text-gray-400 hover:text-white hover:bg-white/5'
                                    )}
                                  >
                                    <SubIcon className="w-4 h-4 flex-shrink-0" />
                                    <span>{sub.name}</span>
                                  </button>
                                );
                              }
                              return (
                                <Link
                                  key={sub.path}
                                  to={sub.path}
                                  onClick={() => window.innerWidth < 1024 && onClose()}
                                  className={cn(
                                    'flex items-center gap-3 px-3 py-2 min-h-[44px] rounded-lg', // LOTE UX4-B (#11): 44 px
                                    'text-sm transition-colors',
                                    isSubActive
                                      ? 'bg-brand-500/10 text-brand-400 ring-1 ring-inset ring-brand-500/20'
                                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                                  )}
                                >
                                  <SubIcon className="w-4 h-4 flex-shrink-0" />
                                  <span>{sub.name}</span>
                                  {/* Badge rojo para stock bajo en Inventario */}
                                  {sub.path === '/inventory' && lowStockCount > 0 && (
                                    <span className="ml-auto bg-red-600 text-white text-xs font-bold px-1.5 py-0.5 rounded-full leading-none">
                                      {lowStockCount > 9 ? '9+' : lowStockCount}
                                    </span>
                                  )}
                                </Link>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>

        {/* Card usuario */}
        {user && (
          <div className="border-t border-white/10 p-3 space-y-1">
            {/* Links rápidos */}
            <div className="grid grid-cols-2 gap-1 px-1 pb-1">
              <Link
                to="/profile"
                onClick={() => window.innerWidth < 1024 && onClose()}
                className="flex items-center justify-center gap-1.5 text-xs text-gray-500 hover:text-white py-1.5 min-h-[44px] rounded-lg hover:bg-white/5 transition-colors"
              >
                <User className="w-3.5 h-3.5" />
                Perfil
              </Link>
              {isAdmin && (
              <Link
                to="/settings"
                onClick={() => window.innerWidth < 1024 && onClose()}
                className="flex items-center justify-center gap-1.5 text-xs text-gray-500 hover:text-white py-1.5 min-h-[44px] rounded-lg hover:bg-white/5 transition-colors"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Config
              </Link>
              )}
              {isAdmin && (
              <Link
                to="/profile/restaurant"
                onClick={() => window.innerWidth < 1024 && onClose()}
                className="flex items-center justify-center gap-1.5 text-xs text-gray-500 hover:text-white py-1.5 min-h-[44px] rounded-lg hover:bg-white/5 transition-colors"
              >
                <Building2 className="w-3.5 h-3.5" />
                Local
              </Link>
              )}
              <button
                onClick={() => logout()}
                className="col-span-2 flex items-center justify-center gap-1.5 text-xs text-red-400/70 hover:text-red-400 py-1.5 min-h-[44px] rounded-lg hover:bg-red-500/10 transition-colors border border-red-500/10"
              >
                <LogOut className="w-3.5 h-3.5" />
                Cerrar sesión
              </button>
            </div>
            {/* Info usuario */}
            <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl bg-white/5">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-brand-400 to-brand-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 ring-2 ring-brand-500/30">
                {user.name?.[0]?.toUpperCase() ?? 'U'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-white text-xs font-semibold leading-tight break-words">{user.name ?? 'Usuario'}</p>
                <p className="text-gray-500 text-[10px] truncate leading-tight">{user.role?.name ?? 'Sin rol'}</p>
              </div>
              <div className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0 ring-2 ring-emerald-400/30" />
            </div>
          </div>
        )}

        {/* Botón Administración — solo visible para admins */}
        {(isAdmin || userPermissions.includes('employees.manage')) && (
        <div className="px-3 pb-4 pt-1 border-t border-white/10">
          <button
            onClick={() => setAdminOpen(true)}
            className={cn(
              'w-full flex items-center justify-between gap-3 px-4 py-2 min-h-[44px] rounded-xl', // LOTE UX4-B (#11): Administracion a 44 px
              'text-sm font-semibold transition-colors',
              isAdminSection
                ? 'bg-brand-500/10 text-brand-400 ring-1 ring-inset ring-brand-500/20'
                : 'text-gray-400 hover:bg-white/5 hover:text-white'
            )}
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-4 w-4 flex-shrink-0 text-brand-400" />
              <span>Administración</span>
            </div>
            <ChevronRight className="h-4 w-4 opacity-60" />
          </button>
        </div>
        )}
      </aside>
    </>
  );
}
