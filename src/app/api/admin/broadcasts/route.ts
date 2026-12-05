import { saveBroadcast, withBroadcastOwner } from "@/lib/broadcasts-server";

export async function POST(request: Request) {
  return withBroadcastOwner(request, (owner) => saveBroadcast(request, owner.user.id));
}
