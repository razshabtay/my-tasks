import { gmailConfigured, gmailConnected, grokConfigured, grokInboundConfigured } from "@/lib/agent/external";

export const dynamic = "force-dynamic";

/** What the chat can offer: which external abilities are wired up. Never returns secrets. */
export async function GET() {
  const pinSet = !!process.env.ACTIONS_PIN?.trim();
  let gmail = false;
  try {
    gmail = await gmailConnected();
  } catch {
    gmail = false;
  }
  return Response.json({
    pinSet,
    grok: grokConfigured(),
    grokInbound: grokInboundConfigured(),
    gmail: { configured: gmailConfigured(), connected: gmail },
    agent: !!process.env.OPENROUTER_API_KEY?.trim(),
  });
}
