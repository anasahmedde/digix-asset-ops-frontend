"use client";

import { usePathname } from "next/navigation";

import { AuthGuard } from "@/components/layout/auth-guard";
import { BusyBar } from "@/components/layout/busy-bar";
import { FieldAppNotice } from "@/components/layout/field-app-notice";
import { Header } from "@/components/layout/header";
import { IncomingNotices, NotificationsPanel } from "@/components/layout/notifications-panel";
import { Sidebar } from "@/components/layout/sidebar";
import { ConfirmHost } from "@/components/ui/confirm";
import { ChatUnreadProvider } from "@/lib/chat-context";
import { NotificationProvider } from "@/lib/notification-context";
import { SidebarProvider, useSidebar } from "@/lib/sidebar-context";
import { UserProvider } from "@/lib/user-context";

function DashboardShell({ children }: { children: React.ReactNode }) {
  const { collapsed, mobileOpen, closeMobile, homeKey } = useSidebar();
  const pathname = usePathname();

  return (
    <div className="min-h-screen">
      <BusyBar />
      <Sidebar />
      {/* Mobile backdrop when the drawer is open */}
      {mobileOpen && (
        <div
          onClick={closeMobile}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          aria-hidden
        />
      )}
      <div
        className="transition-[padding] duration-200 lg:pl-[calc(var(--sidebar-w)+0.75rem)]"
        style={{ ["--sidebar-w" as string]: collapsed ? "72px" : "256px" }}
      >
        <Header />
        <FieldAppNotice />
        {/* A section's link, clicked from inside that section, lands on its
            list: the page is remounted rather than left where it was. */}
        <main key={`${homeKey}-${pathname}`} className="rise-in p-4 pb-[calc(1rem+var(--bottom-gap))] sm:p-6 sm:pb-[calc(1.5rem+var(--bottom-gap))]">{children}</main>
      </div>
      <NotificationsPanel />
      <IncomingNotices />
      <ConfirmHost />
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <UserProvider>
        <SidebarProvider>
          <NotificationProvider>
            <ChatUnreadProvider>
              <DashboardShell>{children}</DashboardShell>
            </ChatUnreadProvider>
          </NotificationProvider>
        </SidebarProvider>
      </UserProvider>
    </AuthGuard>
  );
}
