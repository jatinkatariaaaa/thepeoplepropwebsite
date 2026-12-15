import { NextResponse } from "next/server";
import { requireRole } from "@/lib/admin-auth";
import { fail, loadTicket } from "@/lib/support-desk";
import { ActivationError, reopenActivation } from "@/lib/activation-reopen";
import { isUuid } from "@/lib/certificates/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/admin/tickets/:id/activation — { accountId, hours? }: reopen the window to pay an Access fee
 * for the trader on this ticket, and reply on the ticket with the new deadline. Support staff only.
 */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const admin = await requireRole(request, ["support"]);
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    const body = (await request.json().catch(() => ({}))) as { accountId?: unknown; hours?: unknown };
    const accountId = String(body.accountId || "");
    if (!isUuid(accountId)) return NextResponse.json({ error: "Account not found" }, { status: 404 });

    const result = await reopenActivation({ accountId, hours: Number(body.hours) || 48, admin, ticketId: id, request });
    return NextResponse.json({ ok: true, ...result, ...(await loadTicket(id)) });
  } catch (error) {
    if (error instanceof ActivationError) return NextResponse.json({ error: error.message }, { status: error.status });
    return fail(error, "Couldn't reopen the activation window");
  }
}
