export type NewsItem = { title: string; link: string; date: string; desc: string };

export function strip(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'");
}

export async function getNews(query: string): Promise<NewsItem[]> {
  const params = new URLSearchParams({ query, display: "8", sort: "date" });
  const res = await fetch(`https://openapi.naver.com/v1/search/news.json?${params}`, {
    headers: {
      "X-Naver-Client-Id": process.env.NAVER_CLIENT_ID!,
      "X-Naver-Client-Secret": process.env.NAVER_CLIENT_SECRET!,
    },
    cache: "no-store",
  });
  const data = await res.json();
  if (!data.items) throw new Error(`네이버 뉴스 조회 실패: ${data.errorMessage ?? `HTTP ${res.status}`}`);
  return (data.items as Record<string, string>[]).map((it) => ({
    title: strip(it.title),
    link: it.link,
    date: it.pubDate,
    desc: strip(it.description),
  }));
}
