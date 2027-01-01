export type Locale = 'en' | 'ar' | 'es';

export const LOCALES: Array<{ code: Locale; label: string; nativeLabel: string; dir: 'ltr' | 'rtl' }> = [
  { code: 'en', label: 'EN', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ar', label: 'AR', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'es', label: 'ES', nativeLabel: 'Español', dir: 'ltr' },
];

const EN = {
  // Landing
  'nav.trustBoundaries': 'Trust Boundaries',
  'nav.securityControls': 'Security Controls',
  'nav.demoTenants': 'Demo Tenants',
  'nav.signIn': 'Sign In',
  'nav.createWorkspace': 'Create Workspace',
  'hero.eyebrow': 'Multi-Tenant Social Ops · Zero-Trust Architecture',
  'hero.title': 'Social media operations behind verifiable trust boundaries.',
  'hero.subtitle':
    'SocialGuard pairs multi-tenant publishing workflows with production application security: isolated PostgreSQL tenant scopes, server-enforced RBAC, OAuth 2.0 with PKCE, hardened GraphQL, tamper-evident audit chains, and human-gated MCP AI agents.',
  'hero.ctaPrimary': 'Open Security Dashboard',
  'hero.ctaSecondary': 'Create Organization',

  // Auth
  'auth.signInTitle': 'Sign in to your workspace',
  'auth.signInDesc':
    'Protected with scrypt hashing, account lockout, HttpOnly sessions, and CSRF guards.',
  'auth.workEmail': 'Work Email',
  'auth.password': 'Password',
  'auth.signInBtn': 'Sign In',
  'auth.verifying': 'Verifying credentials...',
  'auth.orSso': 'Or authenticate via SSO',
  'auth.oidcBtn': 'Sign in with OIDC SSO (PKCE S256)',
  'auth.needOrg': 'Need a new organization?',
  'auth.createAccount': 'Create account',

  // Dashboard Shell
  'shell.group.operations': 'Operations',
  'shell.group.security': 'Security & Platform',
  'shell.group.workspace': 'Workspace',
  'shell.nav.overview': 'Overview',
  'shell.nav.accounts': 'Social Accounts',
  'shell.nav.posts': 'Posts',
  'shell.nav.analytics': 'Analytics',
  'shell.nav.developers': 'API & Developers',
  'shell.nav.aiAgents': 'AI Agents',
  'shell.nav.security': 'Security Center',
  'shell.nav.team': 'Team & Permissions',
  'shell.nav.settings': 'Settings',
  'shell.tenantActive': 'Tenant Isolation Active',
  'shell.quickJump': 'Quick jump...',
  'shell.role': 'Role',
  'shell.signOut': 'Sign out',
  'shell.themeToggle': 'Toggle light and dark mode',
  'shell.language': 'Select language',

  // Overview
  'overview.title': 'Workspace Overview',
  'overview.subtitle': 'Multi-tenant social publishing telemetry and real-time security posture',
  'overview.connectAccount': 'Connect Account',
  'overview.createPost': 'Create Post',
} as const;

export type TranslationKey = keyof typeof EN;

const AR: Record<TranslationKey, string> = {
  'nav.trustBoundaries': 'حدود الثقة',
  'nav.securityControls': 'ضوابط الأمان',
  'nav.demoTenants': 'بيئات العرض',
  'nav.signIn': 'تسجيل الدخول',
  'nav.createWorkspace': 'إنشاء مساحة عمل',
  'hero.eyebrow': 'إدارة التواصل متعددة المستأجرين · معمارية الثقة الصفرية',
  'hero.title': 'عمليات التواصل الاجتماعي خلف حدود ثقة قابلة للتحقق.',
  'hero.subtitle':
    'تجمع SocialGuard بين إدارة النشر متعدد المستأجرين وأمن التطبيقات الإنتاجي: عزل كامل لبيانات PostgreSQL، صلاحيات RBAC، بروتوكول OAuth 2.0 مع PKCE، واجهات GraphQL محصّنة، وسجلات تدقيق مشفّرة بـ SHA-256.',
  'hero.ctaPrimary': 'فتح لوحة الأمان',
  'hero.ctaSecondary': 'إنشاء مؤسسة',

  'auth.signInTitle': 'تسجيل الدخول إلى مساحة العمل',
  'auth.signInDesc': 'محمي بتشفير scrypt وقفل الحساب وجلسات HttpOnly وحماية CSRF.',
  'auth.workEmail': 'البريد الإلكتروني للعمل',
  'auth.password': 'كلمة المرور',
  'auth.signInBtn': 'تسجيل الدخول',
  'auth.verifying': 'جارٍ التحقق من البيانات...',
  'auth.orSso': 'أو الدخول الموحد SSO',
  'auth.oidcBtn': 'الدخول عبر OIDC SSO (PKCE S256)',
  'auth.needOrg': 'تحتاج إلى مؤسسة جديدة؟',
  'auth.createAccount': 'إنشاء حساب',

  'shell.group.operations': 'العمليات',
  'shell.group.security': 'الأمان والمنصة',
  'shell.group.workspace': 'مساحة العمل',
  'shell.nav.overview': 'نظرة عامة',
  'shell.nav.accounts': 'الحسابات الاجتماعية',
  'shell.nav.posts': 'المنشورات',
  'shell.nav.analytics': 'التحليلات',
  'shell.nav.developers': 'الواجهات والمطورون',
  'shell.nav.aiAgents': 'وكلاء الذكاء الاصطناعي',
  'shell.nav.security': 'مركز الأمان',
  'shell.nav.team': 'الفريق والصلاحيات',
  'shell.nav.settings': 'الإعدادات',
  'shell.tenantActive': 'عزل المستأجرين نشط',
  'shell.quickJump': 'انتقال سريع...',
  'shell.role': 'الدور',
  'shell.signOut': 'تسجيل الخروج',
  'shell.themeToggle': 'تبديل الوضع الفاتح والداكن',
  'shell.language': 'اختيار اللغة',

  'overview.title': 'نظرة عامة على مساحة العمل',
  'overview.subtitle': 'قياسات النشر متعدد المستأجرين والوضع الأمني الفوري',
  'overview.connectAccount': 'ربط حساب',
  'overview.createPost': 'إنشاء منشور',
};

const ES: Record<TranslationKey, string> = {
  'nav.trustBoundaries': 'Límites de Confianza',
  'nav.securityControls': 'Controles de Seguridad',
  'nav.demoTenants': 'Entornos Demo',
  'nav.signIn': 'Iniciar Sesión',
  'nav.createWorkspace': 'Crear Espacio',
  'hero.eyebrow': 'Operaciones Sociales Multi-Inquilino · Arquitectura Zero-Trust',
  'hero.title': 'Operaciones sociales detrás de límites de confianza verificables.',
  'hero.subtitle':
    'SocialGuard combina flujos de publicación multi-inquilino con seguridad de aplicaciones de producción: aislamiento en PostgreSQL, RBAC en servidor, OAuth 2.0 con PKCE, GraphQL endurecido, auditoría SHA-256 y agentes MCP con aprobación humana.',
  'hero.ctaPrimary': 'Abrir Panel de Seguridad',
  'hero.ctaSecondary': 'Crear Organización',

  'auth.signInTitle': 'Inicia sesión en tu espacio',
  'auth.signInDesc':
    'Protegido con hash scrypt, bloqueo de cuenta, sesiones HttpOnly y protección CSRF.',
  'auth.workEmail': 'Correo Corporativo',
  'auth.password': 'Contraseña',
  'auth.signInBtn': 'Iniciar Sesión',
  'auth.verifying': 'Verificando credenciales...',
  'auth.orSso': 'O autentícate mediante SSO',
  'auth.oidcBtn': 'Iniciar sesión con OIDC SSO (PKCE S256)',
  'auth.needOrg': '¿Necesitas una nueva organización?',
  'auth.createAccount': 'Crear cuenta',

  'shell.group.operations': 'Operaciones',
  'shell.group.security': 'Seguridad y Plataforma',
  'shell.group.workspace': 'Espacio de Trabajo',
  'shell.nav.overview': 'Resumen',
  'shell.nav.accounts': 'Cuentas Sociales',
  'shell.nav.posts': 'Publicaciones',
  'shell.nav.analytics': 'Analítica',
  'shell.nav.developers': 'API y Desarrolladores',
  'shell.nav.aiAgents': 'Agentes IA',
  'shell.nav.security': 'Centro de Seguridad',
  'shell.nav.team': 'Equipo y Permisos',
  'shell.nav.settings': 'Configuración',
  'shell.tenantActive': 'Aislamiento Multi-Inquilino Activo',
  'shell.quickJump': 'Ir rápido...',
  'shell.role': 'Rol',
  'shell.signOut': 'Cerrar sesión',
  'shell.themeToggle': 'Cambiar tema claro y oscuro',
  'shell.language': 'Seleccionar idioma',

  'overview.title': 'Resumen del Espacio',
  'overview.subtitle': 'Telemetría de publicación multi-inquilino y postura de seguridad en vivo',
  'overview.connectAccount': 'Conectar Cuenta',
  'overview.createPost': 'Crear Publicación',
};

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  en: EN,
  ar: AR,
  es: ES,
};

export function translate(locale: Locale, key: TranslationKey): string {
  return DICTIONARIES[locale]?.[key] ?? EN[key];
}

export function getLocaleDir(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
