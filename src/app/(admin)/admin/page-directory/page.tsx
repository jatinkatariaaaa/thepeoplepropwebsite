import { redirect } from "next/navigation";
import { getAdminReader } from "@/lib/admin-auth";
import { getDirectoryEntries } from "@/lib/page-directory";
import PageDirectory from "./PageDirectory";

export default async function PageDirectoryPage() {
  const admin = await getAdminReader().catch(() => null);
  if (admin?.role !== "super_admin") redirect("/dashboard");

  return <PageDirectory entries={await getDirectoryEntries()} />;
}
