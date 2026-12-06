import { saveBroadcast, withBroadcastAdmin } from "@/lib/broadcasts-server";

export async function POST(request: Request) {
  return withBroadcastAdmin(request, (owner) => saveBroadcast(request, owner), true);
}
