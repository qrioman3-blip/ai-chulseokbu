// Vercel 함수 하나가 모든 화면을 서버에서 그린다. 경로는 vercel.json rewrites가 __p로 넘긴다.
import { route } from "../src/routes.js";

export async function GET(request: Request): Promise<Response> {
  return route(request);
}
