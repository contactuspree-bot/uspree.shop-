"use client";

import { useState, useEffect } from "react";

const DEFAULT_RATE_PER_LB = 7.99;
const DEFAULT_SERVICE_PERCENT = 10;
const DEFAULT_BDT_RATE = 126;
const GRAMS_PER_LB = 453.592;

// Fixed packaging additions, in grams (kept alongside the new lb-based formula)
const SHIPPING_BAG_GRAMS = 15; // poly mailer / shipping bag
const BUBBLE_WRAP_GRAMS = 25; // bubble wrap

// Round UP to nearest 0.5 lb increment (standard courier chargeable weight rounding)
function roundChargeableWeight(lb) {
  if (lb <= 0) return 0.5;
  return Math.ceil(lb / 0.5) * 0.5;
}

export default function ShipCalcV2() {
  const [input, setInput] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [ratePerLb, setRatePerLb] = useState(DEFAULT_RATE_PER_LB);
  const [servicePercent, setServicePercent] = useState(DEFAULT_SERVICE_PERCENT);
  const [bdtRate, setBdtRate] = useState(DEFAULT_BDT_RATE);
  const [otherFee, setOtherFee] = useState(0);
  const [otherFeeLabel, setOtherFeeLabel] = useState("");
  const [showSettings, setShowSettings] = useState(false);

  const [manualOverride, setManualOverride] = useState(false);
  const [manualGrams, setManualGrams] = useState("");

  // Bottom order-total section (product price + tax + shipping + customs + service)
  const [orderProductPrice, setOrderProductPrice] = useState(0);
  const [orderTaxPercent, setOrderTaxPercent] = useState(0);
  const [orderShipping, setOrderShipping] = useState(0);
  const [orderCustoms, setOrderCustoms] = useState(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("uspree-settings");
      if (saved) {
        const s = JSON.parse(saved);
        setRatePerLb(s.ratePerLb ?? DEFAULT_RATE_PER_LB);
        setServicePercent(s.servicePercent ?? DEFAULT_SERVICE_PERCENT);
        setBdtRate(s.bdtRate ?? DEFAULT_BDT_RATE);
        setOtherFee(s.otherFee ?? 0);
        setOtherFeeLabel(s.otherFeeLabel ?? "");
        setOrderTaxPercent(s.orderTaxPercent ?? 0);
      }
    } catch (e) {}
  }, []);

  const persist = (next) => {
    try {
      localStorage.setItem("uspree-settings", JSON.stringify(next));
    } catch (e) {}
  };

  const updateSetting = (key, value) => {
    const next = {
      ratePerLb: key === "ratePerLb" ? value : ratePerLb,
      servicePercent: key === "servicePercent" ? value : servicePercent,
      bdtRate: key === "bdtRate" ? value : bdtRate,
      otherFee: key === "otherFee" ? value : otherFee,
      otherFeeLabel: key === "otherFeeLabel" ? value : otherFeeLabel,
      orderTaxPercent: key === "orderTaxPercent" ? value : orderTaxPercent,
    };
    if (key === "ratePerLb") setRatePerLb(value);
    if (key === "servicePercent") setServicePercent(value);
    if (key === "bdtRate") setBdtRate(value);
    if (key === "otherFee") setOtherFee(value);
    if (key === "otherFeeLabel") setOtherFeeLabel(value);
    if (key === "orderTaxPercent") setOrderTaxPercent(value);
    persist(next);
  };

  const calculate = async () => {
    if (!input.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    setManualOverride(false);
    setManualGrams("");
    setOrderShipping(0);

    try {
      const response = await fetch("/api/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
      });
      const parsed = await response.json();
      if (!response.ok || parsed.error) throw new Error(parsed.error || "failed");
      setResult(parsed);
    } catch (err) {
      setError("Couldn't get a result. Try pasting more detail (product name + key specs), then try again.");
    }
    setLoading(false);
  };

  // === core calculation ===
  // result.final_weight_lb_min/max already = product + packaging + protection + box (lb)
  // We then add the fixed shipping bag + bubble wrap (grams) on top, then round up to 0.5lb for billing.
  const getFinalWeight = () => {
    if (!result) return null;

    if (manualOverride && manualGrams !== "") {
      const g = parseFloat(manualGrams);
      return {
        lbMin: g / GRAMS_PER_LB,
        lbMax: g / GRAMS_PER_LB,
        gMin: g,
        gMax: g,
      };
    }

    const baseLbMin = result.final_weight_lb_min || 0;
    const baseLbMax = result.final_weight_lb_max || 0;

    const extraLb = (SHIPPING_BAG_GRAMS + BUBBLE_WRAP_GRAMS) / GRAMS_PER_LB;

    const lbMin = baseLbMin + extraLb;
    const lbMax = baseLbMax + extraLb;

    return {
      lbMin,
      lbMax,
      gMin: lbMin * GRAMS_PER_LB,
      gMax: lbMax * GRAMS_PER_LB,
    };
  };

  const finalWeight = getFinalWeight();

  const computeCosts = () => {
    if (!finalWeight) return null;

    const chargeableLbMin = roundChargeableWeight(finalWeight.lbMin);
    const chargeableLbMax = roundChargeableWeight(finalWeight.lbMax);

    const shipMin = chargeableLbMin * ratePerLb;
    const shipMax = chargeableLbMax * ratePerLb;

    const serviceMin = shipMin * (servicePercent / 100);
    const serviceMax = shipMax * (servicePercent / 100);

    const otherMin = otherFee || 0;
    const otherMax = otherFee || 0;

    const totalUsdMin = shipMin + serviceMin + otherMin;
    const totalUsdMax = shipMax + serviceMax + otherMax;

    const totalBdtMin = totalUsdMin * bdtRate;
    const totalBdtMax = totalUsdMax * bdtRate;

    return {
      chargeableLbMin, chargeableLbMax,
      shipMin, shipMax, serviceMin, serviceMax,
      otherMin, otherMax, totalUsdMin, totalUsdMax, totalBdtMin, totalBdtMax,
    };
  };

  const costs = computeCosts();
  const fmt = (n) => (n === undefined || n === null || isNaN(n) ? "—" : n.toFixed(2));
  const fmtBdt = (n) => (n === undefined || n === null || isNaN(n) ? "—" : Math.round(n).toLocaleString());

  return (
    <div style={{
      minHeight: "100vh", background: "#0a0a0f",
      backgroundImage: "radial-gradient(ellipse at 20% 20%, rgba(0,180,255,0.07) 0%, transparent 60%), radial-gradient(ellipse at 80% 80%, rgba(120,0,255,0.07) 0%, transparent 60%)",
      fontFamily: "'DM Mono', 'Courier New', monospace", color: "#e8e8f0",
      display: "flex", flexDirection: "column", alignItems: "center",
    }}>
      {/* Header */}
      <div style={{
        width: "100%", borderBottom: "1px solid rgba(255,255,255,0.07)",
        padding: "24px 28px 18px", display: "flex", alignItems: "center", gap: 14, boxSizing: "border-box",
      }}>
        <div style={{
          width: 36, height: 36, background: "linear-gradient(135deg, #00b4ff, #7c3aed)",
          borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0,
        }}>📦</div>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "0.03em", color: "#fff" }}>USpree Shipping Calculator</div>
          <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", letterSpacing: "0.07em", marginTop: 2 }}>
            USA → BANGLADESH
          </div>
        </div>
        <button
          onClick={() => setShowSettings(!showSettings)}
          style={{
            marginLeft: "auto", background: showSettings ? "rgba(0,180,255,0.15)" : "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.12)", borderRadius: 8, color: "#fff",
            padding: "8px 14px", fontSize: 11, fontFamily: "inherit", letterSpacing: "0.05em", cursor: "pointer",
          }}
        >
          ⚙ SETTINGS
        </button>
      </div>

      <div style={{ width: "100%", maxWidth: 680, padding: "28px 22px", boxSizing: "border-box" }}>

        {/* Settings */}
        {showSettings && (
          <div style={{
            marginBottom: 24, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.10)",
            borderRadius: 14, padding: "20px 22px",
          }}>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", letterSpacing: "0.1em", marginBottom: 16 }}>
              RATES & FEES
            </div>
            <SettingRow label="Rate per lb ($)" value={ratePerLb} onChange={(v) => updateSetting("ratePerLb", v)} step={0.01} />
            <SettingRow label="Service charge (%)" value={servicePercent} onChange={(v) => updateSetting("servicePercent", v)} step={1} />
            <SettingRow label="USD → BDT rate" value={bdtRate} onChange={(v) => updateSetting("bdtRate", v)} step={1} />

            <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "16px 0" }} />

            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", letterSpacing: "0.1em", marginBottom: 12 }}>
              OTHER (CUSTOM FEE)
            </div>
            <div style={{ marginBottom: 10 }}>
              <input
                type="text"
                placeholder="Label (e.g. handling fee) — optional"
                value={otherFeeLabel}
                onChange={(e) => updateSetting("otherFeeLabel", e.target.value)}
                style={{
                  width: "100%", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
                  borderRadius: 6, padding: "8px 10px", color: "#fff", fontSize: 12.5, fontFamily: "inherit", outline: "none", boxSizing: "border-box",
                }}
              />
            </div>
            <SettingRow label="Amount ($)" value={otherFee} onChange={(v) => updateSetting("otherFee", v)} step={0.5} />

            <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "16px 0" }} />

            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", letterSpacing: "0.1em", marginBottom: 12 }}>
              ORDER TOTAL SECTION DEFAULT
            </div>
            <SettingRow label="NYC tax (%)" value={orderTaxPercent} onChange={(v) => updateSetting("orderTaxPercent", v)} step={0.125} />

            <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.3)", marginTop: 10, lineHeight: 1.6 }}>
              💡 Saved automatically on this device.
            </div>
          </div>
        )}

        {/* Input */}
        <div style={{ marginBottom: 18 }}>
          <label style={{ display: "block", fontSize: 11, letterSpacing: "0.1em", color: "rgba(255,255,255,0.4)", marginBottom: 10 }}>
            PASTE PRODUCT NAME OR LINK
          </label>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Paste a product name, listing, or URL..."
            rows={4}
            style={{
              width: "100%", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.10)",
              borderRadius: 12, padding: "16px 18px", color: "#e8e8f0", fontSize: 13, fontFamily: "inherit",
              lineHeight: 1.7, resize: "vertical", outline: "none", boxSizing: "border-box",
            }}
          />
        </div>

        <button
          onClick={calculate}
          disabled={loading || !input.trim()}
          style={{
            width: "100%", padding: "15px",
            background: loading ? "rgba(0,180,255,0.15)" : "linear-gradient(135deg, #00b4ff, #7c3aed)",
            border: "none", borderRadius: 10, color: "#fff", fontSize: 13, fontFamily: "inherit",
            fontWeight: 700, letterSpacing: "0.1em",
            cursor: loading || !input.trim() ? "not-allowed" : "pointer",
            opacity: !input.trim() ? 0.5 : 1,
          }}
        >
          {loading ? "⏳ CALCULATING..." : "⚡ CALCULATE"}
        </button>

        {error && <div style={{ marginTop: 14, color: "#ff5252", fontSize: 13, textAlign: "center" }}>{error}</div>}

        {/* Result */}
        {result && costs && (
          <div style={{
            marginTop: 28, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 16, overflow: "hidden",
          }}>
            <div style={{ padding: "16px 22px", borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(0,180,255,0.05)" }}>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", letterSpacing: "0.1em", marginBottom: 4 }}>PRODUCT</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: "#fff" }}>{result.product_name}</div>
            </div>

            {/* Customs warning */}
            {result.needs_customs_warning && (
              <div style={{
                padding: "14px 22px", background: "rgba(255,179,0,0.12)", borderBottom: "1px solid rgba(255,179,0,0.25)",
                display: "flex", gap: 10, alignItems: "flex-start",
              }}>
                <span style={{ fontSize: 16 }}>⚠️</span>
                <div style={{ fontSize: 12.5, color: "#ffb300", lineHeight: 1.6 }}>
                  Customs duty may apply for this product{result.warning_category ? ` (${result.warning_category})` : ""}.
                  Contact USpree support for details.
                </div>
              </div>
            )}

            {/* No tax likely sign — same style as customs warning */}
            {result.likely_no_sales_tax && (
              <div style={{
                padding: "14px 22px", background: "rgba(255,179,0,0.12)", borderBottom: "1px solid rgba(255,179,0,0.25)",
                display: "flex", gap: 10, alignItems: "flex-start",
              }}>
                <span style={{ fontSize: 16 }}>⚠️</span>
                <div style={{ fontSize: 12.5, color: "#ffb300", lineHeight: 1.6 }}>
                  Tax may not apply for this product. Contact USpree support for details.
                </div>
              </div>
            )}

            {/* Weight */}
            <div style={{ padding: "18px 22px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", letterSpacing: "0.1em", marginBottom: 14 }}>
                WEIGHT BREAKDOWN
              </div>

              {!manualOverride ? (
                <>
                  <RowLb label="Product weight" min={result.product_weight_lb_min} max={result.product_weight_lb_max} />
                  <RowLb label="Packaging added" min={result.packaging_weight_lb_min} max={result.packaging_weight_lb_max} accent="rgba(0,180,255,0.7)" />
                  <RowLb label="Shipping bag + bubble wrap" min={(SHIPPING_BAG_GRAMS + BUBBLE_WRAP_GRAMS) / GRAMS_PER_LB} max={(SHIPPING_BAG_GRAMS + BUBBLE_WRAP_GRAMS) / GRAMS_PER_LB} accent="rgba(0,180,255,0.7)" />
                  <Divider />
                  <RowBoth label="Final packed weight" lbMin={finalWeight.lbMin} lbMax={finalWeight.lbMax} gMin={finalWeight.gMin} gMax={finalWeight.gMax} bold accent="#fff" />
                  <div style={{ marginTop: 8 }}>
                    <RowLb label="Chargeable weight (rounded up)" min={costs.chargeableLbMin} max={costs.chargeableLbMax} bold accent="#00b4ff" />
                  </div>
                </>
              ) : (
                <RowBoth label="Manual weight (override)" lbMin={finalWeight.lbMin} lbMax={finalWeight.lbMax} gMin={finalWeight.gMin} gMax={finalWeight.gMax} bold accent="#fff" />
              )}

              <div style={{ marginTop: 14 }}>
                {!manualOverride ? (
                  <button
                    onClick={() => setManualOverride(true)}
                    style={{
                      background: "none", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 6,
                      color: "rgba(255,255,255,0.5)", fontSize: 11, fontFamily: "inherit", padding: "6px 12px", cursor: "pointer",
                    }}
                  >
                    ✏️ Override weight manually (grams)
                  </button>
                ) : (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="number"
                      placeholder="grams"
                      value={manualGrams}
                      onChange={(e) => setManualGrams(e.target.value)}
                      style={{
                        width: 100, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
                        borderRadius: 6, padding: "6px 10px", color: "#fff", fontSize: 12.5, fontFamily: "inherit", outline: "none",
                      }}
                    />
                    <button
                      onClick={() => { setManualOverride(false); setManualGrams(""); }}
                      style={{
                        background: "none", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 6,
                        color: "rgba(255,255,255,0.5)", fontSize: 11, fontFamily: "inherit", padding: "6px 12px", cursor: "pointer",
                      }}
                    >
                      Reset to estimate
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Cost */}
            <div style={{ padding: "18px 22px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", letterSpacing: "0.1em", marginBottom: 14 }}>
                SHIPPING COST
              </div>
              <Row label={`Shipping ($${ratePerLb}/lb × ${fmt(costs.chargeableLbMin)}–${fmt(costs.chargeableLbMax)} lb)`} min={costs.shipMin} max={costs.shipMax} unit="$" isMoney bold accent="#00b4ff" />
              <div style={{ marginTop: 10 }}>
                <Row label="Shipping (BDT)" min={costs.shipMin * bdtRate} max={costs.shipMax * bdtRate} unit="৳" isMoney bold accent="#fff" isBdt />
              </div>

              {costs.chargeableLbMin < 1 && (
                <div style={{
                  marginTop: 14, padding: "10px 14px", background: "rgba(255,179,0,0.10)",
                  border: "1px solid rgba(255,179,0,0.25)", borderRadius: 8,
                  fontSize: 11.5, color: "#ffb300", lineHeight: 1.6,
                }}>
                  ⚠️ Order is under 1 lb — consider adding $1 extra to the total.
                </div>
              )}
            </div>

            {/* Order Total — fully editable section */}
            <div style={{ padding: "18px 22px" }}>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", letterSpacing: "0.1em", marginBottom: 4 }}>
                ORDER TOTAL (EDITABLE)
              </div>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.3)", marginBottom: 16, lineHeight: 1.5 }}>
                Product price + tax + shipping + customs + service charge
              </div>

              <EditableMoneyRow label="Product price ($)" value={orderProductPrice} onChange={setOrderProductPrice} />

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)" }}>NYC tax</span>
                  <input
                    type="number"
                    step={0.125}
                    value={orderTaxPercent}
                    onChange={(e) => updateSetting("orderTaxPercent", parseFloat(e.target.value) || 0)}
                    style={{
                      width: 50, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: 6, padding: "4px 6px", color: "#fff", fontSize: 12, fontFamily: "inherit", textAlign: "right", outline: "none",
                    }}
                  />
                  <span style={{ fontSize: 12, color: "rgba(255,255,255,0.4)" }}>%</span>
                </div>
                <span style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,0.7)" }}>
                  ${(orderProductPrice * (orderTaxPercent / 100)).toFixed(2)}
                </span>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)" }}>Shipping ($)</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button
                    onClick={() => setOrderShipping(parseFloat(((costs.shipMin + costs.shipMax) / 2).toFixed(2)))}
                    style={{
                      background: "rgba(0,180,255,0.12)", border: "1px solid rgba(0,180,255,0.3)", borderRadius: 6,
                      color: "#00b4ff", fontSize: 10, fontFamily: "inherit", padding: "4px 8px", cursor: "pointer",
                    }}
                  >
                    use ${fmt((costs.shipMin + costs.shipMax) / 2)}
                  </button>
                  <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.4)" }}>$</span>
                  <input
                    type="number"
                    step={0.01}
                    value={orderShipping}
                    onChange={(e) => setOrderShipping(parseFloat(e.target.value) || 0)}
                    style={{
                      width: 80, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: 6, padding: "6px 10px", color: "#fff", fontSize: 13, fontFamily: "inherit", textAlign: "right", outline: "none",
                    }}
                  />
                </div>
              </div>
              <EditableMoneyRow label="Customs ($)" value={orderCustoms} onChange={setOrderCustoms} />

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)" }}>Service charge</span>
                  <input
                    type="number"
                    step={1}
                    value={servicePercent}
                    onChange={(e) => updateSetting("servicePercent", parseFloat(e.target.value) || 0)}
                    style={{
                      width: 50, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: 6, padding: "4px 6px", color: "#fff", fontSize: 12, fontFamily: "inherit", textAlign: "right", outline: "none",
                    }}
                  />
                  <span style={{ fontSize: 12, color: "rgba(255,255,255,0.4)" }}>%</span>
                </div>
                <span style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,0.7)" }}>
                  ${((orderProductPrice + orderProductPrice * (orderTaxPercent / 100) + orderShipping + orderCustoms) * (servicePercent / 100)).toFixed(2)}
                </span>
              </div>

              <Divider />

              {(() => {
                const tax = orderProductPrice * (orderTaxPercent / 100);
                const service = (orderProductPrice + tax + orderShipping + orderCustoms) * (servicePercent / 100);
                const totalUsd = orderProductPrice + tax + orderShipping + orderCustoms + service;
                const totalBdt = totalUsd * bdtRate;
                return (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 9 }}>
                      <span style={{ fontSize: 13, color: "#fff", fontWeight: 700 }}>Total (USD)</span>
                      <span style={{ fontSize: 15, fontWeight: 800, color: "#00b4ff" }}>${totalUsd.toFixed(2)}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 13, color: "#fff", fontWeight: 700 }}>Total (BDT)</span>
                      <span style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}>৳{Math.round(totalBdt).toLocaleString()}</span>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}
      </div>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 6px; } ::-webkit-scrollbar-track { background: transparent; } ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 3px; }
      `}</style>
    </div>
  );
}

function Row({ label, min, max, unit, bold, accent, isMoney, isBdt }) {
  const fmt = (n) => (n === undefined || n === null || isNaN(n) ? "—" : n.toFixed(2));
  const fmtBdt = (n) => (n === undefined || n === null || isNaN(n) ? "—" : Math.round(n).toLocaleString());
  let display;
  if (isBdt) {
    display = `৳${fmtBdt(min)} – ৳${fmtBdt(max)}`;
  } else if (isMoney) {
    display = `$${fmt(min)} – $${fmt(max)}`;
  } else {
    display = `${Math.round(min)} – ${Math.round(max)} ${unit}`;
  }
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 9 }}>
      <span style={{ fontSize: 12.5, color: bold ? "#fff" : "rgba(255,255,255,0.5)", fontWeight: bold ? 700 : 400 }}>{label}</span>
      <span style={{ fontSize: bold ? 14.5 : 12.5, fontWeight: bold ? 800 : 600, color: accent || "rgba(255,255,255,0.7)", letterSpacing: "0.02em" }}>
        {display}
      </span>
    </div>
  );
}

function RowLb({ label, min, max, bold, accent }) {
  const fmt = (n) => (n === undefined || n === null || isNaN(n) ? "—" : n.toFixed(2));
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 9 }}>
      <span style={{ fontSize: 12.5, color: bold ? "#fff" : "rgba(255,255,255,0.5)", fontWeight: bold ? 700 : 400 }}>{label}</span>
      <span style={{ fontSize: bold ? 14.5 : 12.5, fontWeight: bold ? 800 : 600, color: accent || "rgba(255,255,255,0.7)", letterSpacing: "0.02em" }}>
        {fmt(min)} – {fmt(max)} lb
      </span>
    </div>
  );
}

function RowBoth({ label, lbMin, lbMax, gMin, gMax, bold, accent }) {
  const fmtLb = (n) => (n === undefined || n === null || isNaN(n) ? "—" : n.toFixed(2));
  const fmtG = (n) => (n === undefined || n === null || isNaN(n) ? "—" : Math.round(n));
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 9 }}>
      <span style={{ fontSize: 12.5, color: bold ? "#fff" : "rgba(255,255,255,0.5)", fontWeight: bold ? 700 : 400 }}>{label}</span>
      <div style={{ textAlign: "right" }}>
        <div style={{ fontSize: bold ? 14.5 : 12.5, fontWeight: bold ? 800 : 600, color: accent || "rgba(255,255,255,0.7)", letterSpacing: "0.02em" }}>
          {fmtLb(lbMin)} – {fmtLb(lbMax)} lb
        </div>
        <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.35)", marginTop: 2 }}>
          {fmtG(gMin)} – {fmtG(gMax)} g
        </div>
      </div>
    </div>
  );
}

function Divider() {
  return <div style={{ height: 1, background: "rgba(255,255,255,0.07)", margin: "10px 0" }} />;
}

function EditableMoneyRow({ label, value, onChange, readOnly }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
      <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.55)" }}>{label}</span>
      {readOnly ? (
        <span style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,0.7)" }}>
          ${value.toFixed(2)}
        </span>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.4)" }}>$</span>
          <input
            type="number"
            step={0.01}
            value={value}
            onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
            style={{
              width: 90, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
              borderRadius: 6, padding: "6px 10px", color: "#fff", fontSize: 13, fontFamily: "inherit", textAlign: "right", outline: "none",
            }}
          />
        </div>
      )}
    </div>
  );
}

function SettingRow({ label, value, onChange, step }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
      <span style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)" }}>{label}</span>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        style={{
          width: 90, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 6, padding: "6px 10px", color: "#fff", fontSize: 13, fontFamily: "inherit", textAlign: "right", outline: "none",
        }}
      />
    </div>
  );
}
