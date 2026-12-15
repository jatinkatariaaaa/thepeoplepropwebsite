export const chapters: [string,string,[string,string,string,string,string][]][] = [
  [
    "Website & acquisition",
    "Visitor → Programme → Sign-in",
    [
      [
        "Meet The People Prop",
        "/ /v2 /about /press /careers /reviews",
        "Start on the homepage. Follow the challenge call to action to see how a visitor becomes a customer. Use V2 to compare the alternate landing experience.",
        "About explains the brand. Press, Careers and Reviews serve different audiences. Check public claims against dated records before showing them to a buyer.",
        "Use Reports for financial evidence. Landing counters and testimonials are marketing content."
      ],
      [
        "Compare programmes",
        "/challenges /challenges/* /rules /faqs /help /contact",
        "Open a programme and compare starting size, fee, phase targets, minimum days and loss limits. The 1-Step, 2-Step and 3-Step products have different evaluation paths.",
        "Instant skips the usual evaluation path. Access separates the initial purchase from the post-pass activation. Check the selected product before quoting fees or deadlines.",
        "Answer general questions through Help and FAQs. Move account-specific cases into authenticated support."
      ],
      [
        "Explain the terms",
        "/terms /privacy /cookie /aml-policy /refund-policy /payout-policy /risk-disclosure",
        "Show the simulation and risk disclosure before discussing performance. Review terms and the applicable refund and payout policies with the customer.",
        "For data or identity questions, use Privacy, Cookie and AML policies. Record the applicable policy and purchase date when escalating a dispute.",
        "An account allocation is a simulated balance. Keep it separate from collected fees and actual cash paid out."
      ],
      [
        "Research and community",
        "/blog /blog/* /tools /heatmap /leaderboard /dashboard/leaderboard /dashboard/competitions",
        "Use the blog, tools and heatmap for education. Compare public rankings with the signed-in leaderboard and check the period behind each figure.",
        "Competitions includes fixed example events. Confirm the published campaign and eligibility before describing an event as open.",
        "Keep competition prizes separate from referral contest rewards and withdrawable balances."
      ]
    ]
  ],
  [
    "Checkout & accounts",
    "Identity → Payment → Account",
    [
      [
        "Set up a trader",
        "/login /complete-profile /auth/reset-password /dashboard/settings /admin/users",
        "Use Sign up and the available sign-in method. Complete missing profile details including name and phone. Review country and contact details in Settings.",
        "For login problems, locate the exact profile in Users and check which sign-in method was used. Password recovery requires a valid recovery session.",
        "Never request passwords, login codes or recovery links in a support conversation."
      ],
      [
        "Price a challenge",
        "/admin/challenges /admin/coupons /dashboard/new-challenge",
        "Choose the programme, size and platform. Review optional extras and the reset entitlement. Check the final price after any coupon.",
        "In Challenges verify the product. In Coupons check the active window, usage limit and whether the offer covers all accounts or selected variants.",
        "Test both an eligible and excluded size before publishing a promotion. A discounted checkout is not evidence of payment."
      ],
      [
        "Reconcile checkout",
        "/dashboard/transactions /admin/purchases /admin/orders /admin/payments /admin/payment-gateways",
        "Trace the transaction from the trader history to the purchase and order. Compare amount, currency, reference and payment status with the gateway record.",
        "Check whether a trading account already exists for the purchase. If money arrived without an account, escalate the reference to finance and trading operations together.",
        "A second account or refund can duplicate value. Reconcile first and restrict gateway configuration to authorised operators."
      ],
      [
        "Provision and monitor",
        "/dashboard /dashboard/account/[id] /admin/trading/accounts /admin/trading/accounts/[id]",
        "Open the dashboard account and match its identifier, phase, platform and balance to Trading Accounts. Review its objectives before opening the terminal.",
        "For an authorised giveaway, choose the intended customer and challenge template, confirm the size and starting phase, then verify the issued account on the customer record.",
        "A manual starting balance alone does not identify a programme. Verify the attached rules and avoid issuing twice."
      ],
      [
        "Pass, activate or reset",
        "/admin/resets /admin/trading/rules",
        "Compare the account objectives against the applicable rules, including the profit target, trading days and daily and overall loss limits. Check the recorded phase outcome.",
        "For passed Access accounts check activation status, payment and deadline. For a breach check reset eligibility and prior use before offering a retry.",
        "Confirm the resulting account and phase. Preserve the original history and escalate any disagreement with the recorded outcome."
      ]
    ]
  ],
  [
    "Trading terminal",
    "Quote → Order → Position → History",
    [
      [
        "Find a market",
        "terminal",
        "Open TPP Terminal with the intended account. Check its phase and trading status. Use Market Watch or mobile Quotes to select the symbol and inspect bid, ask and spread.",
        "Choose a timeframe. Compare instruments in split view. On desktop Ctrl+K or / opens search and ? lists shortcuts. Mobile separates Quotes, Chart, Trade, History and Account.",
        "If the chart shows history without a live tick, check market hours and feed health before interpreting the last candle."
      ],
      [
        "Analyse and annotate",
        "terminal",
        "Add SMA, EMA or Bollinger Bands to inspect trend and volatility. Use RSI or MACD for momentum. Adjust the time scale with scroll.",
        "Select Trend, Box or Fib and mark two points. Level needs one point. Return to Pan to move the chart. Narrow panes use a tool dropdown.",
        "Undo reverses the last change. Delete lists drawings by price. Delete all asks for confirmation and affects only the current pane and timeframe. Drawings are stored locally."
      ],
      [
        "Follow an order",
        "terminal",
        "Check symbol, side, lot size and estimated risk. A market request uses the available quote. Limit and stop orders wait for their trigger. Review entry, SL and TP before submitting.",
        "Check pending orders or open positions for the result. One-click mode shortens the confirmation flow. Keep it off during an onboarding demonstration.",
        "Use the execution monitor to inspect timing. On a timeout reconcile the order, position and history before retrying."
      ],
      [
        "Manage exposure",
        "terminal",
        "Open Manage on the matching position. Inspect stop loss and take profit, adjust the fields or drag a chart line, then confirm the saved levels.",
        "Break even moves SL to entry before fees. Trailing uses a distance in pips and follows server quote snapshots while the terminal is closed. Check the active distance or turn it off.",
        "After closing, match the execution in History. If a position is missing, check whether a stop, target or prior close already completed."
      ],
      [
        "Demonstrate a replay",
        "terminal",
        "In an authorised replay workspace choose the account and historical market. Set the entry, stop and target on the chart and review the scenario.",
        "Use the replay view to explain the setup and possible outcome. Identify the exercise as a historical simulation when presenting it.",
        "Keep replay examples separate from executed trades, verified performance, payout records and financial due diligence."
      ]
    ]
  ],
  [
    "Performance & payouts",
    "Review → Verify → Settle",
    [
      [
        "Plan and review a session",
        "/dashboard/calendar /dashboard/tools /dashboard/journal",
        "Check the economic calendar and event times. Use the position-size calculator with the instrument, risk budget and stop distance. Compare daily and overall room in the loss-limit planner.",
        "Open Journal and select the trading period. Inspect a closed trade, tag the setup and mistake, add notes and save. Use the daily P&L calendar to revisit loss days.",
        "Compare like periods and the same account. Changes to journal notes do not amend execution records."
      ],
      [
        "Interpret performance",
        "/dashboard/insights /performance/[token]",
        "Check Account health, remaining challenge objectives and Next payout. Read the automatic trade review alongside recent closes and the daily calendar.",
        "Win rate measures winning frequency. Profit factor compares gross gains and losses. Read both alongside sample size, risk and session breakdowns.",
        "Review milestones before enabling a shared performance profile. Only share the intended public view and revoke access when no longer needed."
      ],
      [
        "Review identity",
        "/admin/kyc /admin/fraud",
        "Match the submitted identity to the correct profile. Review required documents and investigate fraud flags before deciding. Escalate any mismatch for a second review.",
        "Record the outcome and check the updated status. For a bulk decision, verify every item first. Keep any permitted copies in approved storage only.",
        "Document cleanup is separate from approval. Confirm retention obligations and any open investigation before removing files."
      ],
      [
        "Process a payout",
        "/dashboard/payouts /admin/payouts /admin/rewards",
        "Check the eligible account, split, payout window, identity status and available amount. The trader chooses a method and submits a request.",
        "Finance matches the request to the ledger and reviews prior payouts. Check stipend accruals and reward rules separately. Record a rejection reason or follow the approved payment process.",
        "Approval alone does not prove settlement. Match the transfer reference and net amount before marking paid. Reconcile the trader history."
      ],
      [
        "Verify a certificate",
        "/admin/certificates /dashboard/certificates /verify/[id]",
        "Find the qualifying phase, account or paid payout. Check the recipient, award type, date and amount against the source record in the certificate preview.",
        "After issuance, use the trader certificate library and open the verification link. Confirm that the displayed details match the original award.",
        "Escalate a missing or mismatched verification record. A graphic alone cannot establish a payout."
      ]
    ]
  ],
  [
    "Partners & communications",
    "Attribute → Engage → Resolve",
    [
      [
        "Delegate partner access",
        "/admin/staff-access /partner-desk",
        "Find the existing user in Staff Access. Set rank, active status and share of paid sales. Grant only the required Partner Desk rights.",
        "The four rights cover site-wide sign-in counts, own referral counts, own earnings and managing promoter links with sale shares. Check the resulting desk with a test identity.",
        "A partner rank is separate from an admin role. Disable access when the relationship ends."
      ],
      [
        "Reconcile commissions",
        "/dashboard/affiliate /admin/affiliates",
        "Use the direct affiliate link for personal referrals. For a promoter, create a distinct tracked link and set a share inside the partner allocation. Match attribution to a qualifying paid purchase.",
        "Example on a $100 eligible base with a 50% allocation. A direct sale credits $50 to the partner. A 20-point promoter link credits $20 to the promoter and $30 to the partner. The firm retains $50 before costs.",
        "The checkout payment goes to the merchant. Compare earned, requested and paid commissions before settling a withdrawal separately."
      ],
      [
        "Run a referral contest",
        "/contest /dashboard/contest /admin/contest",
        "Check the public contest rules and dates. Traders use the contest area to follow their referral progress. Review qualifying referrals in Contest Referrals.",
        "For an eligible reward, follow the reward checkout path. Confirm redemption against the right customer and resulting order.",
        "A sign-in, a qualified contest referral and a commissionable purchase are separate events."
      ],
      [
        "Publish an announcement",
        "/admin/broadcasts /admin/broadcasts/[id] /dashboard/announcements /dashboard/announcements/[id]",
        "Create a draft with a title, summary, body, optional image and destination. Review audience, popup behaviour and expiry. Preview on a narrow screen.",
        "Publish only after approval. Check the announcement list and detail view with an eligible test account. Edit a correction or archive an expired campaign.",
        "Use individual support for private information. Do not include account details in a dashboard popup."
      ],
      [
        "Resolve a support case",
        "/dashboard/support /admin/tickets /admin/tickets/[id] /admin/assistant",
        "Open the trader conversation, correlate the account and event time, and inspect the relevant purchase or execution. Use Assistant Log for recurring questions.",
        "Reply in the ticket. Sent means no confirmed view. Read records the first visible view in the active trader conversation. Allow about 20 seconds for the open admin view to refresh.",
        "Confirm the fix before resolving. For expired Access activation, check pass and payment status before authorising a reopened window."
      ]
    ]
  ],
  [
    "Admin & infrastructure",
    "Observe → Investigate → Confirm",
    [
      [
        "Start a shift",
        "/admin /admin/customers /admin/customers/[id] /admin/notifications",
        "Review Overview and Notifications for changes. Search Customer 360 and confirm the correct trader before opening a detailed record.",
        "Trace purchases, linked accounts, KYC, tickets and payouts. Compare the timestamps and document the next owner and follow-up.",
        "Use a test profile during training. Keep personal records and internal notes out of buyer exports."
      ],
      [
        "Review business performance",
        "/admin/reports /admin/stats",
        "Select the reporting period and compare paid purchases against payment records. Reconcile refunds, payouts, commissions and expenses before stating profit.",
        "For conversion, define the cohort and divide distinct buyers by eligible visitors or sign-ups from that cohort. Label the denominator and date range.",
        "Use Stats to review public figures. Show buyers reconciled evidence separately and remove identifying information."
      ],
      [
        "Manage content and access",
        "/admin/cms /admin/cms/[pageKey] /admin/faqs /admin/page-directory /admin/settings /admin/roles /admin/master-guide",
        "Use Page Directory to locate the target page. In CMS select its editable content, review copy and check the public result. Keep FAQs aligned with rules and policy pages.",
        "Use Settings for site configuration. In Roles & Permissions assign the minimum finance, support or marketing role. Reserve super admin for ownership responsibilities.",
        "This guide is read-only. It does not grant the permissions needed to perform the workflows."
      ],
      [
        "Investigate a trading alert",
        "/admin/trading/dashboard /admin/trading/platforms",
        "Open Risk Dashboard and match the alert to the trading account. Compare equity, floating P&L, phase, open exposure and loss limits at the event time.",
        "Check the daily baseline across the New York rollover. Inspect the affected platform connection and quote timestamps. Compare the same instrument across accounts.",
        "Escalate stale prices or conflicting calculations. Preserve order IDs and times before considering any correction."
      ],
      [
        "Respond to an outage",
        "/admin/infrastructure-health /status /admin/api-logs /admin/audit",
        "Vercel serves the apps. Supabase holds identity and application records. The Oracle risk worker consumes quotes and evaluates protections. Check the public status and internal incident history.",
        "Compare sample and evaluation times, worker heartbeat and symbol freshness. A working crypto feed does not confirm gold or forex. Check backup quotes and market sessions individually.",
        "Use API logs for failures and Audit Logs for operator changes. Escalate with timestamps. Confirm fresh quotes and repeated healthy risk cycles before announcing recovery."
      ]
    ]
  ],
  [
    "Ownership handover",
    "Scope → Demonstrate → Transfer",
    [
      [
        "Walk a buyer through the product",
        "",
        "Start with Challenges and the checkout summary. Use a test account to show dashboard objectives, a chart, a closed trade, a journal entry and a payout status.",
        "Show the corresponding administrative review path with anonymised records. Demonstrate a support receipt and an incident timeline. Separate fixed examples from live evidence.",
        "Use Print guide to share the handbook. Review it for disclosure before distributing. A walkthrough never requires giving out owner credentials."
      ],
      [
        "Prepare the transfer inventory",
        "",
        "List the website and terminal repositories, domain and DNS, deployments, database and storage, worker host, email, payment gateway and data suppliers. Assign an owner to each.",
        "Verify contracts, data rights, recurring costs, backup restoration and rollback access. Reconcile outstanding activations, disputes, payouts and partner balances at a recorded cut-off.",
        "After authorised transfer, rotate credentials through secure channels, remove obsolete access and verify sign-in, support, account visibility and feed health."
      ],
      [
        "Onboard a new employee",
        "",
        "Support should trace a sample ticket to an account. Finance should reconcile an example payment and payout. Marketing should draft a campaign without publishing.",
        "Ask the employee to demonstrate their workflow, explain one exception and identify the escalation owner. Verify their role cannot access unrelated customer data.",
        "Review access again after training. Update this handbook when a workflow, provider or product changes."
      ]
    ]
  ]
];
