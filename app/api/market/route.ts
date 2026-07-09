import { NextResponse } from "next/server";
import {
  getIndexQuote,
  getMarketInvestorFlow,
  getVolumeRank,
  getFluctuationRank,
  type IndexQuote,
  type MarketFlowDaily,
  type RankedStock,
} from "@/lib/kis";

type MarketData = {
  kospi: IndexQuote | null;
  kosdaq: IndexQuote | null;
  kospiFlow: MarketFlowDaily[] | null;
  kosdaqFlow: MarketFlowDaily[] | null;
  volumeTop: RankedStock[] | null;
  gainers: RankedStock[] | null;
  losers: RankedStock[] | null;
};

// 기본 화면이라 재방문이 잦은데 KIS 호출 7건이 직렬 큐로 ~2초 걸리므로 60초 캐시
let cache: { at: number; data: MarketData } | null = null;

const val = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);

export async function GET() {
  if (cache && Date.now() - cache.at < 60_000) return NextResponse.json(cache.data);

  const [kospi, kosdaq, kospiFlow, kosdaqFlow, volumeTop, gainers, losers] =
    await Promise.allSettled([
      getIndexQuote("0001"),
      getIndexQuote("1001"),
      getMarketInvestorFlow("0001"),
      getMarketInvestorFlow("1001"),
      getVolumeRank(),
      getFluctuationRank("up"),
      getFluctuationRank("down"),
    ]);

  const data: MarketData = {
    kospi: val(kospi),
    kosdaq: val(kosdaq),
    kospiFlow: val(kospiFlow),
    kosdaqFlow: val(kosdaqFlow),
    volumeTop: val(volumeTop),
    gainers: val(gainers),
    losers: val(losers),
  };
  cache = { at: Date.now(), data };
  return NextResponse.json(data);
}
