// 화면 뒤에서 도는 확인 작업 표시. 함수가 시간 제한(300초)에 걸려 멈추면 finally가 안 돌아 표시가 남는데,
// 그 인스턴스를 다시 쓰면 그 일을 영영 다시 시작하지 않았다 → 표시에 시작 시각을 두고 오래된 건 끝난 것으로 본다.
export class Running {
  private at = new Map<string, number>();
  constructor(private maxMs = 320_000) {}
  has(k: string, now = Date.now()): boolean {
    const t = this.at.get(k);
    if (t === undefined) return false;
    if (now - t > this.maxMs) {
      this.at.delete(k);
      return false;
    }
    return true;
  }
  add(k: string, now = Date.now()) { this.at.set(k, now); }
  delete(k: string) { this.at.delete(k); }
  clear() { this.at.clear(); }
}
