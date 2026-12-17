"use client";

import { createContext, useContext, type ReactNode } from "react";

export type AdminRole = "super_admin" | "finance" | "support" | "marketing";

interface AdminRoleContextValue {
  role: AdminRole;
  /** A read-only demo login (admin_demo_access): it sees what a super admin sees and changes nothing. */
  readOnly: boolean;
}

const AdminRoleContext = createContext<AdminRoleContextValue>({
  role: "super_admin",
  readOnly: false,
});

export function AdminRoleProvider({
  role,
  readOnly = false,
  children,
}: {
  role: AdminRole;
  readOnly?: boolean;
  children: ReactNode;
}) {
  return (
    <AdminRoleContext.Provider value={{ role, readOnly }}>
      {children}
    </AdminRoleContext.Provider>
  );
}

export function useAdminRole() {
  return useContext(AdminRoleContext);
}
