import { redirect } from "next/navigation";
import { getAdminReader } from "@/lib/admin-auth";
import { getDirectoryEntries } from "@/lib/page-directory";
import Handbook from "./Handbook";
import { chapters } from "./chapters";

export default async function MasterGuide() {
  const admin = await getAdminReader().catch(() => null);
  if (!admin) redirect("/dashboard");
  const entries = getDirectoryEntries();
  const sections = chapters.map(([name, flow, topics]) => ({
    name, flow, topics: topics.map(([title, paths, first, second, check]) => {
      const match = paths.split(" ");
      const pages = entries.filter(({path}) => {
        const base = path.split("?")[0];
        return match.some(p => p.endsWith("/*") ? base.startsWith(p.slice(0,-1)) : base === p);
      }).map(({name, area, path, href, actionLabel, note}) => ({
        name, path, note, actionLabel,
        url: area === "Admin" && admin.role !== "super_admin" ? undefined : href ?? path
      }));
      if(paths === "terminal") pages.push({name:"TPP Terminal", path:"trade.thepeopleprop.live", url:"https://trade.thepeopleprop.live/", note:undefined, actionLabel:undefined});
      return {title, first, second, check, pages};
    })
  }));
  return <Handbook sections={sections} />;
}
