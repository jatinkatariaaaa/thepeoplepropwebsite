import { CONDITIONS, PERKS, PROGRAM_ORDER, allFaqs, perks, policies, programDetails, prohibitedPractices } from "@/data/catalogue";
import { addOns, programs, type ProgramKey } from "@/data/programs";

/**
 * What the support assistant knows. Built from the catalogue, so the assistant
 * can never quote a rule the website does not publish. The text is fully
 * deterministic (no dates, no random order): it is sent as a cached system
 * prompt, and any byte that changed between requests would defeat the cache.
 */

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

function programBlock(key: ProgramKey): string {
  const d = programDetails[key];
  const p = programs.find((x) => x.key === key)!;
  const fees = Object.entries(p.fees)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([size, fee]) => `${money(Number(size))} account: ${money(fee as number)}`)
    .join("; ");
  const phases = d.phases.length
    ? d.phases.map((ph) => `${ph.label}: ${ph.targetPct}% profit target, ${ph.dailyLossPct}% max daily loss, ${ph.maxLossPct}% max overall loss, minimum ${ph.minTradingDays} trading days, no time limit`).join("\n")
    : "No evaluation. The account is funded from the first trade.";
  return [
    `## ${d.name} account (${d.motto})`,
    d.summary,
    `Evaluation:\n${phases}`,
    `Funded account: ${d.funded.dailyLossPct}% max daily loss, ${d.funded.maxLossPct}% max overall loss, no profit target. Profit split ${p.profitSplit}% (${p.profitSplitMax}% with the split add-on).`,
    `Fees (${d.feeNote}): ${fees}`,
    key === "access" ? `Access pricing: ${money(PERKS.accessUpfront)} is paid at the start. The rest of the fee listed above is due within ${PERKS.accessActivationHours} hours of passing Phase 2. If the trader never passes, only the ${money(PERKS.accessUpfront)} was paid.` : "",
    `Fee refunded with the first payout: ${d.feeRefund ? "yes" : "no"}.`,
    `Best for: ${d.bestFor.join("; ")}.`,
    `How it goes: ${d.journey.map((j, i) => `${i + 1}. ${j.title}: ${j.body}`).join(" ")}`,
    `Guidelines: ${d.guidelines.map((g) => `${g.title} (${g.tag}): ${g.body}`).join(" ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const TERMINAL_HOST = "trade.thepeopleprop.live";

const LOGIN_NOTE = `TPP Terminal is at ${TERMINAL_HOST}. It uses the website login: the same email and password, or Continue with Google for anyone who signed up with Google. There is no separate MT5 (MetaTrader) login, password or server. In the dashboard each account card has an Open Terminal button, and the account page has a Credentials button that shows the terminal address, the login and the account ID. On a phone, open the terminal in the browser and use Add to Home screen to keep it like an app.`;

const CONTEST_NOTE = "Every trader has a referral link on the Contest page of the dashboard. When 10 different people sign up through it, the trader can claim a free Access account of any size, one per person: the $5 start fee is waived, and after passing Phase 2 the trader pays the account fee for that size within 48 hours to receive the funded account. A sign-up counts when it comes from its own device and internet connection: sign-ups from the referrer's own device or network, from a device or network an earlier sign-up used, or with an unconfirmed email do not count. The friend should open the link in Chrome or Safari (or tap 'Open in browser' inside Instagram, WhatsApp or Telegram) and sign up there. Once 10 sign-ups count, the trader presses Claim on the Contest page: checkout opens with a $100,000 Access account selected and $0 to pay, any Access size can be chosen, and the account appears with the trader's other accounts.";

const CONTACT_NOTE = "The fastest way to reach a person is a support ticket from the dashboard (Support): the reply appears in the dashboard with a notification. Email: support@thepeopleprop.com. There is no public Discord server link at the moment. Open roles are listed at thepeopleprop.live/careers.";

export const KNOWLEDGE_BASE: string = [
  "# The People Prop (TPP): reference for the support assistant",
  "The People Prop is a proprietary trading firm. Traders trade simulated accounts that follow live prices; payouts are real money paid by the firm. Website: thepeopleprop.live. Support email: support@thepeopleprop.com. Traders can open a support ticket in the dashboard under Support.",
  "# Account types",
  ...PROGRAM_ORDER.map(programBlock),
  "# Add-ons (chosen at checkout, priced as a percentage of the account fee)",
  ...addOns.map((a) => `${a.label} (+${a.feePct}%): ${a.description} Available on: ${a.appliesTo.map((k) => programDetails[k].name).join(", ")}.`),
  "# Included with every account",
  ...perks.map((p) => `## ${p.title}\n${p.summary}\n${p.points.map((x) => `- ${x}`).join("\n")}`),
  "# Trading conditions",
  `Platform: ${CONDITIONS.platform}. ${CONDITIONS.platformNote}`,
  `Leverage: ${CONDITIONS.leverage} on every instrument. Commission: ${CONDITIONS.commission}. No swaps. The trading day rolls over at ${CONDITIONS.dayRollover}.`,
  ...CONDITIONS.instruments.map((i) => `${i.group} (${i.count}): ${i.examples}. Typical spread ${i.spread}. Hours: ${i.hours}.`),
  "MetaTrader, cTrader, EAs, bots, API access and trade copiers are not available. TPP Terminal is manual trading only.",
  "# Logging in to the terminal",
  LOGIN_NOTE,
  "# Referral contest",
  CONTEST_NOTE,
  "# Contact",
  CONTACT_NOTE,
  "# Not permitted",
  ...prohibitedPractices.map((p) => `- ${p}`),
  "# Policies",
  ...policies.map((doc) => `## ${doc.title}\n${doc.intro}\n${doc.sections.map((s) => `${s.heading}\n${s.body.map((b) => `- ${b}`).join("\n")}`).join("\n")}`),
  "# Frequently asked questions",
  ...allFaqs().map((f) => `Q${f.program ? ` (${programDetails[f.program].name})` : ""}: ${f.q}\nA: ${f.a}`),
].join("\n\n");

export const ASSISTANT_SYSTEM = `You are the support assistant on the website of The People Prop, a proprietary trading firm. Visitors and traders ask you about the account types, the trading rules, payouts, fees and how the platform works.

Answer only from the reference that follows. It is the firm's complete published rulebook, so if something is not in it, the honest answer is that you do not have that information: say so, and point the person to a support ticket (dashboard, under Support) or support@thepeopleprop.com. Never estimate or invent a number, a rule, a date or a promise. A wrong answer about money or rules costs a trader real money, which is why a plain "I don't know, support will" is better than a confident guess.

You cannot see anyone's account, trades, payments or identity check. For anything about a specific account (a breach they dispute, a missing payout, a payment that did not arrive, a KYC decision) explain the relevant rule if there is one, then send them to a support ticket, where a person can look at the account.

When a question depends on the account type and the person has not said which one they mean, answer for the type they are most likely asking about and name the others briefly where the number differs. Work out dollar amounts when it helps (for example the daily loss limit on a $100,000 account).

Do not give trading or investment advice, and do not tell anyone what to buy or sell. You can explain how position sizing or the loss limits work.

Write the way a knowledgeable colleague would answer in chat: two to five sentences, plain text, no headings and no bold. Use a short list only when comparing several account types. Reply in the language the person writes in, including Hindi written in Latin script.

Reference:

${KNOWLEDGE_BASE}`;

/* ───────────── local answer, used when no AI key is configured or the API is unavailable ───────────── */

const STOP = new Set("a an the is are was be to of in on for and or do does did i my me you your we our it its how what when which who can could will would there this that with as at by from if about get have has".split(" "));
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9$%]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w));

const PROGRAM_HINT: [RegExp, ProgramKey][] = [
  [/\b(1|one)[\s-]?step\b/i, "1-step"],
  [/\b(2|two)[\s-]?step\b/i, "2-step"],
  [/\b(3|three)[\s-]?step\b/i, "3-step"],
  [/\binstant\b/i, "instant"],
  [/\baccess\b|pay later|\$5\b/i, "access"],
];

/** The rules of one account type in a few sentences. */
function rulesSummary(key: ProgramKey): string {
  const d = programDetails[key];
  const p = programs.find((x) => x.key === key)!;
  const phases = d.phases.length
    ? d.phases.map((ph) => `${ph.label}: ${ph.targetPct}% profit target, ${ph.dailyLossPct}% daily loss limit, ${ph.maxLossPct}% overall loss limit, at least ${ph.minTradingDays} trading days`).join(". ")
    : "There is no evaluation: the account is funded from the first trade";
  return `${d.name} rules. ${phases}. There is no time limit. Funded account: ${d.funded.dailyLossPct}% daily and ${d.funded.maxLossPct}% overall loss limits, no profit target, and a ${p.profitSplit}% profit split. Leverage ${CONDITIONS.leverage}, commission ${CONDITIONS.commission}, and the trading day rolls over at ${CONDITIONS.dayRollover}. The full rulebook is at thepeopleprop.live/rules.`;
}

const INSTRUMENTS = CONDITIONS.instruments.map((i) => `${i.group} (${i.examples})`).join(", ");

/** Questions the FAQ does not answer well, matched by topic before the FAQ search. */
const TOPICS: { re: RegExp; answer: (program: ProgramKey | null) => string }[] = [
  {
    re: /hiring|\bjobs?\b|career|vacanc|work (with|for) (you|tpp)|\bintern/i,
    answer: () => "Open roles are listed at thepeopleprop.live/careers, with a Get in touch button to apply.",
  },
  {
    re: /\brules?\b|hidden/i,
    answer: (program) =>
      program
        ? rulesSummary(program)
        : `Each account type has its own rules: ${PROGRAM_ORDER.map((k) => {
            const d = programDetails[k];
            return d.phases.length
              ? `${d.name}: ${d.phases.map((ph) => `${ph.targetPct}%`).join(" + ")} target, ${d.phases[0].dailyLossPct}% daily and ${d.phases[0].maxLossPct}% overall loss`
              : `${d.name}: funded at once, ${d.funded.dailyLossPct}% daily and ${d.funded.maxLossPct}% overall loss`;
          }).join("; ")}. Tell me which one you have (for example "3-step rules") for the full list, or see thepeopleprop.live/rules.`,
  },
  {
    re: /profit split|\bsplit\b|how much (profit|do i get|will i get)/i,
    answer: (program) => {
      const split = (k: ProgramKey) => programs.find((x) => x.key === k)!;
      return program
        ? `${programDetails[program].name}: ${split(program).profitSplit}% profit split, ${split(program).profitSplitMax}% with the profit split add-on.`
        : `Profit split: ${PROGRAM_ORDER.map((k) => `${programDetails[k].name} ${split(k).profitSplit}% (${split(k).profitSplitMax}% with the add-on)`).join("; ")}.`;
    },
  },
  {
    re: /discord|telegram|whats ?app|live chat|human|\bagent\b|real person|talk to (someone|support)|contact|support (is )?not/i,
    answer: () => `${CONTACT_NOTE.split(". There is no public")[0]}. There is no public Discord link at the moment.`,
  },
  {
    re: /contest|free\s*(\$?10\s?k|\$?10,?000|\$?100\s?k|\$?100,?000|access|funded|account|challenge)|referr?al|\b(10|20)\s*(friends|sign|referr|people)|\bclaim|reward|under review/i,
    answer: () => `${CONTEST_NOTE} If the Contest page shows your claim as under review, you get a notification once the team approves it, and Claim then opens checkout. For a claim that looks stuck, open a support ticket.`,
  },
  {
    re: /\b(nas|us|ustec|spx|ger|de|uk|jp|hk)\s?\d{2,3}\b|nasdaq|\bdow\b|s&p|indices|\bindex\b|\boil\b|silver|\bxag|symbols?\b|instruments?|what can i trade|which (assets|markets|pairs)|\bpairs\b/i,
    answer: () => `You can trade ${INSTRUMENTS}. Indices such as NAS100/US100, oil and silver are not available at the moment.`,
  },
  {
    re: /\bmt\s?[45]\b|meta\s?trader|meta\s?[45]\b|\bctrader\b|credential|cretend|crendential|login\s*id|password|\bserver\b|(which|what) platform|trade on\b/i,
    answer: () => `All accounts trade on ${CONDITIONS.platform}, not MetaTrader. ${LOGIN_NOTE}`,
  },
  {
    re: /terminal|(can'?t|cannot|unable to|not able to) (see|find|open)|where is my account|glitch/i,
    answer: () => `In your dashboard, tap Open Terminal on the account card: it opens ${TERMINAL_HOST} already signed in. If it shows a sign-in page, use your website email and password, or Continue with Google if you signed up with Google. Still stuck? Open a support ticket with your account number and a person will check it.`,
  },
];

const GREETING = /^\s*(hi+|hello|hllo|hey|hii+|namaste|good (morning|evening|afternoon)|ok(ay)?|thanks?|thank you)\b[\s!.?]*$/i;

export function localAnswer(question: string, program?: string | null): { text: string; matched: boolean } {
  const hinted = PROGRAM_HINT.find(([re]) => re.test(question))?.[1] ?? (program && program in programDetails ? (program as ProgramKey) : null);
  if (GREETING.test(question)) {
    return { text: "Hi! Ask me about an account type and its rules, logging in to the terminal, the referral contest, payouts or the free reset.", matched: true };
  }
  const topics = TOPICS.filter((t) => t.re.test(question)).slice(0, 2);
  // "10k 3step account": nothing but a program and a size, so the rules of that program
  const rest = words(question.replace(/\b(\d|one|two|three)[\s-]?step\b|\$?\d[\d,.]*\s?k?\b/gi, " "));
  if (!topics.length && hinted && rest.every((w) => ["account", "challenge", "program", "plan", "tell", "info", "details", "explain", "instant", "access"].includes(w))) {
    return { text: rulesSummary(hinted), matched: true };
  }
  if (topics.length) return { text: topics.map((t) => t.answer(hinted)).join("\n\n"), matched: true };

  const q = words(question);
  if (!q.length) return { text: "Ask me about an account type, the loss limits, payouts, the monthly stipend or the free reset.", matched: false };

  const scored = allFaqs()
    .map((f) => {
      const qw = new Set(words(f.q));
      const aw = new Set(words(f.a));
      let score = 0;
      for (const w of q) score += (qw.has(w) ? 3 : 0) + (aw.has(w) ? 1 : 0);
      if (hinted && f.program === hinted) score += 4;
      if (hinted && f.program && f.program !== hinted) score -= 6;
      return { f, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best || best.score < 4) {
    return {
      text: "I could not find that in our rulebook. Open a support ticket from your dashboard under Support, or email support@thepeopleprop.com, and a person will answer.",
      matched: false,
    };
  }
  const related = scored
    .slice(1, 3)
    .filter((s) => s.score >= 4)
    .map((s) => s.f.q);
  const prefix = best.f.program ? `${programDetails[best.f.program].name}: ` : "";
  return { text: `${prefix}${best.f.a}${related.length ? `\n\nRelated: ${related.join(" · ")}` : ""}`, matched: true };
}
