import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DefenseEngine} from '../src/lib/defense-engine.ts';
const words=['cat','dog','apple','banana','elephant','fish','bird','computer','book','pen','table','chair','sun','moon','star','tree','flower','water','milk','bread'].map((word,i)=>({word,vocabulary_id:i+1}));
const create=(stage=1)=>new DefenseEngine(words,stage,1);
function ready(e){e.paused=false;for(let i=0;i<100&&!e.target&&!e.ended;i++)e.tick(.1);assert.ok(e.target);}
function solve(e){ready(e);for(const c of e.letters(e.target.index))e.shoot(c);}
test('four lanes spawn and fourth lane survives serialization',()=>{
 const e=create();ready(e);e.tick(14);assert.deepEqual(new Set(e.state.active.map(m=>m.lane)),new Set([0,1,2,3]));
 e.select(e.state.active.find(m=>m.lane===3).index);e.shoot(e.letters(e.target.index)[0]);
 const state=JSON.parse(JSON.stringify(e.state));assert.ok(DefenseEngine.valid(state,words,1));
 const restored=new DefenseEngine(words,1,1,state);assert.equal(restored.target.typed,1);assert.ok(restored.paused);
});
test('wrong letters keep prefix and combo; twenty kills end once',()=>{
 const e=create();for(let i=0;i<5;i++)solve(e);ready(e);e.shoot(e.letters(e.target.index)[0]);
 const before=e.target.typed;assert.equal(e.shoot('z'),'wrong');assert.equal(e.target.typed,before);assert.equal(e.combo,5);
 for(const c of e.letters(e.target.index).slice(before))e.shoot(c);
 for(let i=6;i<20;i++)solve(e);assert.ok(e.ended);assert.equal(e.combo,20);assert.equal(e.state.outcomes.length,20);
});
test('slow consumes energy and pauses freeze timers',()=>{
 const e=create();for(let i=0;i<5;i++)solve(e);ready(e);assert.ok(e.slow());assert.equal(e.state.energy,0);
 const start=e.target.progress;e.tick(1);const distance=e.target.progress-start;e.state.slowRemaining=0;
 const next=e.target.progress;e.tick(1);assert.ok(Math.abs(e.target.progress-next-distance*2.5)<.00001);
 e.paused=true;const state=JSON.stringify(e.state);e.tick(100);assert.equal(JSON.stringify(e.state),state);
});
test('fourth miss ends immediately',()=>{const e=create();ready(e);e.tick(200);assert.equal(e.misses,4);assert.equal(e.state.outcomes.length,4);});
test('boss uses three sequential layers and retains position',()=>{
 const e=create(5);for(let i=0;i<17;i++)solve(e);ready(e);assert.equal(e.kind(e.target.index),'boss');
 e.tick(2);const position=e.target.progress;solve(e);ready(e);assert.ok(e.target.progress>=position);solve(e);solve(e);assert.ok(e.ended);
});
test('speed matches Android 15 percent reduction and cap; invalid snapshot rejected',()=>{
 const e=create();ready(e);const p=e.target.progress;e.tick(1);assert.ok(Math.abs(e.target.progress-p-.85/27.6)<.00001);
 const a=create(7),b=create(200);ready(a);ready(b);a.tick(1);b.tick(1);assert.equal(a.target.progress,b.target.progress);
 const s=JSON.parse(JSON.stringify(e.state));s.active[0].lane=4;assert.equal(DefenseEngine.valid(s,words,1),false);
});
