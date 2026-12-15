import { redirect } from "next/navigation";
import { getAdminUser } from "@/lib/admin-auth";
import { readOperations } from "./actions";
import type { View } from "./model";
import Console from "./Console";
export default async function PageView({ view }: { view: View }) {
  const data = await readOperations(view);
  if (!data) {
    if ((await getAdminUser().catch(() => null))?.role !== "super_admin") redirect("/admin");
    return (
      <p role="alert">
        Operations data unavailable. Refresh or check Infrastructure Health before taking action.
      </p>
    );
  }
  return <Console initial={data} />;
}
