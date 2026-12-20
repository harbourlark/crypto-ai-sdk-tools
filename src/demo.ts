import { createCryptoMarketTools } from "./tools.js";

const toolContext = {
  toolCallId: "local-demo",
  messages: [],
  context: {},
};

function isAsyncIterable<T>(value: T | AsyncIterable<T>): value is AsyncIterable<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    Symbol.asyncIterator in value
  );
}

async function resolveResult<T>(
  pending: PromiseLike<T | AsyncIterable<T>> | T | AsyncIterable<T>,
): Promise<T> {
  const value = await pending;
  if (!isAsyncIterable(value)) {
    return value;
  }
  let last: T | undefined;
  for await (const chunk of value) {
    last = chunk;
  }
  if (last === undefined) {
    throw new Error("Tool yielded no output.");
  }
  return last;
}

async function run(): Promise<void> {
  const tools = createCryptoMarketTools();

  const supported = await resolveResult(
    tools.listSupportedExchanges.execute({}, toolContext),
  );
  console.log(
    `Supported exchanges (${supported.count}):`,
    supported.exchanges.map((e) => e.id).join(", "),
  );

  const hlPerps = await resolveResult(
    tools.getHyperliquidPerpSnapshot.execute(
      { coins: ["BTC", "ETH", "SOL"], limit: 3 },
      toolContext,
    ),
  );
  console.log("\nHyperliquid perp snapshot:");
  console.table(hlPerps.markets);

  const hlCandles = await resolveResult(
    tools.getHyperliquidCandles.execute(
      { coin: "BTC", interval: "1h", limit: 3 },
      toolContext,
    ),
  );
  console.log(`\nHyperliquid BTC 1h candles (latest ${hlCandles.count}):`);
  console.table(hlCandles.candles);

  const hlDepth = await resolveResult(
    tools.getOrderBookDepth.execute(
      { exchange: "hyperliquid", symbol: "BTC", bandBps: 10, notionalUsd: 50_000, depth: 50 },
      toolContext,
    ),
  );
  console.log("\nHyperliquid BTC L2 depth ($50k notional, 10 bps band):");
  console.log(hlDepth.summary);

  const quotes = await resolveResult(
    tools.getCrossExchangeQuotes.execute({ symbol: "BTC" }, toolContext),
  );
  console.log(
    `\nCross-exchange BTC quotes (${quotes.succeededCount}/${quotes.queriedExchanges} live, dispersion ${quotes.crossVenueDispersionBps ?? "n/a"} bps):`,
  );
  console.table(quotes.quotes);
  if (quotes.errors.length > 0) {
    console.log("Exchange errors:", quotes.errors);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
