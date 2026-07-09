// 한국 개인투자자 커뮤니티 수집 — scripts/kr_sources.py의 TS 포팅 (UI 노출용)
import { strip } from "./naver";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

export type BoardPost = { date: string; title: string };

// 네이버 종목토론실 최근 게시글 (1~2페이지) — 개인투자자 심리의 직접 지표
export async function getBoardPosts(code: string): Promise<BoardPost[]> {
  const pages = await Promise.all(
    [1, 2].map((page) =>
      fetch(`https://finance.naver.com/item/board.naver?code=${code}&page=${page}`, {
        headers: { "User-Agent": UA },
        cache: "no-store",
      }).then((r) => r.text())
    )
  );
  const posts: BoardPost[] = [];
  for (const html of pages) {
    const titles = [...html.matchAll(/board_read[^>]*title="([^"]+)"/g)].map((m) => strip(m[1]));
    const dates = [...html.matchAll(/<span class="tah p10 gray03">([\d.]+ [\d:]+)<\/span>/g)].map(
      (m) => m[1]
    );
    for (let i = 0; i < Math.min(titles.length, dates.length); i++) {
      posts.push({ date: dates[i], title: titles[i] });
    }
  }
  return posts;
}

export type CommunityPost = { title: string; link: string; desc: string };

async function naverSearch(endpoint: "cafearticle" | "blog", query: string): Promise<CommunityPost[]> {
  const params = new URLSearchParams({ query, display: "10", sort: "date" });
  const res = await fetch(`https://openapi.naver.com/v1/search/${endpoint}.json?${params}`, {
    headers: {
      "X-Naver-Client-Id": process.env.NAVER_CLIENT_ID!,
      "X-Naver-Client-Secret": process.env.NAVER_CLIENT_SECRET!,
    },
    cache: "no-store",
  });
  const data = await res.json();
  if (!data.items) {
    throw new Error(`네이버 ${endpoint} 조회 실패: ${data.errorMessage ?? `HTTP ${res.status}`}`);
  }
  return (data.items as Record<string, string>[]).map((it) => ({
    title: strip(it.title),
    link: it.link,
    desc: strip(it.description),
  }));
}

// 네이버 카페·블로그 최신 글 (종목명 검색) — 커뮤니티 관심도 보완 지표
export const getCafePosts = (query: string) => naverSearch("cafearticle", query);
export const getBlogPosts = (query: string) => naverSearch("blog", query);
