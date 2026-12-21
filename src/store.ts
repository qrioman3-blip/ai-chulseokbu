// 함수 인스턴스끼리 같이 쓰는 저장소. 배포에선 Vercel Runtime Cache, 로컬 개발에선 DEV_CACHE_DIR 폴더의 파일.
// 로컬 서버를 껐다 켤 때마다 공공데이터포털을 처음부터 다시 부르면 하루 호출 한도를 금방 다 써서, 로컬에서도 결과를 남긴다.
import { getCache } from "@vercel/functions";
import { promises as fs } from "node:fs";
import path from "node:path";

export type Store = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, opts: { ttl: number }): Promise<void>;
};

function fileStore(dir: string, namespace: string): Store {
  const file = path.join(dir, namespace + ".json");
  type Entry = { v: unknown; exp: number };
  const read = async (): Promise<Record<string, Entry>> => {
    try {
      return JSON.parse(await fs.readFile(file, "utf8")) as Record<string, Entry>;
    } catch {
      return {};
    }
  };
  let queue = Promise.resolve();
  return {
    async get(key) {
      const e = (await read())[key];
      return e && e.exp > Date.now() ? e.v : undefined;
    },
    set(key, value, { ttl }) {
      // 같은 파일에 동시에 쓰지 않게 차례로
      queue = queue.then(async () => {
        const all = await read();
        all[key] = { v: value, exp: Date.now() + ttl * 1000 };
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(file, JSON.stringify(all));
      }).catch(() => undefined);
      return queue;
    },
  };
}

const files = new Map<string, Store>();

export function store(namespace: string): Store | undefined {
  if (process.env.VERCEL) {
    try {
      return getCache({ namespace });
    } catch {
      return undefined;
    }
  }
  const dir = process.env.DEV_CACHE_DIR;
  if (!dir) return undefined;
  const k = dir + "|" + namespace;
  if (!files.has(k)) files.set(k, fileStore(dir, namespace));
  return files.get(k);
}
