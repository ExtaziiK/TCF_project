import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { passPatchForSession, GRANTABLE_PAYMENT_STATUSES } from "./_lib/passes.js";
import { sendPremiumWelcome } from "./_lib/planEmails.js";
import { creditPurchase, sessionPromoCodes, reverseSale } from "./_lib/partners.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabaseAdmin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// Stripe requires the raw request body to verify the webhook signature, so
// Vercel's automatic JSON body parsing must be disabled for this route.
export const config = { api: { bodyParser: false } };

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// current_period_end has moved around across Stripe API versions (top-level
// on the subscription vs. per billing item); check both, and never let a
// missing/odd shape throw - a null premium_until just means "no expiry
// tracked", which rbac.js already treats as an active subscription.
function periodEndISO(subscription) {
  const raw = subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end;
  if (!raw) return null;
  const date = new Date(raw * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// The plan name shown to the user, for the LEGACY recurring subscriptions that
// were sold before the switch to one-time passes. Falls back to the price's own
// nickname or its product name, so any plan still surfaces something real
// rather than a generic label. New purchases take their label from PASSES.
async function planLabelFor(subscription) {
  const price = subscription.items?.data?.[0]?.price;
  if (!price) return null;
  if (price.nickname) return price.nickname;
  let product = price.product;
  if (typeof product === "string") {
    try { product = await stripe.products.retrieve(product); } catch { product = null; }
  }
  return product?.name || null;
}

// Merges (rather than replaces) app_metadata so unrelated fields - like an
// admin's role - are never dropped by a subscription update.
//
// Throws on any failure: the handler then answers 500 and Stripe redelivers
// the event (with backoff, for days). Returning quietly here used to answer
// 200 — "delivered" — so one Supabase hiccup left a paying customer without
// access and nothing would ever retry.
async function setPremiumStatus(userId, patch) {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error) throw new Error(`getUserById(${userId}): ${error.message}`);
  if (!data?.user) return; // the account no longer exists: nothing to grant, nothing to retry
  const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    app_metadata: { ...data.user.app_metadata, ...patch },
  });
  if (updateError) throw new Error(`updateUserById(${userId}): ${updateError.message}`);
}

// Grants a pass for a paid Checkout session. Idempotent (same patch as the
// browser's confirmation, see passPatchForSession), so a redelivery, or the
// browser getting there first, changes nothing.
async function grantPass(session, userId) {
  const { data: existing, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error) throw new Error(`getUserById(${userId}): ${error.message}`);
  const patch = await passPatchForSession(session, stripe, existing?.user?.app_metadata || {});
  if (!patch) { console.error("stripe-webhook: unknown price on", session.id); return; }
  await setPremiumStatus(userId, patch);
  // "Bienvenue dans Premium": what the pass unlocks, once per session
  // (a redelivered webhook does not send it twice). Never throws.
  await sendPremiumWelcome(supabaseAdmin, userId, session.id);
  // The buyer's partner (if any) earns their fixed commission for this plan
  // (api/_lib/partners.js); a partner's code at checkout ties a buyer who had
  // none yet. Idempotent on the session id; never throws.
  await creditPurchase(supabaseAdmin, {
    buyerUserId: userId, codes: await sessionPromoCodes(stripe, session),
    source: "stripe", externalId: `stripe:${session.id}`,
    amount: (session.amount_total || 0) / 100, currency: session.currency,
    plan: patch.plan_label || session.metadata?.plan || null,
    appMetaBefore: existing?.user?.app_metadata || {},
  });
}

// The partner sale of a refunded or disputed card payment loses its
// commission (api/_lib/partners.js reverseSale). The endpoint must be
// subscribed to charge.refunded and charge.dispute.created in Stripe.
async function reversePartnerSale(paymentIntent, why) {
  const pi = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id;
  if (!pi) return;
  const { data } = await stripe.checkout.sessions.list({ payment_intent: pi, limit: 1 });
  const session = data?.[0];
  if (session) await reverseSale(supabaseAdmin, `stripe:${session.id}`, why);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const signature = req.headers["stripe-signature"];
  const rawBody = await readRawBody(req);

  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(`Webhook signature verification failed: ${err.message}`);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        const userId = session.client_reference_id || session.metadata?.supabase_user_id;
        if (!userId) break;

        // A pass (mode: payment) creates no subscription, so there is no billing
        // period to read: the access window comes from our own PASSES table,
        // counted from now.
        //
        // Two statuses grant access. "paid" is the ordinary case. A session
        // settled entirely by a discount — a 100 %-off promotion code — never
        // charges the card, so Stripe reports "no_payment_required" instead;
        // treating only "paid" as valid let the buyer finish checkout and
        // receive nothing. "unpaid" is the one to refuse: it is what an
        // asynchronous method looks like before the funds actually arrive.
        if (!session.subscription) {
          // An "unpaid" session is a delayed method (a bank debit) still
          // clearing: checkout.session.async_payment_succeeded below grants it
          // once the funds arrive.
          if (!GRANTABLE_PAYMENT_STATUSES.includes(session.payment_status)) break;
          // Current metadata goes into the patch so an upgrade cannot shorten
          // access that was already paid for.
          await grantPass(session, userId);
          break;
        }

        // Legacy: sessions created while the site still sold recurring plans.
        const subscription = await stripe.subscriptions.retrieve(session.subscription);
        await setPremiumStatus(userId, {
          plan: "Premium",
          plan_label: await planLabelFor(subscription),
          premium_until: periodEndISO(subscription),
          stripe_customer_id: session.customer,
          stripe_subscription_id: session.subscription,
        });
        break;
      }
      // A delayed payment method (bank debit…) has cleared. Checkout offers
      // whatever methods are enabled in the Stripe dashboard, so this can
      // happen; without this case such a buyer was charged and never got
      // access. The endpoint must be subscribed to this event in Stripe.
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const userId = session.client_reference_id || session.metadata?.supabase_user_id;
        if (userId && !session.subscription) await grantPass(session, userId);
        break;
      }
      case "customer.subscription.updated": {
        const subscription = event.data.object;
        const userId = subscription.metadata?.supabase_user_id;
        if (userId) {
          const active = ["active", "trialing"].includes(subscription.status);
          await setPremiumStatus(userId, {
            plan: active ? "Premium" : "Basic", // free tier, renamed from "Sans papier" 2026-08
            plan_label: active ? await planLabelFor(subscription) : null,
            premium_until: active ? periodEndISO(subscription) : null,
          });
        }
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object;
        const userId = subscription.metadata?.supabase_user_id;
        if (userId) await setPremiumStatus(userId, { plan: "Basic", plan_label: null, premium_until: null }); // free tier, renamed from "Sans papier" 2026-08
        break;
      }
      // Only a FULL refund reverses the sale (a partial one is a goodwill
      // gesture: the pass, and the partner's sale, stand).
      case "charge.refunded": {
        const charge = event.data.object;
        if (charge.refunded) await reversePartnerSale(charge.payment_intent, "remboursé");
        break;
      }
      case "charge.dispute.created": {
        await reversePartnerSale(event.data.object.payment_intent, "contesté");
        break;
      }
      default:
        break;
    }
    res.status(200).json({ received: true });
  } catch (err) {
    // 500 makes Stripe retry the event; the details stay in the logs.
    console.error(`stripe-webhook ${event.type} ${event.id}:`, err.message);
    res.status(500).json({ error: "Webhook handling failed." });
  }
}
