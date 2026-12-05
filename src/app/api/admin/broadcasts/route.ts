import { saveBroadcastDraft, withBroadcastOwner } from "@/lib/broadcasts-server";

export async function POST(request: Request) {
  return withBroadcastOwner(request, (owner) => saveBroadcastDraft(request, owner.user.id));
}
