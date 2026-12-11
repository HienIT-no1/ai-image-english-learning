export type DefenseWord = {vocabulary_id: number; word: string};
export type Monster = {index: number; lane: number; progress: number; typed: number; mistakes: number};
export type Outcome = {vocabulary_id: number; outcome: 'SOLVED'|'MISSED'; answer: string|null; wrong_letters: number};
export type DefenseState = {
  roundId: number; next: number; spawnElapsed: number; active: Monster[]; outcomes: Outcome[];
  targetIndex: number|null; energy: number; slowRemaining: number; breakRemaining: number;
  breakAt: number; bossProgress: number;
};

export class DefenseEngine {
  paused = true;
  words: DefenseWord[];
  stage: number;
  state: DefenseState;
  constructor(words: DefenseWord[], stage: number, roundId: number, restored?: DefenseState) {
    this.words = words;
    this.stage = stage;
    this.state = restored ?? {roundId, next: 0, spawnElapsed: 0, active: [], outcomes: [],
      targetIndex: null, energy: 0, slowRemaining: 0, breakRemaining: 0, breakAt: 0, bossProgress: 0};
  }
  get misses() { return this.state.outcomes.filter(r => r.outcome === 'MISSED').length; }
  get ended() { return this.misses >= 4 || this.state.outcomes.length === this.words.length; }
  get combo() {
    const lastMiss = this.state.outcomes.findLastIndex(r => r.outcome === 'MISSED');
    return this.state.outcomes.length - lastMiss - 1;
  }
  get target() { return this.state.active.find(m => m.index === this.state.targetIndex); }
  letters(index: number) { return this.words[index].word.toLowerCase().replace(/[^a-z]/g, ''); }
  kind(index: number) {
    if (this.stage % 5 === 0 && index >= Math.max(0, this.words.length - 3)) return 'boss';
    if (this.letters(index).length >= 8) return 'armored';
    return index % 3 === 1 && this.letters(index).length <= 5 ? 'runner' : 'normal';
  }
  mask(monster: Monster) {
    let letter = 0;
    return this.words[monster.index].word.replace(/[a-z]/gi, char => letter++ < monster.typed ? char.toUpperCase() : '_');
  }
  select(index: number) {
    if (this.state.active.some(m => m.index === index)) this.state.targetIndex = index;
  }
  autoTarget() {
    if (!this.target) this.state.targetIndex = this.state.active.toSorted((a,b) => b.progress-a.progress)[0]?.index ?? null;
  }
  slow() {
    if (this.paused || this.ended || this.state.energy < 100 || this.state.slowRemaining > 0) return false;
    this.state.energy = 0;
    this.state.slowRemaining = 6;
    return true;
  }
  spawn() {
    const s = this.state;
    if (s.next >= this.words.length || s.active.length >= 4) return;
    const boss = this.kind(s.next) === 'boss';
    if (boss && s.active.length) return;
    const lanes = [0,1,2,3].map(lane => ({lane, occupied: Math.max(-1, ...s.active.filter(m => m.lane === lane).map(m => 1-m.progress))}));
    const lane = boss ? 2 : lanes.sort((a,b) => a.occupied-b.occupied)[0].lane;
    if (s.active.some(m => m.lane === lane && m.progress < .38)) return;
    s.active.push({index: s.next++, lane, progress: boss ? s.bossProgress : 0, typed: 0, mistakes: 0});
    s.spawnElapsed = 0;
    this.autoTarget();
  }
  tick(seconds: number) {
    if (this.paused || this.ended || !Number.isFinite(seconds) || seconds <= 0) return;
    while (seconds > 0 && !this.ended) {
      const dt = Math.min(.1, seconds);
      seconds -= dt;
      this.step(dt);
    }
  }
  step(dt: number) {
    const s = this.state;
    if (s.breakRemaining > 0) { s.breakRemaining = Math.max(0, s.breakRemaining-dt); return; }
    if (!s.active.length && s.next > 0 && s.next < this.words.length && s.next % 5 === 0 && s.breakAt !== s.next) {
      s.breakAt = s.next; s.breakRemaining = 3; return;
    }
    const slowed = s.slowRemaining > 0;
    s.slowRemaining = Math.max(0, s.slowRemaining-dt);
    s.spawnElapsed += dt;
    if (!s.active.length || s.spawnElapsed >= Math.max(2.6, 4.3-Math.min(this.stage-1,6)*.25)) this.spawn();
    for (const monster of [...s.active]) {
      if (this.ended) break;
      const base = Math.max(15,24+this.letters(monster.index).length*1.2-Math.min(this.stage-1,6)*1.2);
      const factor = {normal: 1, runner: .72, armored: 1.35, boss: 1.65}[this.kind(monster.index)];
      monster.progress += dt/(base*factor)*.85*(slowed ? .4 : 1);
      if (monster.progress >= 1) {
        s.outcomes.push({vocabulary_id: this.words[monster.index].vocabulary_id, outcome: 'MISSED', answer: null, wrong_letters: monster.mistakes});
        s.active = s.active.filter(m => m !== monster);
        if (this.kind(monster.index) === 'boss') s.bossProgress = 0;
      }
    }
    this.autoTarget();
  }
  shoot(char: string) {
    if (this.paused || this.ended || !/^[a-z]$/i.test(char)) return 'ignored';
    this.autoTarget();
    const monster = this.target;
    if (!monster) return 'ignored';
    if (char.toLowerCase() !== this.letters(monster.index)[monster.typed]) { monster.mistakes++; return 'wrong'; }
    monster.typed++;
    if (monster.typed < this.letters(monster.index).length) return 'correct';
    this.state.outcomes.push({vocabulary_id: this.words[monster.index].vocabulary_id, outcome: 'SOLVED', answer: this.words[monster.index].word, wrong_letters: monster.mistakes});
    this.state.energy = Math.min(100, this.state.energy+20);
    if (this.kind(monster.index) === 'boss') this.state.bossProgress = monster.progress;
    this.state.active = this.state.active.filter(m => m !== monster);
    this.autoTarget();
    return 'complete';
  }
  static valid(s: DefenseState, words: DefenseWord[], roundId: number) {
    try {
      const indices = s.active.map(m => m.index);
      const ids = s.outcomes.map(r => r.vocabulary_id);
      return s.roundId === roundId && Number.isInteger(s.next) && s.next >= 0 && s.next <= words.length &&
        s.active.length <= 4 && new Set(indices).size === indices.length && new Set(ids).size === ids.length &&
        s.active.length+s.outcomes.length === s.next && s.energy >= 0 && s.energy <= 100 &&
        Number.isFinite(s.spawnElapsed) && s.spawnElapsed >= 0 && s.slowRemaining >= 0 && s.slowRemaining <= 6 &&
        s.breakRemaining >= 0 && s.breakRemaining <= 3 && s.bossProgress >= 0 && s.bossProgress <= 1 &&
        s.active.every(m => Number.isInteger(m.index) && m.index >= 0 && m.index < s.next && Number.isInteger(m.lane) && m.lane >= 0 && m.lane < 4 &&
          Number.isFinite(m.progress) && m.progress >= 0 && m.progress <= 1.01 && Number.isInteger(m.typed) && m.typed >= 0 &&
          m.typed < words[m.index].word.replace(/[^a-z]/gi,'').length && m.mistakes >= 0 && !ids.includes(words[m.index].vocabulary_id)) &&
        s.outcomes.every(r => words.slice(0,s.next).some(w => w.vocabulary_id === r.vocabulary_id) && ['SOLVED','MISSED'].includes(r.outcome));
    } catch { return false; }
  }
}
