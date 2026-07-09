import { NextRequest, NextResponse } from "next/server";
import { getBoardPosts, getCafePosts, getBlogPosts } from "@/lib/community";

// 일부 소스가 실패해도 나머지는 보여준다 (실패한 항목은 null)
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const name = req.nextUrl.searchParams.get("name") || code;
  const [board, cafe, blog] = await Promise.allSettled([
    getBoardPosts(code),
    getCafePosts(name),
    getBlogPosts(name),
  ]);
  return NextResponse.json({
    board: board.status === "fulfilled" ? board.value : null,
    cafe: cafe.status === "fulfilled" ? cafe.value : null,
    blog: blog.status === "fulfilled" ? blog.value : null,
  });
}
