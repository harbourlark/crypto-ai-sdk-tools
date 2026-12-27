import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cexBaseFromSymbol,
  cleanMarketSymbol,
  formatExchangeError,
  hyperliquidMarketLabel,
} from "../dist/index.js";

describe("Hyperliquid symbol helpers", () => {
  it("keeps Hyperliquid coin characters and rejects junk", () => {
    assert.equal(cleanMarketSymbol(" PURR/USDC "), "PURR/USDC");
    assert.equal(cleanMarketSymbol("xyz:TSLA"), "xyz:TSLA");
    assert.equal(cleanMarketSymbol("@107"), "@107");
    assert.throws(() => cleanMarketSymbol(""), /Invalid asset symbol/);
    assert.throws(() => cleanMarketSymbol("BTC USDT"), /Invalid asset symbol/);
  });

  it("derives the base asset for the other nine exchanges", () => {
    assert.equal(cexBaseFromSymbol("btc-usdt"), "BTC");
    assert.equal(cexBaseFromSymbol("ETH/USDC"), "ETH");
    assert.equal(cexBaseFromSymbol("PURR/USDC"), "PURR");
    assert.equal(cexBaseFromSymbol("SOL_PERP"), "SOL");
    assert.equal(cexBaseFromSymbol("xyz:TSLA"), null);
    assert.equal(cexBaseFromSymbol("@107"), null);
  });

  it("labels spot markets without -PERP", () => {
    assert.equal(hyperliquidMarketLabel({ canonicalName: "kPEPE", kind: "perp" }), "kPEPE-PERP");
    assert.equal(hyperliquidMarketLabel({ canonicalName: "xyz:TSLA", kind: "hip3" }), "xyz:TSLA-PERP");
    assert.equal(hyperliquidMarketLabel({ canonicalName: "PURR/USDC", kind: "spot" }), "PURR/USDC");
    assert.equal(hyperliquidMarketLabel({ canonicalName: "@107", kind: "spot" }), "@107");
  });

  it("drops the SDK metadata hint from unknown Hyperliquid asset errors", () => {
    const err = new Error(
      'Unknown Hyperliquid asset "NOTACOIN". Coin names are case-sensitive; try the upper-case symbol. Call refreshAssetMetadata() after a new listing.',
    );
    assert.equal(formatExchangeError(err), 'Unknown Hyperliquid asset "NOTACOIN".');
    assert.equal(formatExchangeError({ msg: "Invalid symbol.", code: -1121 }), "Invalid symbol. (code -1121)");
  });
});
