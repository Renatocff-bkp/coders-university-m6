import { BotIcon, LibraryIcon } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';

import { BreadcrumbsProvider, useCurrentBreadcrumbs } from './breadcrumbs';
import { ThemeToggle } from './theme-toggle';

const NAV_ITEMS = [
  { to: '/agents', label: 'Agentes', icon: BotIcon },
  { to: '/rag', label: 'Base de conhecimento', icon: LibraryIcon },
];

/** Abaixo de 1024px a sidebar começa recolhida em ícones. */
function initialSidebarOpen() {
  return typeof window === 'undefined' || window.innerWidth >= 1024;
}

export function AppLayout() {
  const [defaultOpen] = useState(initialSidebarOpen);
  return (
    <BreadcrumbsProvider>
      <a
        href="#conteudo"
        className="fixed top-2 left-2 z-50 -translate-y-16 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus-visible:translate-y-0 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        Ir para o conteúdo
      </a>
      <SidebarProvider defaultOpen={defaultOpen}>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 md:px-6">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-1 data-[orientation=vertical]:h-4"
            />
            <HeaderBreadcrumbs />
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          </header>
          <main
            id="conteudo"
            // Alvo do skip link: recebe foco programático, não é interativo.
            tabIndex={-1}
            className="min-w-0 flex-1 px-4 py-6 focus:outline-none md:px-6 md:py-8"
          >
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </BreadcrumbsProvider>
  );
}

function AppSidebar() {
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link
                to="/agents"
                onClick={() => isMobile && setOpenMobile(false)}
              >
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
                >
                  <svg viewBox="0 0 32 32" className="size-5" fill="none">
                    <path
                      d="M9 21.5 16 9l7 12.5M11.6 17h8.8"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate font-semibold">Console</span>
                  <span className="truncate text-xs text-muted-foreground">
                    Agentes de IA
                  </span>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <nav aria-label="Principal">
              <SidebarMenu>
                {NAV_ITEMS.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={pathname.startsWith(item.to)}
                      tooltip={item.label}
                    >
                      <NavLink
                        to={item.to}
                        end={false}
                        onClick={() => isMobile && setOpenMobile(false)}
                      >
                        <item.icon aria-hidden="true" />
                        <span>{item.label}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}

function HeaderBreadcrumbs() {
  const crumbs = useCurrentBreadcrumbs();
  if (crumbs.length === 0) return null;
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <Fragment key={`${crumb.label}-${index}`}>
              <BreadcrumbItem
                className={last ? 'min-w-0' : 'hidden shrink-0 sm:inline-flex'}
              >
                {crumb.to && !last ? (
                  <BreadcrumbLink asChild>
                    <Link to={crumb.to}>{crumb.label}</Link>
                  </BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="truncate">
                    {crumb.label}
                  </BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {!last && (
                <BreadcrumbSeparator className="hidden sm:inline-flex" />
              )}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
