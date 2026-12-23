import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { isAdminSession } from "@/lib/auth-callbacks";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!isAdminSession(session)) {
    redirect("/login");
  }

  async function logout() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <AdminShell
      userName={session?.user?.name ?? session?.user?.email ?? "Admin"}
      userImage={session?.user?.image ?? null}
      logoutAction={logout}
    >
      {children}
    </AdminShell>
  );
}
