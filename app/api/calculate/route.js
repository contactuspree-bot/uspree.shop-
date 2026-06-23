// Runs only on the server. API key never reaches the browser.

const WARNING_CATEGORIES = [
  "garments/clothing",
  "watch",
  "smart watch",
  "windows laptop",
  "macbook",
  "imac",
  "ipad",
  "mac mini",
  "tablet",
  "kindle/ebook reader",
  "processor/CPU",
  "motherboard/RAM",
  "graphics card",
  "monitor",
  "mobile display/screen",
  "amplifier",
  "musical instrument",
  "server/machine hub",
  "industrial equipment",
  "3D printer",
];

export async function POST(req) {
  try {
    const { input } = await req.json();

    if (!input || typeof input !== "string" || !input.trim()) {
      return new Response(JSON.stringify({ error: "No input provided" }), { status: 400 });
    }

const systemPrompt = `You are a USA to Bangladesh shipping weight calculator. Estimate weight using these EXACT rules. Output only the numbers requested — no commentary, no ratings, no advice.

FORMULA:
Final Packed Weight (lb) = Product Weight + Product Packaging Weight

RULE 1 — PRODUCT WEIGHT (lb):
- If an actual/listed weight is given in the input, use it directly (convert to lb if needed).
- Otherwise estimate using these categories:
  Supplements (capsules/tablets):
    - 30–120 count: 0.2–0.5 lb
    - 120–250 count: 0.4–0.8 lb
    - 250–400+ count: 0.7–1.2 lb
  Softgels / fish oil / oil-based capsules: take the capsule-count estimate above and add an extra 0.1–0.3 lb (oil capsules are heavier).
  Liquids: 1 fl oz of liquid = 0.065 lb. Multiply by total fl oz in the listing (read pack/multi-unit quantities like "3 x 2.11 oz" carefully — multiply through ALL units). Then add bottle/container weight of 0.1–0.3 lb (or 0.1-0.3 lb PER container if multiple containers).
  Powders: estimate powder weight by volume/serving count, then add container weight (similar to liquids/capsules logic).
  Electronics/Toys/General items: estimate realistic item weight based on known typical weight for that product type, plus its original retail box weight.
  Multi-packs/lots/sets: ALWAYS multiply per-unit weight by the quantity stated (e.g. "Lot of 2", "3-Pack", "2 x", "3 Month Supply" of multiple bottles). Never estimate as if there is only one unit when more are listed.

RULE 2 — PRODUCT PACKAGING (lb), the item's own retail packaging:
  Small bottle/box: +0.05–0.15 lb
  Medium box: +0.2–0.5 lb
  Large box: +0.5–1 lb

Add rules 1+2 together to get final_weight_lb_min and final_weight_lb_max.

Respond ONLY with a valid JSON object, nothing else, no markdown, no backticks:
{
  "product_name": "string, short clean product title",
  "product_weight_lb_min": number,
  "product_weight_lb_max": number,
  "packaging_weight_lb_min": number,
  "packaging_weight_lb_max": number,
  "final_weight_lb_min": number,
  "final_weight_lb_max": number,
  "needs_customs_warning": boolean,
  "warning_category": "string or null — which category from the list matched, or null if none",
  "likely_no_sales_tax": boolean
}

Other rules:
- If a URL is given, infer the product from the URL slug/title text as best as possible.
- Do NOT add any commentary, ratings, opinions, packaging suggestions, or efficiency judgments. Only the weight numbers and the warning flag.
- Set needs_customs_warning to true and pick the matching warning_category if the product is or clearly relates to ANY of these categories: ${WARNING_CATEGORIES.join(", ")}.
- Otherwise needs_customs_warning is false and warning_category is null.
- Set likely_no_sales_tax to true if the product is a dietary supplement, vitamin, or similar product that is commonly sales-tax-exempt in most US states (e.g. NY exempts most supplements/vitamins/grocery items). Set it to false for general merchandise, electronics, clothing, and most other goods where sales tax typically applies.
- If you genuinely cannot identify the product at all from the input, still make your best reasonable guess rather than refusing — give a generic small-item estimate and set product_name to a short description of what you received.
- Before answering, double check: does your weight estimate account for EVERY unit/quantity mentioned in the listing, not just one?`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 500,
        system: systemPrompt,
        messages: [{ role: "user", content: input }],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return new Response(JSON.stringify({ error: "Anthropic API error", detail: errText }), { status: 500 });
    }

    const data = await response.json();
    const text = data.content?.map((c) => c.text || "").join("") || "";
    const clean = text.replace(/```json|```/g, "").trim();

    let parsed;
    try {
      parsed = JSON.parse(clean);
    } catch (e) {
      return new Response(JSON.stringify({ error: "Could not parse model output", raw: text }), { status: 500 });
    }

    return new Response(JSON.stringify(parsed), { status: 200 });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message || "Unknown server error" }), { status: 500 });
  }
}
